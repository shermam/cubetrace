import { ATTEMPT_SCHEMA, type VideoClip } from '@cubetrace/core';
import { FakeDirectoryHandle } from '@cubetrace/storage';
import { Ajv2020 } from 'ajv/dist/2020';
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AudioDecoding, DecodedAudio } from './audio-lag';
import { CaptureWorker, type FrameLike } from './capture-worker';
import { AUDIO_LAG_TIMEOUT_MS, ClipWorker } from './clip-worker';
import { cut, type Cut } from './cut';
import { frameIntervalOf } from './latency';
import {
  resolveCaptureConfig,
  transferList,
  type AudioReport,
  type ClipJob,
  type ClipReport,
  type DeleteClipRequest,
  type MuxAndWriteRequest,
  type WorkerToWindow,
} from './protocol';
import { RingBuffer } from './ring-buffer';
import { readMediaSample } from './test-media';

// The clip worker (docs/PLAN.md, T2.4) with the recorded sample (fixtures/media/) and the in-memory
// file system of @cubetrace/storage: a job's cut muxed and written into the attempt's folder, the
// answers, the order of the jobs, the guarded removal, and the whole way from the capture worker
// through a channel.

const SESSION = '3f1c2b7e-8a4d-4f2e-9b1a-0c5d6e7f8a9b';
const FOLDER = `sessions/${SESSION}/attempts/0003`;

const ports: MessagePort[] = [];

afterEach(() => {
  for (const port of ports.splice(0)) {
    port.close();
  }
});

/** A file system with the session's folder, and a clip worker writing into it. */
async function clipWorker(decoding: AudioDecoding | null = null) {
  const root = new FakeDirectoryHandle('', { syncAccessHandle: true });
  await root.plant(`sessions/${SESSION}/session.json`, '{}');
  const posted: WorkerToWindow[] = [];
  const worker = new ClipWorker({
    post: (message) => {
      transferList(message);
      posted.push(message);
    },
    opfsRoot: () => Promise.resolve(root),
    decoding,
  });
  return { worker, posted, root };
}

/** The request of a clip of the sample, for attempt 3 of the session. */
function request(id: number, changes: Partial<MuxAndWriteRequest> = {}): MuxAndWriteRequest {
  const sample = readMediaSample();
  return {
    type: 'mux-and-write',
    id,
    startHostMs: sample.startHostMs,
    endHostMs: sample.endHostMs,
    sessionId: SESSION,
    index: 3,
    camera: 'laptop',
    segment: 'solve',
    fpsNominal: 30,
    ...changes,
  };
}

/** The capture's audio while it encodes the fake microphone. */
const ENCODING: AudioReport = {
  state: 'encoding',
  data: 400,
  chunks: 200,
  error: null,
  configMade: false,
};

function job(
  id: number,
  changes: Partial<MuxAndWriteRequest> = {},
  source?: Cut,
  audio: AudioReport = ENCODING,
): ClipJob {
  return {
    type: 'clip-job',
    request: request(id, changes),
    cut: source ?? readMediaSample(),
    bufferSeconds: 90,
    audio,
    latency: { capture: null, encode: null },
    motion: null,
  };
}

function clipOf(message: WorkerToWindow | undefined): VideoClip {
  if (message?.type !== 'mux-and-write-done') {
    throw new Error(`expected a clip, got ${JSON.stringify(message)}`);
  }
  return message.clip;
}

function reportOf(message: WorkerToWindow | undefined): ClipReport {
  if (message?.type !== 'mux-and-write-done') {
    throw new Error(`expected a clip, got ${JSON.stringify(message)}`);
  }
  return message.report;
}

function deletion(id: number, firstFrameHostMs: number): DeleteClipRequest {
  return {
    type: 'delete-clip',
    id,
    sessionId: SESSION,
    index: 3,
    camera: 'laptop',
    segment: 'solve',
    firstFrameHostMs,
  };
}

