import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  CaptureWorker,
  MAX_ENCODE_QUEUE,
  VIDEO_ENCODERS,
  keyframeInterval,
  videoEncoderConfig,
  type AudioLike,
  type ChunkLike,
  type EncoderInit,
  type FrameLike,
  type WorkerEnvironment,
} from './capture-worker';
import type { VideoQuality } from './bitrate';
import { cut } from './cut';
import {
  AUDIO_SILENCE_MS,
  NO_AUDIO_DATA,
  resolveCaptureConfig,
  transferList,
  type CaptureStats,
  type ClipJob,
  type MessageTarget,
  type MuxAndWriteRequest,
  type WorkerToWindow,
} from './protocol';
import { SyntheticFrame, lumaPlane } from './test-frames';
import { readMediaSample } from './test-media';

// The worker's loop with fake encoders, fake frames and a fake clock: a 30 fps camera whose
// timestamps are on a capture clock (µs) and whose frames arrive in the worker at a constant offset
// on the host clock (ms). T0 is a whole millisecond so that the warm-up's 500 ms are exact.
const T0 = 2_229_524_000;
const OFFSET_MS = 1_790_516_343_600;

function timestampOf(index: number): number {
  return T0 + Math.round((index * 1e6) / 30);
}

function arrivalOf(index: number): number {
  return timestampOf(index) / 1000 + OFFSET_MS;
}

class FakeFrame implements FrameLike {
  closed = false;
  readonly duration = null;
  constructor(
    readonly timestamp: number,
    readonly displayWidth = 1920,
    readonly displayHeight = 1080,
  ) {}
  close(): void {
    this.closed = true;
  }
}

class FakeAudio implements AudioLike {
  closed = false;
  readonly sampleRate = 48_000;
  readonly numberOfFrames = 480;
  readonly numberOfChannels = 1;
  constructor(readonly timestamp: number) {}
  close(): void {
    this.closed = true;
  }
}

class FakeChunk implements ChunkLike {
  constructor(
    readonly type: 'key' | 'delta',
    readonly timestamp: number,
    readonly duration: number | null,
    readonly byteLength: number,
  ) {}
  copyTo(destination: ArrayBuffer): void {
    new Uint8Array(destination).fill(this.type === 'key' ? 1 : 2);
  }
}

/** Supports the configs listed in `supported` ("codec acceleration"); outputs one chunk per frame. */
class FakeVideoEncoder {
  static supported = new Set<string>();
  static instances: FakeVideoEncoder[] = [];
  static asked: VideoEncoderConfig[] = [];
  /** The chunks' duration: null, or 0 as Chrome gives chunks of frames without a duration. */
  static chunkDuration: number | null = null;

  static isConfigSupported(config: VideoEncoderConfig): Promise<{ supported: boolean }> {
    FakeVideoEncoder.asked.push(config);
    const key = `${config.codec} ${config.hardwareAcceleration ?? 'no-preference'}`;
    return Promise.resolve({ supported: FakeVideoEncoder.supported.has(key) });
  }

  encodeQueueSize = 0;
  state: CodecState = 'unconfigured';
  /** Outputs wait for `release()` while true, as a slow encoder's do. */
  holdOutput = false;
  readonly configs: VideoEncoderConfig[] = [];
  readonly encoded: { timestamp: number; keyFrame: boolean }[] = [];
  readonly #init: EncoderInit<EncodedVideoChunkMetadata>;
  readonly #held: FakeChunk[] = [];
  #describe = false;

  constructor(init: EncoderInit<EncodedVideoChunkMetadata>) {
    this.#init = init;
    FakeVideoEncoder.instances.push(this);
  }

  configure(config: VideoEncoderConfig): void {
    this.configs.push(config);
    this.state = 'configured';
    this.#describe = true;
  }

  encode(frame: FrameLike, options?: VideoEncoderEncodeOptions): void {
    const keyFrame = options?.keyFrame === true;
    this.encoded.push({ timestamp: frame.timestamp, keyFrame });
    const chunk = new FakeChunk(
      keyFrame ? 'key' : 'delta',
      frame.timestamp,
      FakeVideoEncoder.chunkDuration,
      keyFrame ? 50 : 10,
    );
    if (this.holdOutput) {
      this.#held.push(chunk);
    } else {
      this.#emit(chunk);
    }
  }

  release(): void {
    for (const chunk of this.#held.splice(0)) {
      this.#emit(chunk);
    }
  }

  flush(): Promise<void> {
    this.release();
    return Promise.resolve();
  }

  close(): void {
    this.state = 'closed';
  }

  /** What a platform encoder does when it breaks: closes, then calls `error`. */
  fail(): void {
    this.state = 'closed';
    this.#init.error(new DOMException('the encoder crashed', 'EncodingError'));
  }

  #emit(chunk: FakeChunk): void {
    const config = this.configs[this.configs.length - 1];
    const metadata = this.#describe
      ? { decoderConfig: { codec: config.codec, description: new Uint8Array([1, 2, 3]) } }
      : undefined;
    this.#describe = false;
    this.#init.output(chunk, metadata);
  }
}

/**
 * Takes 10 ms inputs; outputs chunks of `frameUs` (AAC's 1024 samples at 48 kHz by default), stamped as
 * Chrome's encoders do: by counting samples from the first input's timestamp, whatever the later ones'.
 */
class FakeAudioEncoder {
  /** What the browser waits for before it says which codecs it encodes (T6.2). */
  static supportAnswer: Promise<void> = Promise.resolve();
  static supported = new Set<string>();
  static instances: FakeAudioEncoder[] = [];
  static frameUs = 21_333;
  /** Whether the first chunk comes with its decoder config, as WebCodecs says it does. */
  static describe = true;

  static async isConfigSupported(config: AudioEncoderConfig): Promise<{ supported: boolean }> {
    await FakeAudioEncoder.supportAnswer;
    return { supported: FakeAudioEncoder.supported.has(config.codec) };
  }

  encodeQueueSize = 0;
  state: CodecState = 'unconfigured';
  readonly configs: AudioEncoderConfig[] = [];
  readonly #init: EncoderInit<EncodedAudioChunkMetadata>;
  #firstUs: number | undefined;
  #receivedUs = 0;
  #sent = 0;

  constructor(init: EncoderInit<EncodedAudioChunkMetadata>) {
    this.#init = init;
    FakeAudioEncoder.instances.push(this);
  }

  configure(config: AudioEncoderConfig): void {
    this.configs.push(config);
    this.state = 'configured';
  }

  encode(data: AudioLike): void {
    this.#firstUs ??= data.timestamp;
    this.#receivedUs += 10_000;
    const frameUs = FakeAudioEncoder.frameUs;
    while ((this.#sent + 1) * frameUs <= this.#receivedUs) {
      const chunk = new FakeChunk('key', this.#firstUs + this.#sent * frameUs, frameUs, 6);
      const config = this.configs[0];
      this.#init.output(
        chunk,
        this.#sent === 0 && FakeAudioEncoder.describe ? { decoderConfig: config } : undefined,
      );
      this.#sent += 1;
    }
  }

  flush(): Promise<void> {
    return Promise.resolve();
  }

  close(): void {
    this.state = 'closed';
  }
}

/** A stream the test feeds item by item. */
class Source<T> {
  readonly stream: ReadableStream<T>;
  cancelled = false;
  #controller: ReadableStreamDefaultController<T> | undefined;

  constructor() {
    this.stream = new ReadableStream<T>({
      start: (controller) => {
        this.#controller = controller;
      },
      cancel: () => {
        this.cancelled = true;
      },
    });
  }

