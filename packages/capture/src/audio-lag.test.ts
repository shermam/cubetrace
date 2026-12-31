import { describe, expect, it } from 'vitest';

import {
  ClickBand,
  MIN_AUDIO_LAG_Z,
  audioGapMs,
  clickLag,
  measureAudioLag,
  type AudioDecoding,
  type AudioLag,
  type DecodedAudio,
} from './audio-lag';
import type { CutAudio } from './cut';

const RATE = 48_000;
const SECONDS = 20;

/** Numbers from 0 to 1 that are the same on every run. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fff_ffff;
    return state / 0x7fff_ffff;
  };
}

/** A solve's moves, 150 to 300 ms apart from 3 s on, ms from the clip's first frame. */
function solveMoves(count = 60): number[] {
  const random = seeded(7);
  let at = 3000;
  return Array.from({ length: count }, () => (at += 150 + 150 * random()));
}

/**
 * 20 s of a room: noise, a voice's low tone, and a click (3 ms of a 5 kHz ring) `lagMs` after each
 * move, but for one move in four, silent as some turns are, and twice as many other knocks, louder.
 */
function room(moves: readonly number[], lagMs: number | null): Float32Array {
  const random = seeded(42);
  const samples = Float32Array.from(
    { length: SECONDS * RATE },
    (_, i) => 0.004 * (random() - 0.5) + 0.2 * Math.sin((2 * Math.PI * 180 * i) / RATE),
  );
  const click = (ms: number, loud: number): void => {
    const from = Math.round((ms * RATE) / 1000);
    for (let i = 0; i < 0.003 * RATE; i++) {
      if (from + i >= 0 && from + i < samples.length) {
        samples[from + i] += loud * Math.exp(-i / 40) * Math.sin((2 * Math.PI * 5000 * i) / RATE);
      }
    }
  };
  if (lagMs !== null) {
    moves.forEach((move, k) => {
      if (k % 4 !== 3) {
        click(move + lagMs + 16 * (random() - 0.5), 0.05);
      }
    });
  }
  for (let k = 0; k < 20; k++) {
    click(random() * SECONDS * 1000, 0.5);
  }
  return samples;
}

function measure(samples: Float32Array, moves: readonly number[]): AudioLag | null {
  const band = new ClickBand(RATE);
  for (let i = 0; i < samples.length; i += 1024) {
    band.add((i * 1000) / RATE, samples.slice(i, i + 1024));
  }
  return clickLag(band.onsets(), moves);
}

describe('clickLag', () => {
  it.each([0, 26, -896, -2400, 450])("finds the clicks %d ms from the cube's time", (lagMs) => {
    const moves = solveMoves();
    const lag = measure(room(moves, lagMs), moves);
    expect(Math.abs((lag?.lagMs ?? Number.NaN) - lagMs)).toBeLessThanOrEqual(10);
    expect(lag?.z).toBeGreaterThan(MIN_AUDIO_LAG_Z);
  });

  it('finds nothing without clicks, in silence, or with fewer than ten moves', () => {
    const moves = solveMoves();
    expect(measure(room(moves, null), moves)).toBeNull();
    expect(measure(new Float32Array(SECONDS * RATE), moves)).toBeNull();
    expect(measure(room(moves, 0), moves.slice(0, 9))).toBeNull();
    // Moves after the sound's end do not count.
    expect(measure(room(moves, 0).slice(0, 4 * RATE), moves)).toBeNull();
  });
});

/**
 * A decoder whose chunks are their samples (stereo, the second channel silent), timed as Chrome's: by
 * counting samples from the first chunk, whatever the timestamps of the chunks after it. `hang`: its
 * flush settles only when it is closed.
 */
function fakeDecoding(options: { fail?: boolean; hang?: boolean } = {}): {
  decoding: AudioDecoding;
  closed: () => number;
} {
  let closed = 0;
  class Chunk {
    constructor(readonly init: EncodedAudioChunkInit) {}
  }
  class Decoder {
    state: CodecState = 'unconfigured';
    #firstUs: number | null = null;
    #samples = 0;
    #giveUp: (error: DOMException) => void = () => undefined;
    constructor(
      readonly init: { output(data: DecodedAudio): void; error(error: DOMException): void },
    ) {}
    configure(): void {
      this.state = 'configured';
    }
    decode(chunk: unknown): void {
      if (options.fail === true) {
        this.init.error(new DOMException('no such audio', 'EncodingError'));
        return;
      }
      const { timestamp, data } = (chunk as Chunk).init;
      const samples = new Float32Array(data as ArrayBuffer);
      this.#firstUs ??= timestamp;
      const countedUs = this.#firstUs + Math.round((this.#samples * 1e6) / RATE);
      this.#samples += samples.length;
      this.init.output({
        timestamp: countedUs,
        sampleRate: RATE,
        numberOfFrames: samples.length,
        numberOfChannels: 2,
        copyTo: (to, { planeIndex }) => {
          to.set(planeIndex === 0 ? samples : new Float32Array(samples.length));
        },
        close: () => {
          closed += 1;
        },
      });
    }
    flush(): Promise<void> {
      return options.hang === true
        ? new Promise((_, reject) => {
            this.#giveUp = reject;
          })
        : Promise.resolve();
    }
    close(): void {
      this.state = 'closed';
      this.#giveUp(new DOMException('closed', 'AbortError'));
    }
  }
  return {
    decoding: { AudioDecoder: Decoder, EncodedAudioChunk: Chunk } as unknown as AudioDecoding,
    closed: () => closed,
  };
}