describe('ClipWorker', () => {
  it("muxes and writes a job's cut into the attempt's folder, and answers with its video[] entry", async () => {
    const { worker, posted, root } = await clipWorker();
    const sample = readMediaSample();

    await worker.handle(job(1, {}, sample));

    const clip = clipOf(posted.at(-1));
    expect(posted.at(-1)).toMatchObject({ id: 1 });
    const ajv = new Ajv2020({ allowUnionTypes: true, allErrors: true });
    ajv.addSchema(ATTEMPT_SCHEMA);
    const validate = ajv.getSchema(`${String(ATTEMPT_SCHEMA['$id'])}#/$defs/clip`);
    expect(validate?.(clip), JSON.stringify(validate?.errors)).toBe(true);
    expect(clip).toMatchObject({
      camera: 'laptop',
      segment: 'solve',
      file: 'laptop.solve.mp4',
      codec: 'vp09.00.40.08',
      audio: 'opus',
      width: 1920,
      height: 1080,
      fpsNominal: 30,
      frames: sample.video.chunks.length,
      firstFrameHostMs: sample.frames.t0HostMs,
      framesFile: 'laptop.solve.frames.json',
      crop: null,
      syncResidualMs: null,
      truncatedStart: false,
    });
    expect(reportOf(posted.at(-1))).toEqual({
      lateMs: 0,
      bufferSeconds: 90,
      audioMissing: null,
      audioRebasedMs: 0,
      audioConfigMade: false,
      // T5.3: the clip's own cadence, from its frames file.
      frameIntervalMs: frameIntervalOf(sample.frames.dtMs),
      audioLagCostMs: null,
      audioLagTimedOut: false,
      audioGapMs: 0,
    });
    expect(reportOf(posted.at(-1)).frameIntervalMs).toBeGreaterThan(30);
    const mp4 = root.files().get(`${FOLDER}/laptop.solve.mp4`)?.bytes;
    expect(mp4?.length).toBe(clip.bytes);
    const input = new Input({
      source: new BufferSource(mp4 ?? new Uint8Array(0)),
      formats: ALL_FORMATS,
    });
    const videoTrack = await input.getPrimaryVideoTrack();
    expect((await videoTrack?.computePacketStats())?.packetCount).toBe(clip.frames);
    expect(
      JSON.parse(root.files().get(`${FOLDER}/laptop.solve.frames.json`)?.text ?? ''),
    ).toMatchObject({ camera: 'laptop', segment: 'solve', dtMs: sample.frames.dtMs });
  });

  it("puts the cut's latencies in the clip's entry, and hands the solve's motion on to the window (T5.3)", async () => {
    const { worker, posted } = await clipWorker();
    const motion = { t0HostMs: 1000, atMs: [33.3, 66.7], changed: [0.004, 0.1], costMs: 0.8 };
    await worker.handle({
      ...job(1),
      latency: {
        capture: { p50: 3.9, p95: 10.5, basis: 'capture-time' },
        encode: { p50: 18.3, p95: 26.1 },
      },
      motion,
    });
    const answer = posted.at(-1);
    expect(clipOf(answer)).toMatchObject({
      captureLatencyMs: { p50: 3.9, p95: 10.5, basis: 'capture-time' },
      encodeLatencyMs: { p50: 18.3, p95: 26.1 },
      motionPeakMs: null,
      motionSpreadMs: null,
      motionLagMs: null,
    });
    expect(answer).toMatchObject({ type: 'mux-and-write-done', motion });
  });

  it("finds the lag of the clip's sound by the moves' clicks, once it is written; sound that cannot be decoded costs the clip nothing (T6.2)", async () => {
    // A second of sound cannot hold ten clicks and their lags: the decoder makes 16 s of it, a click
    // (2 ms of a 5 kHz ring) 200 ms before each of the moves.
    const sample = readMediaSample();
    const moves = Array.from({ length: 40 }, (_, k) => 2000 + 311 * k + 37 * (k % 5));
    let fails = false;
    class Decoder {
      state: CodecState = 'configured';
      constructor(readonly init: { output(data: DecodedAudio): void }) {}
      configure(): void {
        this.state = 'configured';
      }
      decode(): void {
        // All at the flush.
      }
      flush(): Promise<void> {
        if (fails) {
          return Promise.reject(new DOMException('no such audio', 'EncodingError'));
        }
        const samples = new Float32Array(16 * 48_000);
        for (const move of moves) {
          for (let i = 0; i < 96; i++) {
            samples[(move - 200) * 48 + i] = Math.sin((2 * Math.PI * 5000 * i) / 48_000);
          }
        }
        this.init.output({
          timestamp: sample.video.chunks[0].timestampUs,
          sampleRate: 48_000,
          numberOfFrames: samples.length,
          numberOfChannels: 1,
          copyTo: (to) => {
            to.set(samples);
          },
          close: () => undefined,
        });
        return Promise.resolve();
      }
      close(): void {
        this.state = 'closed';
      }
    }
    const decoding = { AudioDecoder: Decoder, EncodedAudioChunk: Object } as unknown;
    const { worker, posted } = await clipWorker(decoding as AudioDecoding);
    const movesHostMs = moves.map((move) => sample.frames.t0HostMs + move);

    await worker.handle(job(1, { movesHostMs }, sample));
    const clip = clipOf(posted.at(-1));
    expect(Math.abs((clip.audioLagMs ?? 0) + 200)).toBeLessThanOrEqual(8);
    expect(clip.audioLagZ).toBeGreaterThan(5);
    expect(reportOf(posted.at(-1)).audioLagCostMs).toBeGreaterThanOrEqual(0);

    fails = true;
    await worker.handle(job(2, { movesHostMs }, sample));
    expect(clipOf(posted.at(-1))).toMatchObject({ audioLagMs: null, audioLagZ: null });
    // Not looked for without the moves.
    await worker.handle(job(3, {}, sample));
    expect(reportOf(posted.at(-1)).audioLagCostMs).toBeNull();
  });

  it('gives up on a decoder that never answers, closes it, and does not ask again (T6.2)', async () => {
    let made = 0;
    let closed = 0;
    class Stuck {
      state: CodecState = 'configured';
      constructor() {
        made += 1;
      }
      configure(): void {
        this.state = 'configured';
      }
      decode(): void {
        // Never answers.
      }
      flush(): Promise<void> {
        return new Promise(() => undefined);
      }
      close(): void {
        this.state = 'closed';
        closed += 1;
      }
    }
    const { worker, posted } = await clipWorker({
      AudioDecoder: Stuck,
      EncodedAudioChunk: Object,
    } as unknown as AudioDecoding);
    const sample = readMediaSample();
    const movesHostMs = Array.from({ length: 20 }, (_, k) => sample.frames.t0HostMs + 40 * k);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const first = worker.handle(job(1, { movesHostMs }, sample));
      while (made === 0) {
        await new Promise((resolve) => setImmediate(resolve));
      }
      await vi.advanceTimersByTimeAsync(AUDIO_LAG_TIMEOUT_MS);
      await first;
      await worker.handle(job(2, { movesHostMs }, sample));
    } finally {
      vi.useRealTimers();
    }
    expect([made, closed]).toEqual([1, 1]);
    expect(posted.map((message) => clipOf(message).audioLagMs)).toEqual([null, null]);
    expect(posted.map((message) => reportOf(message).audioLagTimedOut)).toEqual([true, false]);
    expect(reportOf(posted.at(-1)).audioLagCostMs).toBeNull();
  });

  it("stages a camera device's clip under its staging folder, the session's folder made there (T4.2)", async () => {
    const { worker, posted, root } = await clipWorker();
    const other = '0b7c6d5e-4f3a-4b2c-9d1e-8f7a6b5c4d3e';
    await worker.handle(job(1, { sessionId: other, camera: 'laptop-2', staging: 'camera-clips' }));
    const clip = clipOf(posted.at(-1));
    expect(clip).toMatchObject({ camera: 'laptop-2', file: 'laptop-2.solve.mp4' });
    const staged = `camera-clips/sessions/${other}/attempts/0003`;
    expect(root.files().get(`${staged}/laptop-2.solve.mp4`)?.bytes.length).toBe(clip.bytes);
    expect(
      JSON.parse(root.files().get(`${staged}/laptop-2.solve.frames.json`)?.text ?? ''),
    ).toMatchObject({ camera: 'laptop-2', segment: 'solve' });
    // Nothing of it in the session store's own folders.
    expect([...root.files().keys()].filter((path) => path.startsWith(`sessions/${other}`))).toEqual(
      [],
    );
  });

  it("writes the build of the request into the clip's frames file (T3.7)", async () => {
    const { worker, posted, root } = await clipWorker();
    const app = { version: '0.4.0', commit: 'abc1234' };
    await worker.handle(job(1, { app }));
    expect(posted.at(-1)?.type).toBe('mux-and-write-done');
    const frames = JSON.parse(
      root.files().get(`${FOLDER}/laptop.solve.frames.json`)?.text ?? '',
    ) as Record<string, unknown>;
    expect(frames['app']).toEqual(app);
    expect(Object.keys(frames).slice(0, 4)).toEqual(['schema', 'camera', 'segment', 'app']);
  });

  it('saves a clip whose start was older than the buffer, from its first keyframe, and reports how late it begins', async () => {
    const { worker, posted, root } = await clipWorker();
    const sample = readMediaSample();
    // Asked from 434.1 s before its first frame, as attempt 6 of the i3's scramble was (issue #34).
    const truncated: Cut = {
      ...sample,
      startHostMs: sample.frames.t0HostMs - 434_100,
      truncatedStart: true,
    };

    await worker.handle(job(2, { segment: 'scramble' }, truncated));

    const clip = clipOf(posted.at(-1));
    expect(clip).toMatchObject({
      segment: 'scramble',
      truncatedStart: true,
      frames: sample.video.chunks.length,
      firstFrameHostMs: sample.frames.t0HostMs,
    });
    expect(reportOf(posted.at(-1))).toEqual({
      lateMs: 434_100,
      bufferSeconds: 90,
      audioMissing: null,
      audioRebasedMs: 0,
      audioConfigMade: false,
      frameIntervalMs: frameIntervalOf(sample.frames.dtMs),
      audioLagCostMs: null,
      audioLagTimedOut: false,
      audioGapMs: 0,
    });
    expect(root.files().get(`${FOLDER}/laptop.scramble.mp4`)?.bytes.length).toBe(clip.bytes);
  });

  it('reports why a clip has no sound while the capture records audio', async () => {
    const { worker, posted } = await clipWorker();
    const silent: Cut = { ...readMediaSample(), audio: null };

    await worker.handle(
      job(5, {}, silent, { state: 'waiting', data: 0, chunks: 0, error: null, configMade: false }),
    );

    expect(clipOf(posted.at(-1)).audio).toBeNull();
    expect(reportOf(posted.at(-1)).audioMissing).toBe(
      'no audio data: the microphone sent nothing (muted, or held by another app)',
    );
  });

  it('reports that the capture made the audio decoder config of a clip with sound', async () => {
    const { worker, posted } = await clipWorker();

    await worker.handle(job(6, {}, undefined, { ...ENCODING, configMade: true }));
    await worker.handle(
      job(7, {}, { ...readMediaSample(), audio: null }, { ...ENCODING, configMade: true }),
    );

    expect(posted.map((message) => reportOf(message).audioConfigMade)).toEqual([true, false]);
  });

  it('says why when there is no clip: no session folder, a bad label', async () => {
    const { worker, posted } = await clipWorker();

    await worker.handle(job(3, { sessionId: 'gone' }));
    await worker.handle(job(4, { camera: 'Laptop' }));

    expect(posted).toEqual([
      {
        type: 'mux-and-write-failed',
        id: 3,
        message: 'Error: No session gone: its folder is missing.',
      },
      {
        type: 'mux-and-write-failed',
        id: 4,
        message: expect.stringMatching(/^RangeError: "Laptop" is not a camera label/) as unknown,
      },
    ]);
  });

  it('does one job at a time, in the order they came', async () => {
    const { worker, posted, root } = await clipWorker();

    void worker.handle(job(1, { segment: 'scramble' }));
    void worker.handle(job(2));
    void worker.handle(deletion(3, readMediaSample().frames.t0HostMs));
    await worker.idle();

    expect(posted.map((message) => [message.type, 'id' in message ? message.id : null])).toEqual([
      ['mux-and-write-done', 1],
      ['mux-and-write-done', 2],
      ['delete-clip-done', 3],
    ]);
    expect([...root.files().keys()].filter((path) => path.endsWith('.mp4'))).toEqual([
      `${FOLDER}/laptop.scramble.mp4`,
    ]);
  });

  it('removes a clip only while it is the one asked for: a newer clip of the same name stays', async () => {
    const { worker, posted, root } = await clipWorker();
    await worker.handle(job(1));
    const saved = clipOf(posted.at(-1));

    await worker.handle(deletion(2, saved.firstFrameHostMs - 1000));
    expect(root.files().get(`${FOLDER}/laptop.solve.mp4`)).toBeDefined();
    await worker.handle(deletion(3, saved.firstFrameHostMs));
    await worker.handle(deletion(4, saved.firstFrameHostMs));
    await worker.handle({ ...deletion(5, 0), camera: 'Laptop' });

    expect(posted.slice(1)).toEqual([
      { type: 'delete-clip-done', id: 2, deleted: false },
      { type: 'delete-clip-done', id: 3, deleted: true },
      { type: 'delete-clip-done', id: 4, deleted: false },
      {
        type: 'delete-clip-failed',
        id: 5,
        message: expect.stringMatching(/^RangeError: "Laptop" is not a camera label/) as unknown,
      },
    ]);
    expect([...root.files().keys()]).toEqual([`sessions/${SESSION}/session.json`]);
  });

  it('answers that the answer could not be sent, when it cannot be', async () => {
    const posted: WorkerToWindow[] = [];
    let refuse = true;
    const worker = new ClipWorker({
      post: (message) => {
        if (refuse) {
          refuse = false;
          throw new DOMException('could not be cloned', 'DataCloneError');
        }
        posted.push(message);
      },
      opfsRoot: () => Promise.reject(new Error('no file system')),
    });

    await worker.handle(deletion(6, 0));

    expect(posted).toEqual([
      {
        type: 'delete-clip-failed',
        id: 6,
        message: 'The answer could not be sent: DataCloneError: could not be cloned',
      },
    ]);
  });
});