  /** Queues `item` for the reader; false once the reader has cancelled the stream. */
  push(item: T): boolean {
    if (this.cancelled || this.#controller === undefined) {
      return false;
    }
    this.#controller.enqueue(item);
    return true;
  }

  end(): void {
    this.#controller?.close();
  }
}

/** Lets the worker's promise chains run to completion. */
function settle(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

interface Harness {
  readonly worker: CaptureWorker;
  /** What the worker sent the clip worker. */
  readonly jobs: ClipJob[];
  readonly video: Source<FrameLike>;
  readonly audio: Source<AudioLike>;
  readonly posted: WorkerToWindow[];
  readonly frames: FakeFrame[];
  /** Feeds frames `from` to `to` (inclusive), each arriving at its own host time. */
  feed(from: number, to: number, size?: [number, number]): Promise<void>;
  /** The once-a-second stats, sent at host time `atMs`. */
  stats(atMs: number): CaptureStats;
  errors(): WorkerToWindow[];
  encoder(): FakeVideoEncoder;
  now: number;
}

/** The clip worker's end of the channel, as the capture worker sees it: it keeps the jobs. */
function clipPort(jobs: ClipJob[]): MessageTarget {
  return {
    postMessage(message: unknown): void {
      jobs.push(message as ClipJob);
    },
  };
}

function harness(
  options: {
    audio?: boolean;
    frameRate?: number | null;
    quality?: VideoQuality;
    /** The worker's `performance.timeOrigin` (T5.3): absent, frames' capture times are not read. */
    timeOrigin?: number;
    /** The track's capture latency floor from an earlier run (T5.3). */
    latencyFloorMs?: number | null;
    /** The ring buffer's seconds; 90 by default. */
    bufferSeconds?: number;
    /** The solves' motion meter's cost limit (T5.3); 3 ms by default. */
    motionCostLimitMs?: number;
  } = {},
): Harness {
  const posted: WorkerToWindow[] = [];
  const jobs: ClipJob[] = [];
  let tick: (() => void) | undefined;
  const state = { now: arrivalOf(0) - 1 };
  const env: WorkerEnvironment = {
    VideoEncoder: FakeVideoEncoder,
    AudioEncoder: FakeAudioEncoder,
    now: () => state.now,
    ...(options.timeOrigin === undefined ? {} : { timeOrigin: options.timeOrigin }),
    post: (message) => {
      transferList(message);
      posted.push(message);
    },
    every: (_ms, callback) => {
      tick = callback;
      return () => {
        tick = undefined;
      };
    },
  };
  const worker = new CaptureWorker(env);
  const video = new Source<FrameLike>();
  const audio = new Source<AudioLike>();
  const frames: FakeFrame[] = [];
  void worker.start(
    video.stream,
    options.audio === true ? audio.stream : null,
    resolveCaptureConfig({
      quality: options.quality,
      bufferSeconds: options.bufferSeconds,
      motionCostLimitMs: options.motionCostLimitMs,
    }),
    options.frameRate ?? 30,
    clipPort(jobs),
    options.latencyFloorMs ?? null,
  );
  return {
    worker,
    jobs,
    video,
    audio,
    posted,
    frames,
    get now() {
      return state.now;
    },
    set now(value: number) {
      state.now = value;
    },
    async feed(from, to, size = [1920, 1080]) {
      for (let index = from; index <= to; index += 1) {
        const frame = new FakeFrame(timestampOf(index), size[0], size[1]);
        state.now = arrivalOf(index);
        if (video.push(frame)) {
          frames.push(frame);
        }
        await settle();
      }
    },
    stats(atMs) {
      state.now = atMs;
      tick?.();
      const last = posted[posted.length - 1];
      if (last.type !== 'stats') {
        throw new Error('no stats were sent');
      }
      return last.stats;
    },
    errors() {
      return posted.filter((message) => message.type === 'error');
    },
    encoder() {
      const encoder = FakeVideoEncoder.instances.at(-1);
      if (encoder === undefined) {
        throw new Error('no video encoder yet');
      }
      return encoder;
    },
  };
}

/** Indices (0 = the first encoded frame) of the frames encoded as keyframes. */
function keyIndices(encoder: FakeVideoEncoder): number[] {
  return encoder.encoded.flatMap((call, index) => (call.keyFrame ? [index] : []));
}

beforeEach(() => {
  FakeVideoEncoder.supported = new Set(['vp09.00.40.08 no-preference']);
  FakeVideoEncoder.instances = [];
  FakeVideoEncoder.asked = [];
  FakeVideoEncoder.chunkDuration = null;
  FakeAudioEncoder.supported = new Set(['opus']);
  FakeAudioEncoder.instances = [];
  FakeAudioEncoder.frameUs = 21_333;
  FakeAudioEncoder.describe = true;
  FakeAudioEncoder.supportAnswer = Promise.resolve();
});

describe('the encoder settings', () => {
  it('tries H.264 High, then Main, each on the platform encoder first, then VP9', () => {
    expect(
      VIDEO_ENCODERS.map((choice) => `${choice.codec} ${choice.hardwareAcceleration}`),
    ).toEqual([
      'avc1.640028 prefer-hardware',
      'avc1.640028 no-preference',
      'avc1.4d0028 prefer-hardware',
      'avc1.4d0028 no-preference',
      'vp09.00.40.08 no-preference',
    ]);
  });

  it("asks the quality's bitrate (bitrate.ts), in the quality latency mode, H.264 as avc", () => {
    expect(videoEncoderConfig(VIDEO_ENCODERS[0], 1920, 1080, 29.97, 'standard')).toEqual({
      codec: 'avc1.640028',
      hardwareAcceleration: 'prefer-hardware',
      width: 1920,
      height: 1080,
      bitrate: 4_000_000,
      framerate: 30,
      latencyMode: 'quality',
      avc: { format: 'avc' },
    });
    expect(videoEncoderConfig(VIDEO_ENCODERS[0], 1920, 1080, 29.97, 'high').bitrate).toBe(
      8_000_000,
    );
    expect(videoEncoderConfig(VIDEO_ENCODERS[2], 1920, 1080, 60, 'maximum').bitrate).toBe(
      18_000_000,
    );
    expect(videoEncoderConfig(VIDEO_ENCODERS[4], 1280, 720, 30, 'standard')).toMatchObject({
      codec: 'vp09.00.40.08',
      bitrate: 1_777_778,
    });
    expect(videoEncoderConfig(VIDEO_ENCODERS[4], 1920, 1080, 30, 'standard')).not.toHaveProperty(
      'avc',
    );
    expect(keyframeInterval(30)).toBe(30);
    expect(keyframeInterval(59.94)).toBe(60);
    expect(keyframeInterval(0.2)).toBe(1);
  });
});

describe('CaptureWorker', () => {
  it.each([
    [
      ['avc1.640028 prefer-hardware', 'vp09.00.40.08 no-preference'],
      'avc1.640028',
      'prefer-hardware',
    ],
    [['avc1.640028 no-preference', 'avc1.4d0028 prefer-hardware'], 'avc1.640028', 'no-preference'],
    [['avc1.4d0028 no-preference', 'vp09.00.40.08 no-preference'], 'avc1.4d0028', 'no-preference'],
    [['vp09.00.40.08 no-preference'], 'vp09.00.40.08', 'no-preference'],
  ])('with %j supported, encodes with %s (%s)', async (supported, codec, acceleration) => {
    FakeVideoEncoder.supported = new Set(supported);
    const capture = harness();

    await capture.feed(0, 20);

    expect(capture.encoder().configs).toEqual([
      expect.objectContaining({ codec, hardwareAcceleration: acceleration }),
    ]);
    expect(capture.worker.buffer.videoTrack?.codec).toBe(codec);
    expect(capture.stats(arrivalOf(21)).codec).toBe(codec);
  });

  it('stops with a fatal error when no encoder takes the frames, and closes them all', async () => {
    FakeVideoEncoder.supported = new Set();
    const capture = harness();

    await capture.feed(0, 20);

    expect(FakeVideoEncoder.asked.map((config) => config.codec)).toEqual(
      VIDEO_ENCODERS.map((choice) => choice.codec),
    );
    expect(capture.errors()).toEqual([
      {
        type: 'error',
        fatal: true,
        message: expect.stringMatching(
          /^No video encoder takes 1920×1080 at 30 fps; tried avc1/,
        ) as unknown,
      },
    ]);
    expect(capture.video.cancelled).toBe(true);
    expect(capture.frames.every((frame) => frame.closed)).toBe(true);
  });

  it('measures the frame rate from the timestamps for half a second, whatever the track says', async () => {
    const capture = harness({ frameRate: 60 });

    await capture.feed(0, 14);
    expect(FakeVideoEncoder.instances).toEqual([]);
    await capture.feed(15, 15);

    // 30 fps from the timestamps, although the track claims 60: Standard's 4 Mbps, not 6.
    expect(capture.encoder().configs[0]).toMatchObject({
      width: 1920,
      height: 1080,
      framerate: 30,
      bitrate: 4_000_000,
    });
    // The warm-up's frames are closed without being encoded; the encoding starts with a keyframe.
    expect(capture.encoder().encoded).toEqual([{ timestamp: timestampOf(15), keyFrame: true }]);
    expect(capture.frames.every((frame) => frame.closed)).toBe(true);
  });

  it('forces a keyframe every second of frames', async () => {
    const capture = harness();

    await capture.feed(0, 15 + 99);

    expect(capture.encoder().encoded).toHaveLength(100);
    expect(keyIndices(capture.encoder())).toEqual([0, 30, 60, 90]);
    expect(capture.worker.buffer.video[0].type).toBe('key');
    expect(capture.worker.buffer.bufferSeconds).toBeCloseTo(100 / 30, 3);
  });

  it('drops the frames that find more than 8 in the queue, counts them, and keys the next one due', async () => {
    const capture = harness();
    await capture.feed(0, 15 + 27);
    const encoder = capture.encoder();

    encoder.encodeQueueSize = MAX_ENCODE_QUEUE + 1;
    await capture.feed(15 + 28, 15 + 33);
    encoder.encodeQueueSize = MAX_ENCODE_QUEUE;
    await capture.feed(15 + 34, 15 + 40);

    expect(encoder.encoded).toHaveLength(28 + 7);
    expect(encoder.encoded[28]).toEqual({ timestamp: timestampOf(15 + 34), keyFrame: true });
    expect(keyIndices(encoder)).toEqual([0, 28]);
    expect(capture.stats(arrivalOf(15 + 41)).dropped).toBe(6);
    expect(capture.frames.every((frame) => frame.closed)).toBe(true);
  });

  it("gives each chunk its frame's arrival, even when the encoder answers late", async () => {
    const capture = harness();
    await capture.feed(0, 15);
    const encoder = capture.encoder();
    encoder.holdOutput = true;

    await capture.feed(16, 25);
    expect(capture.worker.buffer.video).toHaveLength(1);
    capture.now = arrivalOf(40);
    encoder.release();

    expect(capture.worker.buffer.video.map((chunk) => chunk.arrivalHostMs)).toEqual(
      Array.from({ length: 11 }, (_, index) => arrivalOf(15 + index)),
    );
    expect(capture.worker.buffer.video.map((chunk) => chunk.timestampUs)).toEqual(
      Array.from({ length: 11 }, (_, index) => timestampOf(15 + index)),
    );
    // No duration on the frames: one frame interval at the measured rate.
    expect(capture.worker.buffer.video[0].durationUs).toBe(33_333);
    // The bytes are the chunk's, copied out once.
    expect([...new Uint8Array(capture.worker.buffer.video[0].data)]).toEqual(Array(50).fill(1));
  });

  it('gives the chunks of frames without a duration one frame interval, where Chrome says 0', async () => {
    FakeVideoEncoder.chunkDuration = 0;
    const capture = harness();
    await capture.feed(0, 20);

    expect(capture.worker.buffer.video.map((chunk) => chunk.durationUs)).toEqual(
      Array(6).fill(33_333),
    );
    expect(capture.worker.buffer.bufferSeconds).toBeCloseTo(6 / 30, 3);
  });

  it("keeps the encoder's decoder config with the buffer, its description copied", async () => {
    const capture = harness();
    await capture.feed(0, 20);

    const config = capture.worker.buffer.videoTrack?.decoderConfig;
    expect(config?.codec).toBe('vp09.00.40.08');
    expect(config?.description).toBeInstanceOf(ArrayBuffer);
    expect([...new Uint8Array(config?.description as ArrayBuffer)]).toEqual([1, 2, 3]);
  });

  it('sends the counters once per second', async () => {
    const capture = harness();
    await capture.feed(0, 29);
    const first = capture.stats(arrivalOf(0) - 1 + 1000);

    // 30 frames in the first second, 15 of them after the warm-up.
    expect(first).toEqual({
      fps: 30,
      encodedFps: 15,
      dropped: 0,
      queue: 0,
      bufferSeconds: 0.5,
      bufferBytes: 50 + 14 * 10,
      codec: 'vp09.00.40.08',
      bitrate: 4_000_000,
      audioCodec: null,
      audioChunks: 0,
      audioState: 'off',
      // The frames' latency (T5.3): all of them came at the same time after their capture, so none
      // later than the soonest; the encoder answered at once; nothing queued or waiting.
      latency: {
        capture: { p50: 0, p95: 0, basis: 'timestamp' },
        encode: { p50: 0, p95: 0 },
        floorMs: OFFSET_MS,
        queueMax: 0,
        pending: 0,
        waiting: 0,
        frameIntervalMs: 33.3,
      },
      motion: { state: 'off', costMs: null },
      // When it was posted: the window's clock less this is how long its thread took to take it.
      postedHostMs: arrivalOf(0) - 1 + 1000,
    });
    await capture.feed(30, 59);
    expect(capture.stats(arrivalOf(0) - 1 + 2000)).toMatchObject({ fps: 30, encodedFps: 30 });
  });

  it('encodes the audio with AAC, else Opus, each chunk arriving with its first sample', async () => {
    FakeAudioEncoder.supported = new Set(['opus']);
    const capture = harness({ audio: true });
    const inputs: FakeAudio[] = [];
    for (let index = 0; index < 20; index += 1) {
      const data = new FakeAudio(T0 + index * 10_000);
      inputs.push(data);
      capture.now = OFFSET_MS + (T0 + index * 10_000) / 1000 + 12 + (index % 3);
      capture.audio.push(data);
      await settle();
    }

    expect(FakeAudioEncoder.instances[0].configs).toEqual([
      { codec: 'opus', sampleRate: 48_000, numberOfChannels: 1, bitrate: 128_000 },
    ]);
    expect(capture.stats(OFFSET_MS + T0 / 1000 + 1000).audioCodec).toBe('opus');
    const chunks = capture.worker.buffer.audio;
    expect(chunks).toHaveLength(9);
    // Chunk 1 starts 21.333 ms in: in input 2, which arrived at +12 + 2 ms, 1.333 ms into it.
    expect(chunks[1].timestampUs).toBe(T0 + 21_333);
    expect(chunks[1].arrivalHostMs).toBeCloseTo(OFFSET_MS + (T0 + 20_000) / 1000 + 14 + 1.333, 2);
    expect(capture.worker.buffer.audioTrack).toMatchObject({ codec: 'opus', sampleRate: 48_000 });
    expect(capture.worker.buffer.audioTrack?.decoderConfig?.codec).toBe('opus');
    expect(inputs.every((data) => data.closed)).toBe(true);
  });

  it.each([0, 162_776_429.9])(
    "places the sound where it was heard when the encoder's start lost 900 ms of it, on a clock %d ms from the frames' (T6.2)",
    async (clockMs) => {
      // The day session of 2026-12-31: the first input is read, the browser is slow to say
      // which codecs it encodes, and the microphone's stream drops 0.9 s of what comes meanwhile.
      let answer: () => void = () => undefined;
      FakeAudioEncoder.supportAnswer = new Promise((resolve) => {
        answer = resolve;
      });
      const capture = harness({ audio: true });
      const hear = async (ms: number): Promise<void> => {
        capture.now = OFFSET_MS + T0 / 1000 + ms;
        capture.audio.push(new FakeAudio(T0 - Math.round(clockMs * 1000) + ms * 1000));
        await settle();
      };
      await hear(0);
      answer();
      await settle();
      for (let ms = 900; ms < 3000; ms += 10) {
        await hear(ms);
      }
      await capture.feed(0, 89);

      // The last chunk ends with the last input, 3 s after the first: not 2.1 s after it.
      const taken = cut(capture.worker.buffer, arrivalOf(50), arrivalOf(89));
      const last = taken.audio?.chunks.at(-1);
      const rebaseMs = taken.audio?.rebaseMs ?? 0;
      const endMs = ((last?.timestampUs ?? 0) + (last?.durationUs ?? 0) - T0) / 1000 + rebaseMs;
      expect(Math.abs(endMs - 2990)).toBeLessThan(25);
      expect(taken.audio?.offsetFromVideoMs).toBeCloseTo(clockMs, 0);
      // The sound covers the cut from its first frame.
      const firstMs = ((taken.audio?.chunks[0].timestampUs ?? 0) - T0) / 1000 + rebaseMs;
      expect(firstMs).toBeLessThanOrEqual((taken.video.chunks[0].timestampUs - T0) / 1000);
    },
  );

  it('says how the audio goes in the counters: off, waiting, encoding and the chunks, stopped', async () => {
    const off = harness();
    await off.feed(0, 29);
    expect(off.stats(arrivalOf(30))).toMatchObject({ audioState: 'off', audioChunks: 0 });

    const capture = harness({ audio: true });
    await capture.feed(0, 29);
    expect(capture.stats(arrivalOf(30))).toMatchObject({ audioState: 'waiting', audioChunks: 0 });
    for (let index = 0; index < 20; index += 1) {
      capture.audio.push(new FakeAudio(T0 + index * 10_000));
      await settle();
    }
    expect(capture.stats(arrivalOf(31))).toMatchObject({
      audioState: 'encoding',
      audioChunks: 9,
      audioCodec: 'opus',
    });
    capture.audio.end();
    await settle();
    expect(capture.stats(arrivalOf(32))).toMatchObject({
      audioState: 'stopped',
      audioChunks: 9,
      audioCodec: null,
    });
    expect(capture.errors()).toEqual([
      {
        type: 'error',
        fatal: false,
        message: 'The microphone stopped sending audio (its track ended).',
      },
    ]);
  });

  it('says once that the microphone sends nothing, 3 s after the first frame, and records on', async () => {
    const capture = harness({ audio: true });
    const lastQuiet = Math.round((AUDIO_SILENCE_MS * 30) / 1000) - 1;
    await capture.feed(0, lastQuiet);
    expect(capture.errors()).toEqual([]);

    await capture.feed(lastQuiet + 1, lastQuiet + 40);

    expect(capture.errors()).toEqual([{ type: 'error', fatal: false, message: NO_AUDIO_DATA }]);
    expect(NO_AUDIO_DATA).toBe(
      'Recording without audio: the microphone sends no audio (muted, or held by another app).',
    );
    expect(capture.stats(arrivalOf(lastQuiet + 41)).audioState).toBe('waiting');
    // Audio that comes late is recorded all the same.
    for (let index = 0; index < 5; index += 1) {
      capture.audio.push(new FakeAudio(timestampOf(lastQuiet + 41) + index * 10_000));
      await settle();
    }
    expect(capture.worker.buffer.audio.length).toBeGreaterThan(0);
    expect(capture.errors()).toHaveLength(1);

    // Not said when the audio came in time, nor when none was asked for.
    for (const options of [{ audio: true }, {}]) {
      const other = harness(options);
      if (options.audio === true) {
        other.audio.push(new FakeAudio(T0));
        await settle();
      }
      await other.feed(0, lastQuiet + 40);
      expect(other.errors()).toEqual([]);
    }
  });

  it.each([
    ['mp4a.40.2', '11 88'],
    ['opus', 'none'],
  ])(
    "makes the audio's decoder config from the encoder's when its first chunk has none (%s)",
    async (codec, description) => {
      FakeAudioEncoder.supported = new Set([codec]);
      FakeAudioEncoder.describe = false;
      const capture = harness({ audio: true });
      for (let index = 0; index < 5; index += 1) {
        capture.audio.push(new FakeAudio(T0 + index * 10_000));
        await settle();
      }

      const config = capture.worker.buffer.audioTrack?.decoderConfig;
      const bytes = config?.description;
      expect(config).toMatchObject({ codec, sampleRate: 48_000, numberOfChannels: 1 });
      expect(
        bytes === undefined
          ? 'none'
          : Array.from(new Uint8Array(bytes as ArrayBuffer), (byte) =>
              byte.toString(16).padStart(2, '0'),
            ).join(' '),
      ).toBe(description);
      // The clips' reports say that the capture made it (which of issue #33's causes it was).
      await capture.feed(0, 40);
      capture.worker.handle({
        type: 'mux-and-write',
        id: 1,
        startHostMs: arrivalOf(20),
        endHostMs: arrivalOf(40),
        sessionId: '3f1c2b7e-8a4d-4f2e-9b1a-0c5d6e7f8a9b',
        index: 1,
        camera: 'laptop',
        segment: 'solve',
        fpsNominal: 30,
      });
      expect(capture.jobs.map((job) => job.audio.configMade)).toEqual([true]);
    },
  );

  it("keeps the encoder's own decoder config when it gave a whole one", async () => {
    const capture = harness({ audio: true });
    for (let index = 0; index < 5; index += 1) {
      capture.audio.push(new FakeAudio(T0 + index * 10_000));
      await settle();
    }
    await capture.feed(0, 40);
    capture.worker.handle({
      type: 'mux-and-write',
      id: 1,
      startHostMs: arrivalOf(20),
      endHostMs: arrivalOf(40),
      sessionId: '3f1c2b7e-8a4d-4f2e-9b1a-0c5d6e7f8a9b',
      index: 1,
      camera: 'laptop',
      segment: 'solve',
      fpsNominal: 30,
    });
    expect(capture.worker.buffer.audioTrack?.decoderConfig?.codec).toBe('opus');
    expect(capture.jobs.map((job) => job.audio)).toEqual([
      { state: 'encoding', data: 5, chunks: 2, error: null, configMade: false },
    ]);
  });

  it('records video only when no audio encoder takes the audio, and says so once', async () => {
    FakeAudioEncoder.supported = new Set();
    const capture = harness({ audio: true });
    const data = new FakeAudio(T0);
    capture.audio.push(data);
    await settle();
    await capture.feed(0, 20);

    expect(capture.errors()).toEqual([
      {
        type: 'error',
        fatal: false,
        message:
          'No audio encoder takes 48000 Hz, 1 channel(s) (tried mp4a.40.2, opus): recording video only.',
      },
    ]);
    expect(data.closed).toBe(true);
    expect(capture.audio.cancelled).toBe(true);
    expect(capture.encoder().encoded.length).toBeGreaterThan(0);
    expect(capture.stats(arrivalOf(21))).toMatchObject({ audioCodec: null, audioState: 'stopped' });
  });

  it('answers a cut with its chunks, and says why when there is nothing to cut', async () => {
    const capture = harness();
    capture.worker.handle({ type: 'cut', id: 1, startHostMs: 0, endHostMs: 1 });
    await capture.feed(0, 15 + 89);

    capture.worker.handle({
      type: 'cut',
      id: 2,
      startHostMs: arrivalOf(15 + 45),
      endHostMs: arrivalOf(15 + 80),
    });

    expect(capture.posted[0]).toEqual({
      type: 'cut-failed',
      id: 1,
      message: 'RangeError: Nothing is buffered yet.',
    });
    const answer = capture.posted[capture.posted.length - 1];
    if (answer.type !== 'cut-done') {
      throw new Error(`expected a cut, got ${answer.type}`);
    }
    expect(answer.id).toBe(2);
    expect(answer.cut.video.chunks[0]).toMatchObject({
      type: 'key',
      timestampUs: timestampOf(15 + 30),
    });
    expect(answer.cut.video.chunks).toHaveLength(51);
    expect(answer.cut.frames.t0HostMs).toBeCloseTo(arrivalOf(15 + 30), 1);
  });

  it('stops: readers cancelled, encoders closed, buffer emptied, then stopped', async () => {
    const capture = harness({ audio: true });
    capture.audio.push(new FakeAudio(T0));
    await capture.feed(0, 40);

    await capture.worker.stop();

    expect(capture.posted[capture.posted.length - 1]).toEqual({ type: 'stopped' });
    expect(capture.video.cancelled).toBe(true);
    expect(capture.audio.cancelled).toBe(true);
    expect(capture.encoder().state).toBe('closed');
    expect(FakeAudioEncoder.instances[0].state).toBe('closed');
    expect(capture.worker.buffer.video).toEqual([]);
    expect(capture.errors()).toEqual([]);
  });

  it("keeps the buffer when the camera's track ends: recording stops, cuts still work", async () => {
    const capture = harness();
    await capture.feed(0, 15 + 59);

    capture.video.end();
    await settle();

    expect(capture.errors()).toEqual([
      {
        type: 'error',
        fatal: true,
        message: 'The camera stopped sending frames (its track ended or the stream was closed).',
      },
    ]);
    expect(capture.worker.buffer.video).toHaveLength(60);
    capture.worker.handle({ type: 'cut', id: 3, startHostMs: 0, endHostMs: arrivalOf(1000) });
    expect(capture.posted[capture.posted.length - 1]).toMatchObject({ type: 'cut-done', id: 3 });
  });

  it("reports the encoder's failure as fatal and keeps the buffer", async () => {
    const capture = harness();
    await capture.feed(0, 40);

    capture.encoder().fail();
    await settle();
    await capture.feed(41, 45);

    expect(capture.errors()).toEqual([
      {
        type: 'error',
        fatal: true,
        message: 'The video encoder failed: EncodingError: the encoder crashed',
      },
    ]);
    expect(capture.worker.buffer.video).toHaveLength(26);
    expect(capture.video.cancelled).toBe(true);
  });

  it("encodes at the start's quality, at the new size too, and says the bitrate in the counters", async () => {
    const capture = harness({ quality: 'maximum' });
    await capture.feed(0, 10);
    // Still measuring the frame rate: no encoder, no bitrate yet.
    expect(capture.stats(arrivalOf(11))).toMatchObject({ codec: null, bitrate: null });

    await capture.feed(11, 40);
    expect(capture.encoder().configs[0]).toMatchObject({ width: 1920, height: 1080 });
    expect(capture.encoder().configs[0].bitrate).toBe(12_000_000);
    expect(capture.stats(arrivalOf(41))).toMatchObject({
      codec: 'vp09.00.40.08',
      bitrate: 12_000_000,
    });

    await capture.feed(41, 50, [1280, 720]);
    expect(capture.encoder().configs.map((config) => config.bitrate)).toEqual([
      12_000_000, 5_333_333,
    ]);
    expect(capture.stats(arrivalOf(51)).bitrate).toBe(5_333_333);
  });

  it('starts the buffer again at the new size when the frames change size', async () => {
    const capture = harness();
    await capture.feed(0, 40);
    const encoder = capture.encoder();

    await capture.feed(41, 50, [1080, 1920]);

    expect(encoder.configs.map((config) => [config.width, config.height])).toEqual([
      [1920, 1080],
      [1080, 1920],
    ]);
    expect(capture.worker.buffer.videoTrack).toMatchObject({ width: 1080, height: 1920 });
    expect(capture.worker.buffer.video).toHaveLength(10);
    expect(capture.worker.buffer.video[0]).toMatchObject({
      type: 'key',
      timestampUs: timestampOf(41),
    });
  });
});

describe('CaptureWorker saving clips', () => {
  const SESSION = '3f1c2b7e-8a4d-4f2e-9b1a-0c5d6e7f8a9b';
  const ports: MessagePort[] = [];

  afterEach(() => {
    for (const port of ports.splice(0)) {
      port.close();
    }
  });

  /**
   * A worker whose buffer holds the recorded sample (fixtures/media/), pushed as its encoders would
   * have, started with `clips` as its channel to the clip worker.
   */
  function sampleWorker(clips: MessageTarget | null) {
    const posted: WorkerToWindow[] = [];
    const worker = new CaptureWorker({
      VideoEncoder: undefined,
      AudioEncoder: undefined,
      now: () => 0,
      post: (message) => {
        transferList(message);
        posted.push(message);
      },
      every: () => () => undefined,
    });
    // No frame comes: the buffer filled below is what there is.
    void worker.start(
      new ReadableStream<FrameLike>(),
      null,
      resolveCaptureConfig({ audio: false }),
      30,
      clips,
    );
    const sample = readMediaSample();
    const buffer = worker.buffer;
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
    const request = (
      id: number,
      changes: Partial<MuxAndWriteRequest> = {},
    ): MuxAndWriteRequest => ({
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
    });
    return { worker, posted, sample, request };
  }

  it("only cuts: the clip's request and a copy of its cut go to the clip worker, the window hears nothing", () => {
    const jobs: ClipJob[] = [];
    const { worker, posted, sample, request } = sampleWorker(clipPort(jobs));

    worker.muxAndWrite(request(1, { segment: 'scramble' }));

    expect(posted).toEqual([]);
    expect(jobs).toHaveLength(1);
    const [job] = jobs;
    expect(job.type).toBe('clip-job');
    expect(job.request).toEqual(request(1, { segment: 'scramble' }));
    // What the clip's report needs: the seconds in the buffer, and the audio (none asked for here).
    expect(job.bufferSeconds).toBeCloseTo(worker.buffer.bufferSeconds, 3);
    expect(job.audio).toEqual({ state: 'off', data: 0, chunks: 0, error: null, configMade: false });
    expect(job.cut.video.chunks).toHaveLength(sample.video.chunks.length);
    expect(job.cut.frames.t0HostMs).toBe(sample.frames.t0HostMs);
    // The job moves its own copies of the bytes; the buffer keeps its own.
    const buffers = transferList(job);
    expect(buffers).toHaveLength(job.cut.video.chunks.length + (job.cut.audio?.chunks.length ?? 0));
    const own = new Set<ArrayBuffer>(worker.buffer.video.map((chunk) => chunk.data));
    expect(buffers.some((buffer) => own.has(buffer as ArrayBuffer))).toBe(false);
  });

  it('moves the copies through a channel: gone from the sender, whole at the clip worker, the buffer intact', async () => {
    const channel = new MessageChannel();
    ports.push(channel.port1, channel.port2);
    const arriving = new Promise<ClipJob>((resolve) => {
      channel.port2.addEventListener('message', (event: MessageEvent<ClipJob>) => {
        resolve(event.data);
      });
      channel.port2.start();
    });
    const { worker, request } = sampleWorker(channel.port1);

    worker.muxAndWrite(request(4));
    const job = await arriving;

    expect(job.request.id).toBe(4);
    expect(job.cut.video.chunks.every((chunk) => chunk.data.byteLength === chunk.byteLength)).toBe(
      true,
    );
    expect(worker.buffer.video.every((chunk) => chunk.data.byteLength === chunk.byteLength)).toBe(
      true,
    );
  });

  it('says why when there is nothing to cut, or no clip worker to send the cut to', () => {
    const jobs: ClipJob[] = [];
    const { worker, posted, sample, request } = sampleWorker(clipPort(jobs));
    const alone = sampleWorker(null);
    const empty = new CaptureWorker({
      VideoEncoder: undefined,
      AudioEncoder: undefined,
      now: () => 0,
      post: (message) => posted.push(message),
      every: () => () => undefined,
    });
    void empty.start(
      new ReadableStream<FrameLike>(),
      null,
      resolveCaptureConfig(),
      30,
      clipPort(jobs),
    );

    empty.muxAndWrite(request(1));
    worker.muxAndWrite(
      request(2, { startHostMs: sample.endHostMs, endHostMs: sample.startHostMs }),
    );
    alone.worker.muxAndWrite(request(3));

    expect(jobs).toEqual([]);
    expect(posted).toEqual([
      { type: 'mux-and-write-failed', id: 1, message: 'RangeError: Nothing is buffered yet.' },
      {
        type: 'mux-and-write-failed',
        id: 2,
        message: expect.stringMatching(/^RangeError: Cannot cut from/) as unknown,
      },
    ]);
    expect(alone.posted).toEqual([
      {
        type: 'mux-and-write-failed',
        id: 3,
        message: 'This capture has no clip worker to save clips.',
      },
    ]);
  });

  it('cuts each clip when asked, so that emptying the buffer afterwards changes none', async () => {
    const jobs: ClipJob[] = [];
    const { worker, request } = sampleWorker(clipPort(jobs));

    worker.muxAndWrite(request(1, { segment: 'scramble' }));
    worker.muxAndWrite(request(2));
    await worker.stop();

    expect(worker.buffer.video).toEqual([]);
    expect(jobs.map((job) => [job.request.id, job.cut.video.chunks.length > 0])).toEqual([
      [1, true],
      [2, true],
    ]);
  });
});

describe('CaptureWorker during a sync check', () => {
  /** A still picture, and the same with a bright square of 120 pixels at (600, 360). */
  const STILL = lumaPlane(1920, 1080, 16);
  const SQUARE = lumaPlane(1920, 1080, 16, [{ x: 600, y: 360, size: 120, value: 255 }]);

  /** Feeds frames `from` to `to` showing `picture(index)`, each arriving at its own host time. */
  async function feedPictures(
    capture: Harness,
    from: number,
    to: number,
    picture: (index: number) => Uint8Array,
    format: string | null = 'I420',
  ): Promise<SyntheticFrame[]> {
    const fed: SyntheticFrame[] = [];
    for (let index = from; index <= to; index += 1) {
      const frame = new SyntheticFrame(timestampOf(index), picture(index), 1920, 1080, format);
      capture.now = arrivalOf(index);
      if (capture.video.push(frame)) {
        fed.push(frame);
      }
      await settle();
    }
    return fed;
  }

  function samplesOf(posted: readonly WorkerToWindow[]) {
    return posted.flatMap((message) => (message.type === 'sync-sample' ? [message] : []));
  }

  function metersOf(posted: readonly WorkerToWindow[]) {
    return posted.flatMap((message) => (message.type === 'sync-meter' ? [message] : []));
  }

  it('sends the motion of every frame in the framing rectangle until the check stops, and keeps encoding', async () => {
    const capture = harness();
    capture.worker.handle({ type: 'sync-start', id: 7, rect: { x: 480, y: 240, w: 960, h: 480 } });

    const fed = await feedPictures(capture, 0, 29, (index) => (index >= 20 ? SQUARE : STILL));

    // First how the frames are read: copied, the rectangle (22% of the frame) on 160 × 80 pixels.
    expect(capture.posted.find((message) => message.type.startsWith('sync-'))).toEqual({
      type: 'sync-meter',
      id: 7,
      meter: {
        format: 'I420',
        path: 'copy',
        frameWidth: 1920,
        frameHeight: 1080,
        region: { x: 480, y: 240, w: 960, h: 480 },
        planeWidth: 160,
        planeHeight: 80,
        changeLevels: 12,
      },
    });
    expect(metersOf(capture.posted)).toHaveLength(1);
    const samples = samplesOf(capture.posted);
    // None for the first frame: there is nothing to compare it with.
    expect(samples).toHaveLength(29);
    expect(samples.every((message) => message.id === 7)).toBe(true);
    expect(samples[0].sample).toMatchObject({
      timestampUs: timestampOf(1),
      arrivalHostMs: arrivalOf(1),
      mean: 0,
      changed: 0,
    });
    // The square appears at frame 20: 20 × 20 of the rectangle's 160 × 80 pixels, 239 levels up.
    expect(samples.map((message) => message.sample.mean)).toEqual(
      Array.from({ length: 29 }, (_, k) => (k + 1 === 20 ? 7.469 : 0)),
    );
    expect(samples.map((message) => message.sample.changed)).toEqual(
      Array.from({ length: 29 }, (_, k) => (k + 1 === 20 ? 0.03125 : 0)),
    );
    expect(samples.every((message) => message.sample.costMs >= 0)).toBe(true);
    expect(capture.encoder().encoded.length).toBeGreaterThan(0);
    expect(fed.every((frame) => frame.closed)).toBe(true);

    // Another check's stop changes nothing; its own stops it.
    capture.worker.handle({ type: 'sync-stop', id: 8 });
    await feedPictures(capture, 30, 31, () => STILL);
    expect(samplesOf(capture.posted)).toHaveLength(31);
    capture.worker.handle({ type: 'sync-stop', id: 7 });
    await feedPictures(capture, 32, 35, () => SQUARE);
    expect(samplesOf(capture.posted)).toHaveLength(31);
    expect(capture.errors()).toEqual([]);
  });

  it('measures a whole synthetic 1080p frame on 320 × 180 pixels in under 2 ms (the median over 90 frames)', async () => {
    const capture = harness();
    capture.worker.handle({ type: 'sync-start', id: 1, rect: null });

    await feedPictures(capture, 0, 90, (index) => (index % 2 === 0 ? STILL : SQUARE));

    expect(metersOf(capture.posted).map((message) => message.meter)).toMatchObject([
      { region: { x: 0, y: 0, w: 1920, h: 1080 }, planeWidth: 320, planeHeight: 180 },
    ]);
    const samples = samplesOf(capture.posted);
    // The square: 20 × 20 of the 320 × 180 pixels.
    expect(samples[0].sample.changed).toBe(Math.round((400 / 57_600) * 1e6) / 1e6);
    const costs = samples.map((message) => message.sample.costMs).sort((a, b) => a - b);
    expect(costs).toHaveLength(90);
    const median = costs[45];
    console.log(
      `sync check in the worker, whole 1080p I420 frames on 320 × 180 in Node: median ` +
        `${String(median)} ms, 95th percentile ${String(costs[Math.ceil(0.95 * costs.length) - 1])} ms`,
    );
    expect(median).toBeLessThan(2);
  });

  it("ends the check, saying why, when the frames' pixels cannot be read; recording goes on", async () => {
    const capture = harness();
    capture.worker.handle({ type: 'sync-start', id: 3, rect: null });
    await capture.feed(0, 3);
    capture.worker.handle({ type: 'sync-start', id: 4, rect: null });
    await feedPictures(capture, 4, 6, () => STILL, null);

    expect(capture.posted.filter((message) => message.type.startsWith('sync-'))).toEqual([
      { type: 'sync-error', id: 3, message: "Error: The camera's frames cannot be read here." },
      {
        type: 'sync-error',
        id: 4,
        message: 'Error: The motion meter cannot read frames of no pixel format.',
      },
    ]);
    expect(capture.errors()).toEqual([]);
  });

  it('draws the frames it cannot copy where it has a canvas', async () => {
    const posted: WorkerToWindow[] = [];
    const worker = new CaptureWorker({
      VideoEncoder: FakeVideoEncoder,
      AudioEncoder: undefined,
      now: () => 0,
      post: (message) => posted.push(message),
      every: () => () => undefined,
      // A canvas that draws each frame as a flat picture of its timestamp's last digits.
      drawLuma: (frame, _region, size) => ({
        luma: new Uint8Array(size.width * size.height).fill(frame.timestamp % 100),
        ...size,
      }),
    });
    const video = new Source<FrameLike>();
    void worker.start(video.stream, null, resolveCaptureConfig(), 30);
    worker.handle({ type: 'sync-start', id: 5, rect: null });

    for (const timestamp of [1_000_010, 1_000_013, 1_000_020]) {
      video.push(new SyntheticFrame(timestamp, STILL, 1920, 1080, null));
      await settle();
    }

    expect(samplesOf(posted).map((message) => message.sample.mean)).toEqual([3, 7]);
    // No pixel moved by more than 12 levels.
    expect(samplesOf(posted).map((message) => message.sample.changed)).toEqual([0, 0]);
    // Drawn at the whole frame's 320 pixels.
    expect(metersOf(posted).map((message) => message.meter)).toEqual([
      {
        format: null,
        path: 'draw',
        frameWidth: 1920,
        frameHeight: 1080,
        region: { x: 0, y: 0, w: 1920, h: 1080 },
        planeWidth: 320,
        planeHeight: 180,
        changeLevels: 12,
      },
    ]);
  });
});

describe('CaptureWorker: the capture latency and the solves’ motion (T5.3)', () => {
  /** A still picture, and the same with a bright square of 120 pixels at (600, 360). */
  const STILL = lumaPlane(1920, 1080, 16);
  const SQUARE = lumaPlane(1920, 1080, 16, [{ x: 600, y: 360, size: 120, value: 255 }]);

  /** A frame whose `metadata()` gives its capture time, on the worker's time origin, as Chrome's may. */
  class TimedFrame extends SyntheticFrame {
    constructor(
      timestamp: number,
      pixels: Uint8Array,
      readonly captureTime: number,
    ) {
      super(timestamp, pixels);
    }

    metadata(): { captureTime: number } {
      return { captureTime: this.captureTime };
    }
  }

  /** A frame whose pixels take 4 ms to copy out: a slow device's. */
  class SlowFrame extends SyntheticFrame {
    override copyTo(
      destination: Uint8Array,
      options?: { rect?: { x: number; y: number; width: number; height: number } },
    ): Promise<{ offset: number; stride: number }[]> {
      const until = performance.now() + 4;
      while (performance.now() < until) {
        // Busy, as a copy out of a slow camera's frame would be.
      }
      return super.copyTo(destination, options);
    }
  }

  const TIME_ORIGIN = OFFSET_MS - 50_000;

  /**
   * Feeds frames `from` to `to` showing `picture(index)`, each reaching the worker `late(index)` ms
   * after the offset of the others (`arrivalOf`), as frames queued on the way would.
   */
  async function feedLate(
    capture: Harness,
    from: number,
    to: number,
    late: (index: number) => number,
    options: {
      picture?: (index: number) => Uint8Array;
      captureTimes?: boolean;
      make?: (index: number, pixels: Uint8Array) => SyntheticFrame;
    } = {},
  ): Promise<void> {
    for (let index = from; index <= to; index += 1) {
      const pixels = options.picture?.(index) ?? STILL;
      const timestamp = timestampOf(index);
      const frame =
        options.make?.(index, pixels) ??
        (options.captureTimes === true
          ? new TimedFrame(timestamp, pixels, timestamp / 1000 + OFFSET_MS - TIME_ORIGIN)
          : new SyntheticFrame(timestamp, pixels));
      capture.now = arrivalOf(index) + late(index);
      capture.video.push(frame);
      await settle();
    }
  }

  it("times each frame from its timestamp to its arrival: a step of 75 ms in the frames' delivery is in the next second's counters", async () => {
    const capture = harness();
    await feedLate(capture, 0, 29, () => 5);
    const first = capture.stats(arrivalOf(29) + 6);
    expect(first.latency?.capture).toEqual({ p50: 0, p95: 0, basis: 'timestamp' });
    expect(first.latency?.floorMs).toBeCloseTo(OFFSET_MS + 5, 3);
    // From frame 30 on the frames come 75 ms later than they did: the issue's step.
    await feedLate(capture, 30, 59, () => 80);
    const second = capture.stats(arrivalOf(59) + 81);
    expect(second.latency?.capture).toEqual({ p50: 75, p95: 75, basis: 'timestamp' });
    // The camera's own cadence stays what its timestamps say.
    expect(second.latency?.frameIntervalMs).toBe(33.3);
  });

  it('times the frames by the capture times the browser gives with them, from the time origin', async () => {
    const capture = harness({ timeOrigin: TIME_ORIGIN });
    await feedLate(capture, 0, 29, (index) => (index < 20 ? 9 : 31), { captureTimes: true });
    expect(capture.stats(arrivalOf(29) + 32).latency?.capture).toEqual({
      p50: 9,
      p95: 31,
      basis: 'capture-time',
    });
  });

  it("carries the track's floor from an earlier run: a pipeline started again on late frames says so", async () => {
    const capture = harness({ latencyFloorMs: OFFSET_MS + 5 });
    await feedLate(capture, 0, 29, () => 80);
    expect(capture.stats(arrivalOf(29) + 81).latency?.capture?.p50).toBe(75);
  });

  it("times each frame from its arrival to its chunk, and counts the frames waiting when read, the encoder's queue and what it holds", async () => {
    const capture = harness();
    await feedLate(capture, 0, 19, () => 5);
    const encoder = capture.encoder();
    encoder.holdOutput = true;
    encoder.encodeQueueSize = 4;
    // Three frames queued before the worker reads them: the last two were waiting.
    for (const index of [20, 21, 22]) {
      capture.video.push(new SyntheticFrame(timestampOf(index), STILL));
    }
    capture.now = arrivalOf(22) + 5;
    await settle();
    const held = capture.stats(arrivalOf(22) + 6).latency;
    expect(held?.waiting).toBe(2);
    expect(held?.queueMax).toBe(4);
    expect(held?.pending).toBe(3);
    // The encoder answers 20 ms later.
    capture.now = arrivalOf(22) + 25;
    encoder.release();
    const encoded = capture.stats(arrivalOf(22) + 26).latency;
    expect(encoded?.encode).toEqual({ p50: 20, p95: 20 });
    expect(encoded?.pending).toBe(0);
    expect(encoded?.queueMax).toBe(0);
    expect(encoded?.waiting).toBe(0);
  });

  it('gives each clip its frames’ latencies, the dropped ones too for the capture', async () => {
    const capture = harness();
    await feedLate(capture, 0, 44, (index) => (index < 30 ? 5 : 45));
    capture.worker.muxAndWrite({
      type: 'mux-and-write',
      id: 1,
      startHostMs: arrivalOf(15),
      endHostMs: arrivalOf(44) + 50,
      sessionId: 's',
      index: 1,
      camera: 'laptop',
      segment: 'scramble',
      fpsNominal: 30,
    });
    const [job] = capture.jobs;
    // 15 frames of the clip at 0 ms beyond the floor and 15 at 40.
    expect(job.latency).toEqual({
      capture: { p50: 0, p95: 40, basis: 'timestamp' },
      encode: { p50: 0, p95: 0 },
    });
    // A scramble clip carries no motion.
    expect(job.motion).toBeNull();
    // The buffer's chunks keep each frame's encode time (and no capture time, here).
    expect(capture.worker.buffer.video[0]).toMatchObject({ captureHostMs: null });
    expect(capture.worker.buffer.video[0].encodedHostMs).toBeTypeOf('number');
  });

  it("measures the solves' motion while asked, and gives a solve clip its frames' motion by their time after its first frame", async () => {
    const capture = harness();
    await feedLate(capture, 0, 14, () => 5);
    capture.worker.handle({ type: 'motion-meter', on: true, rect: null });
    // The square comes and goes every frame: each frame after the first measured changes as much.
    await feedLate(capture, 15, 59, () => 5, {
      picture: (index) => (index % 2 === 0 ? STILL : SQUARE),
    });
    capture.worker.handle({ type: 'motion-meter', on: false, rect: null });
    await feedLate(capture, 60, 74, () => 5);
    expect(capture.worker.motionKept).toBe(44);
    const stats = capture.stats(arrivalOf(74) + 6);
    expect(stats.motion.state).toBe('off');
    expect(stats.motion.costMs).toBeLessThan(2);

    capture.worker.muxAndWrite({
      type: 'mux-and-write',
      id: 2,
      startHostMs: arrivalOf(15),
      endHostMs: arrivalOf(74) + 50,
      sessionId: 's',
      index: 1,
      camera: 'laptop',
      segment: 'solve',
      fpsNominal: 30,
    });
    const motion = capture.jobs[0].motion;
    expect(motion).not.toBeNull();
    // The cut begins at the keyframe of frame 15; the first frame measured (15) has no motion yet.
    expect(motion?.t0HostMs).toBe(capture.jobs[0].cut.frames.t0HostMs);
    expect(motion?.atMs).toHaveLength(44);
    expect(motion?.atMs.slice(0, 3)).toEqual([33.3, 66.7, 100]);
    expect(new Set(motion?.changed)).toEqual(new Set([Math.round((400 / 57_600) * 1e6) / 1e6]));
    expect(motion?.costMs).toBe(stats.motion.costMs);
  });

  it('keeps the motion only as far back as the buffer goes', async () => {
    const capture = harness({ bufferSeconds: 1 });
    await feedLate(capture, 0, 14, () => 5);
    capture.worker.handle({ type: 'motion-meter', on: true, rect: null });
    await feedLate(capture, 15, 119, () => 5, {
      picture: (index) => (index % 2 === 0 ? STILL : SQUARE),
    });
    const buffered = capture.worker.buffer.video.length;
    expect(buffered).toBeLessThan(70);
    expect(capture.worker.motionKept).toBeLessThanOrEqual(buffered);
  });

  it('lets a sync check take the frames while it runs', async () => {
    const capture = harness();
    // After the warm-up (the buffer begins with the first frame encoded, and the motion with it).
    await feedLate(capture, 0, 14, () => 5);
    const picture = (index: number): Uint8Array => (index % 2 === 0 ? STILL : SQUARE);
    capture.worker.handle({ type: 'motion-meter', on: true, rect: null });
    await feedLate(capture, 15, 24, () => 5, { picture });
    const before = capture.worker.motionKept;
    expect(before).toBe(9);
    capture.worker.handle({ type: 'sync-start', id: 1, rect: null });
    await feedLate(capture, 25, 34, () => 5, { picture });
    expect(capture.worker.motionKept).toBe(before);
    expect(capture.posted.filter((message) => message.type === 'sync-sample')).toHaveLength(9);
    capture.worker.handle({ type: 'sync-stop', id: 1 });
    await feedLate(capture, 35, 44, () => 5, { picture });
    // Its own meter begins again after the check: the first frame after it is compared with
    // nothing (not with one from before the check), the nine after it are kept.
    expect(capture.worker.motionKept).toBe(before + 9);
  });

  it('goes off for the recording, saying why once, when it costs more than 3 ms a frame, or cannot read the frames', async () => {
    const slow = harness();
    slow.worker.handle({ type: 'motion-meter', on: true, rect: null });
    await feedLate(slow, 0, 14, () => 5, {
      make: (index, pixels) => new SlowFrame(timestampOf(index), pixels),
    });
    expect(slow.errors()).toEqual([
      {
        type: 'error',
        message: expect.stringMatching(
          /^The motion meter of the solves is off for this recording: it took \d+\.\d ms a frame \(more than 3\)\.$/u,
        ) as unknown,
        fatal: false,
      },
    ]);
    // Asked again (the next solve): it stays off, and the counters say why.
    slow.worker.handle({ type: 'motion-meter', on: true, rect: null });
    await feedLate(slow, 15, 20, () => 5);
    expect(slow.stats(arrivalOf(20) + 6).motion.state).toBe('costly');
    expect(slow.errors()).toHaveLength(1);

    const blind = harness();
    blind.worker.handle({ type: 'motion-meter', on: true, rect: null });
    await feedLate(blind, 0, 3, () => 5, {
      make: (index, pixels) => new SyntheticFrame(timestampOf(index), pixels, 1920, 1080, null),
    });
    expect(blind.errors()).toEqual([
      {
        type: 'error',
        message:
          'The motion meter of the solves is off for this recording: Error: The motion meter cannot read frames of no pixel format.',
        fatal: false,
      },
    ]);
    expect(blind.stats(arrivalOf(3) + 6).motion.state).toBe('unreadable');
    // Recording goes on.
    expect(blind.encoder().encoded.length).toBeGreaterThan(0);

    // A limit raised by the start's config (the end-to-end suite's loaded machines): it stays on.
    const lenient = harness({ motionCostLimitMs: 50 });
    lenient.worker.handle({ type: 'motion-meter', on: true, rect: null });
    await feedLate(lenient, 0, 14, () => 5, {
      make: (index, pixels) => new SlowFrame(timestampOf(index), pixels),
    });
    expect(lenient.errors()).toEqual([]);
    expect(lenient.stats(arrivalOf(14) + 6).motion.state).toBe('on');
  });
});