/** `samples` as a cut's audio, in chunks of 1024, on a clock `rebaseMs` behind the frames'. */
function cutOf(samples: Float32Array, firstFrameUs: number, rebaseMs: number): CutAudio {
  const chunks = Array.from({ length: Math.floor(samples.length / 1024) }, (_, k) => ({
    kind: 'audio' as const,
    type: 'key' as const,
    timestampUs: firstFrameUs - rebaseMs * 1000 + Math.round((k * 1024 * 1e6) / RATE),
    durationUs: 21_333,
    byteLength: 4096,
    arrivalHostMs: 0,
    data: samples.slice(k * 1024, (k + 1) * 1024).buffer,
  }));
  return {
    codec: 'opus',
    sampleRate: RATE,
    numberOfChannels: 2,
    decoderConfig: { codec: 'opus', sampleRate: RATE, numberOfChannels: 2 },
    chunks,
    arrival: null,
    offsetFromVideoMs: rebaseMs,
    rebaseMs,
  };
}

describe('measureAudioLag', () => {
  const T0_HOST_MS = 1_798_000_000_000;
  const moves = solveMoves();
  const host = moves.map((move) => T0_HOST_MS + move);

  it("measures a cut's sound where the clip has it, on a clock of its own or not", async () => {
    for (const rebaseMs of [0, 162_776_429.9]) {
      const { decoding, closed } = fakeDecoding();
      const audio = cutOf(room(moves, -300), 5_000_000, rebaseMs);
      const lag = await measureAudioLag(decoding, audio, 5_000_000, T0_HOST_MS, host);
      expect(Math.abs((lag?.lagMs ?? Number.NaN) + 300)).toBeLessThanOrEqual(10);
      expect(closed()).toBe(audio.chunks.length);
    }
  });

  it('does not measure a sound with a gap, which the decoder does not see', async () => {
    const { decoding } = fakeDecoding();
    const audio = cutOf(room(moves, 20), 0, 0);
    const holed = { ...audio, chunks: audio.chunks.filter((_, k) => k < 60 || k > 110) };
    const lag = await measureAudioLag(decoding, holed, 0, T0_HOST_MS, host);
    expect(lag).toBeNull();
    // The 51 chunks left out, 21.3 ms each; steps of the timeline's corrections are no gap.
    expect(audioGapMs(holed.chunks)).toBe(1088);
    expect(audioGapMs(audio.chunks)).toBe(0);
    const stepped = audio.chunks.map((chunk, k) =>
      k < 60 ? chunk : { ...chunk, timestampUs: chunk.timestampUs + 25_000 },
    );
    expect(audioGapMs(stepped)).toBe(0);
    expect(
      await measureAudioLag(decoding, { ...audio, chunks: stepped }, 0, T0_HOST_MS, host),
    ).not.toBeNull();
  });

  it('closes a decoder that does not answer when it is told to stop', async () => {
    const { decoding } = fakeDecoding({ hang: true });
    const aborter = new AbortController();
    const audio = cutOf(room(moves, 0), 0, 0);
    const measuring = measureAudioLag(decoding, audio, 0, T0_HOST_MS, host, aborter.signal);
    aborter.abort();
    await expect(measuring).rejects.toThrow('closed');
  });

  it('says nothing of a cut it cannot measure, and rejects sound that does not decode', async () => {
    const audio = cutOf(room(moves, 0), 0, 0);
    const { decoding } = fakeDecoding();
    const none = { ...audio, decoderConfig: null };
    expect(await measureAudioLag(decoding, none, 0, T0_HOST_MS, host)).toBeNull();
    expect(
      await measureAudioLag(decoding, { ...audio, chunks: [] }, 0, T0_HOST_MS, host),
    ).toBeNull();
    expect(await measureAudioLag(decoding, audio, 0, T0_HOST_MS, [])).toBeNull();
    const broken = fakeDecoding({ fail: true }).decoding;
    await expect(measureAudioLag(broken, audio, 0, T0_HOST_MS, host)).rejects.toThrow(
      'no such audio',
    );
  });
});