describe('the capture worker and the clip worker, through a channel', () => {
  it("saves a clip cut by the capture worker, whose own bytes stay whole, and answers the window's request", async () => {
    const { worker: clips, posted, root } = await clipWorker();
    const channel = new MessageChannel();
    ports.push(channel.port1, channel.port2);
    channel.port2.addEventListener('message', (event: MessageEvent<ClipJob>) => {
      void clips.handle(event.data);
    });
    channel.port2.start();
    const toWindow: WorkerToWindow[] = [];
    const capture = new CaptureWorker({
      VideoEncoder: undefined,
      AudioEncoder: undefined,
      now: () => 0,
      post: (message) => toWindow.push(message),
      every: () => () => undefined,
    });
    void capture.start(
      new ReadableStream<FrameLike>(),
      null,
      resolveCaptureConfig(),
      30,
      channel.port1,
    );
    const sample = readMediaSample();
    fill(capture.buffer, sample);

    capture.muxAndWrite(request(9));
    await expect.poll(() => posted.length).toBe(1);
    await clips.idle();

    expect(toWindow).toEqual([]);
    const clip = clipOf(posted[0]);
    expect(clip.frames).toBe(sample.video.chunks.length);
    expect(root.files().get(`${FOLDER}/laptop.solve.mp4`)?.bytes.length).toBe(clip.bytes);
    expect(capture.buffer.video.every((chunk) => chunk.data.byteLength === chunk.byteLength)).toBe(
      true,
    );
    // The buffer's bytes cut again give the same clip.
    const again = cut(capture.buffer, sample.startHostMs, sample.endHostMs);
    expect(again.video.chunks).toHaveLength(clip.frames);
  });
});

/** Pushes the sample's chunks into `buffer`, as the encoders would have. */
function fill(buffer: RingBuffer, sample: Cut): void {
  const { chunks: video, decoderConfig: videoConfig, ...videoTrack } = sample.video;
  buffer.setVideoTrack(videoTrack);
  if (videoConfig !== null) {
    buffer.setVideoDecoderConfig(videoConfig);
  }
  const audio = sample.audio;
  if (audio !== null) {
    const { codec, sampleRate, numberOfChannels, decoderConfig } = audio;
    buffer.setAudioTrack({ codec, sampleRate, numberOfChannels });
    if (decoderConfig !== null) {
      buffer.setAudioDecoderConfig(decoderConfig);
    }
  }
  for (const chunk of [...video, ...(audio?.chunks ?? [])].sort(
    (p, q) => p.timestampUs - q.timestampUs,
  )) {
    buffer.push(chunk);
  }
}
