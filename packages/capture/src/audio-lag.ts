// Where a clip's sound is, by the cube's own clicks (docs/PLAN.md, T6.2): every turn clicks, so the
// onsets of the clip's audio averaged at the attempt's moves, shifted by a lag, peak at the lag the
// sound is recorded with. The coordinator's measurement of 2026-12-31, which found the laptop's sound
// 0.9 s early, done by the clip worker for every clip with sound: the audio band-passed (2 to 10 kHz,
// the clicks' band, above the voices'), its level every millisecond, the rises of that level as the
// onsets, their mean at the moves over the lags of −2.5 to +0.5 s. It differs from the script in two
// constants: the loudest onsets are held to a ceiling, and the mean is smoothed over 15 ms, not 7.
// Plain TypeScript, no browser API but the decoder it is given: tested in Node.
import type { CutAudio } from './cut';

/** The lags tried, ms after the cube's time of a move: a sound early by up to 2.5 s … */
export const AUDIO_LAG_FROM_MS = -2500;
/** … or late by up to 0.5 s. */
export const AUDIO_LAG_TO_MS = 500;

/** Fewer moves within the sound than this measure nothing. */
export const MIN_CLICK_MOVES = 10;

/**
 * A peak stands out when it is this many standard deviations above the mean over all the lags. The
 * three clips the method was made on have 5.6 to 7.4; the same moves with the intervals between them
 * shuffled, 2,000 times a clip, have 4.5 to 5.1 at their 99th percentile (docs/DEVICES.md).
 */
export const MIN_AUDIO_LAG_Z = 5;

/**
 * Onsets louder than all but this share of the rises are held to it: otherwise a cube set down on the
 * table, or a word, weighs as much as dozens of clicks and makes a peak wherever a few moves meet it.
 */
const LOUDEST_SHARE = 0.02;

/** The clicks' band, Hz. */
const BAND_HZ = [2000, 10_000] as const;
/** The quality factors of the two sections of a fourth-order Butterworth filter. */
const BUTTERWORTH_Q = [0.541_196, 1.306_563] as const;
/** The mean over the lags is smoothed over this many ms. */
const SMOOTH_MS = 15;

/** The sound's lag after the cube's time, and how far its peak stands out. */
export interface AudioLag {
  /** Negative when the sound leads. */
  readonly lagMs: number;
  /** The peak's height over the mean of all the lags, in their standard deviations. */
  readonly z: number;
}

/** One second-order section of a filter, running over samples in turn. */
class Biquad {
  #x1 = 0;
  #x2 = 0;
  #y1 = 0;
  #y2 = 0;
  readonly #b0: number;
  readonly #b1: number;
  readonly #a1: number;
  readonly #a2: number;

  constructor(kind: 'low' | 'high', hz: number, q: number, sampleRate: number) {
    const w = (2 * Math.PI * hz) / sampleRate;
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    this.#b1 = (kind === 'low' ? 1 - Math.cos(w) : -(1 + Math.cos(w))) / a0;
    this.#b0 = Math.abs(this.#b1) / 2;
    this.#a1 = (-2 * Math.cos(w)) / a0;
    this.#a2 = (1 - alpha) / a0;
  }

  run(samples: Float32Array): void {
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i];
      const y =
        this.#b0 * (x + this.#x2) + this.#b1 * this.#x1 - this.#a1 * this.#y1 - this.#a2 * this.#y2;
      this.#x2 = this.#x1;
      this.#x1 = x;
      this.#y2 = this.#y1;
      this.#y1 = y;
      samples[i] = y;
    }
  }
}

/**
 * The level of a clip's sound in the clicks' band, a value a millisecond from the clip's first frame.
 * The audio comes block by block, in order, each at the time the decoder gives it. The decoder counts
 * samples from the first chunk, as the encoder does, so that a gap between the chunks is not in those
 * times: a sound with one is not measured (`audioGapMs`).
 */
export class ClickBand {
  readonly #sampleRate: number;
  readonly #filters: readonly Biquad[];
  readonly #energy: number[] = [];
  readonly #count: number[] = [];

  constructor(sampleRate: number) {
    this.#sampleRate = sampleRate;
    const [low, high] = BAND_HZ;
    this.#filters = BUTTERWORTH_Q.flatMap((q) => [
      new Biquad('high', low, q, sampleRate),
      // A microphone of 16 kHz has nothing above the band to take out.
      ...(high < 0.45 * sampleRate ? [new Biquad('low', high, q, sampleRate)] : []),
    ]);
  }

  /** The samples (mono, changed here) that begin `atMs` after the clip's first frame. */
  add(atMs: number, samples: Float32Array): void {
    for (const filter of this.#filters) {
      filter.run(samples);
    }
    const perSample = 1000 / this.#sampleRate;
    for (let i = 0; i < samples.length; i++) {
      const bin = Math.floor(atMs + i * perSample);
      if (bin < 0) {
        continue;
      }
      while (this.#energy.length <= bin) {
        this.#energy.push(0);
        this.#count.push(0);
      }
      this.#energy[bin] += samples[i] * samples[i];
      this.#count[bin] += 1;
    }
  }

  /** The onsets: how much the level, smoothed over 3 ms, rises from each millisecond to the next. */
  onsets(): Float64Array {
    const n = this.#energy.length;
    const level = (k: number): number =>
      k < 0 || k >= n || this.#count[k] === 0 ? 0 : Math.sqrt(this.#energy[k] / this.#count[k]);
    const onsets = new Float64Array(n);
    let before = (level(0) + level(1)) / 3;
    for (let k = 0; k < n; k++) {
      const now = (level(k - 1) + level(k) + level(k + 1)) / 3;
      onsets[k] = Math.max(0, now - before);
      before = now;
    }
    return onsets;
  }
}

/**
 * The lag at which the `onsets` (a value a millisecond from the clip's first frame) are highest on
 * average at the `moves` (ms after that frame, on the cube's time); null with fewer than
 * {@link MIN_CLICK_MOVES} of them within the sound, or when no lag stands out
 * ({@link MIN_AUDIO_LAG_Z}).
 */
export function clickLag(onsets: Float64Array, moves: readonly number[]): AudioLag | null {
  const lags = AUDIO_LAG_TO_MS - AUDIO_LAG_FROM_MS + 1;
  const at = moves.map((move) => Math.round(move));
  if (at.filter((move) => move >= 0 && move < onsets.length).length < MIN_CLICK_MOVES) {
    return null;
  }
  const rises = [...onsets].filter((onset) => onset > 0).sort((a, b) => a - b);
  const loudest = rises.at(Math.floor((1 - LOUDEST_SHARE) * (rises.length - 1))) ?? 0;
  const held = onsets.map((onset) => Math.min(onset, loudest));
  const means = new Float64Array(lags);
  for (let k = 0; k < lags; k++) {
    let sum = 0;
    let count = 0;
    for (const move of at) {
      const index = move + AUDIO_LAG_FROM_MS + k;
      if (index >= 0 && index < onsets.length) {
        sum += held[index];
        count += 1;
      }
    }
    means[k] = count >= MIN_CLICK_MOVES ? sum / count : 0;
  }
  const half = (SMOOTH_MS - 1) / 2;
  const smooth = means.map((_, k) => {
    let sum = 0;
    for (let j = Math.max(0, k - half); j <= Math.min(lags - 1, k + half); j++) {
      sum += means[j];
    }
    return sum / SMOOTH_MS;
  });
  const mean = smooth.reduce((sum, value) => sum + value, 0) / lags;
  const deviation = Math.sqrt(smooth.reduce((sum, value) => sum + (value - mean) ** 2, 0) / lags);
  const top = smooth.reduce((best, value, k) => (value > smooth[best] ? k : best), 0);
  const z = deviation > 0 ? (smooth[top] - mean) / deviation : 0;
  return z < MIN_AUDIO_LAG_Z
    ? null
    : { lagMs: AUDIO_LAG_FROM_MS + top, z: Math.round(z * 10) / 10 };
}

/** The parts of a decoded `AudioData` read here. */
export interface DecodedAudio {
  readonly timestamp: number;
  readonly sampleRate: number;
  readonly numberOfFrames: number;
  readonly numberOfChannels: number;
  copyTo(
    destination: Float32Array,
    options: { readonly planeIndex: number; readonly format: 'f32-planar' },
  ): void;
  close(): void;
}

/** The browser's `AudioDecoder` and `EncodedAudioChunk`, as far as this file uses them. */
export interface AudioDecoding {
  readonly AudioDecoder: new (init: {
    output(data: DecodedAudio): void;
    error(error: DOMException): void;
  }) => {
    configure(config: AudioDecoderConfig): void;
    decode(chunk: EncodedAudioChunk): void;
    flush(): Promise<void>;
    readonly state: CodecState;
    close(): void;
  };
  readonly EncodedAudioChunk: new (init: EncodedAudioChunkInit) => EncodedAudioChunk;
}

/** Chunks further apart than this, ms, leave a gap in the sound; under it, the timeline's corrections. */
export const AUDIO_HOLE_MS = 40;

/**
 * The gaps between a cut's audio chunks, ms in all: 0 for a whole sound. Neither the decoder here nor,
 * most likely, a player sees them: both count samples, so that the sound after a gap comes early by it,
 * and no single lag says where the sound is.
 */
export function audioGapMs(chunks: CutAudio['chunks']): number {
  let sumMs = 0;
  for (let k = 1; k < chunks.length; k++) {
    const before = chunks[k - 1];
    const gapMs = (chunks[k].timestampUs - before.timestampUs - before.durationUs) / 1000;
    if (gapMs > AUDIO_HOLE_MS) {
      sumMs += gapMs;
    }
  }
  return Math.round(sumMs);
}

/**
 * The lag of a cut's sound behind the cube's time by the clicks of `movesHostMs` (host ms, by the
 * attempt's clock fit), decoded once: the chunks as the clip has them, placed on the frames' clock
 * (`rebaseMs`), the first frame at `firstFrameUs` (its timestamp) and `t0HostMs`. Null as `clickLag`,
 * and without a decoder config or chunks, or with a gap in the sound (`audioGapMs`); rejects when the
 * audio cannot be decoded, and once `signal` aborts, which closes the decoder.
 */
export async function measureAudioLag(
  decoding: AudioDecoding,
  audio: CutAudio,
  firstFrameUs: number,
  t0HostMs: number,
  movesHostMs: readonly number[],
  signal?: AbortSignal,
): Promise<AudioLag | null> {
  const config = audio.decoderConfig;
  if (
    config === null ||
    audio.chunks.length === 0 ||
    movesHostMs.length < MIN_CLICK_MOVES ||
    audioGapMs(audio.chunks) > 0
  ) {
    return null;
  }
  let band: ClickBand | undefined;
  let failure: unknown;
  const decoder = new decoding.AudioDecoder({
    output: (data) => {
      try {
        band ??= new ClickBand(data.sampleRate);
        band.add((data.timestamp - firstFrameUs) / 1000 + audio.rebaseMs, mono(data));
      } catch (error: unknown) {
        failure ??= error;
      } finally {
        data.close();
      }
    },
    error: (error) => {
      failure ??= error;
    },
  });
  const close = (): void => {
    if (decoder.state !== 'closed') {
      decoder.close();
    }
  };
  signal?.addEventListener('abort', close, { once: true });
  try {
    decoder.configure(config);
    for (const { type, timestampUs, durationUs, data } of audio.chunks) {
      decoder.decode(
        new decoding.EncodedAudioChunk({
          type,
          timestamp: timestampUs,
          duration: durationUs,
          data,
        }),
      );
    }
    await decoder.flush();
  } finally {
    signal?.removeEventListener('abort', close);
    close();
  }
  if (failure !== undefined) {
    throw failure instanceof Error ? failure : new Error('The audio could not be decoded.');
  }
  return band === undefined
    ? null
    : clickLag(
        band.onsets(),
        movesHostMs.map((move) => move - t0HostMs),
      );
}

/** The mean of the channels. */
function mono(data: DecodedAudio): Float32Array {
  const samples = new Float32Array(data.numberOfFrames);
  const plane = new Float32Array(data.numberOfFrames);
  for (let channel = 0; channel < data.numberOfChannels; channel++) {
    data.copyTo(plane, { planeIndex: channel, format: 'f32-planar' });
    for (let i = 0; i < samples.length; i++) {
      samples[i] += plane[i] / data.numberOfChannels;
    }
  }
  return samples;
}
