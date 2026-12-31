// When the encoded audio was heard (docs/PLAN.md, T6.2). Chrome's audio encoders stamp their chunks by
// counting samples from the first input's timestamp, whatever the timestamps of the inputs after it:
// audio that never reached the encoder (the microphone's stream drops what is not read in time) is not
// in the count, and every chunk after the gap is stamped early by the gap, for the rest of the
// recording. That is how the laptop's sound came 0.9 s early on 2026-12-31: the worker reads the first
// input, then waits for the browser to say which codecs it encodes, which can take more than a second
// (two cameras started at once), while the microphone's stream keeps only its last half second
// (`AUDIO_PROCESSOR_BUFFER`). So the chunks are placed here by the inputs their samples came from. Pure
// TypeScript: tested in Node.

/**
 * A chunk's count is corrected when it is this far, ms, from the timestamps of the inputs its samples
 * came from: a gap in the audio, or the drift between the microphone's sample clock and the clock of
 * its timestamps, which this bounds. Under it, the inputs' own jitter, the chunks stay evenly spaced.
 */
export const AUDIO_GAP_MS = 20;

/** An input given to the encoder: where its samples are in all of those given, and its times. */
interface AudioInput {
  readonly from: number;
  readonly to: number;
  readonly timestampUs: number;
  readonly arrivalHostMs: number;
}

/** When a chunk's first sample was heard, and when it reached the worker. */
export interface PlacedAudio {
  /** On the clock of the inputs' timestamps, µs. */
  readonly timestampUs: number;
  readonly arrivalHostMs: number;
}

/**
 * Follows the samples through an encoder: `input` for each input it is given, `place` for each chunk
 * that comes out, both in order.
 */
export class AudioTimeline {
  readonly #sampleRate: number;
  /** The inputs the chunks to come may start in, oldest first. */
  readonly #inputs: AudioInput[] = [];
  /** Samples given to the encoder. */
  #given = 0;
  /** The next chunk's first sample, among those given; null before the first chunk. */
  #next: number | null = null;
  /** The chunks say how long they are, so that their samples can be followed. */
  #counting = true;
  /** What goes onto the encoder's timestamps, µs. */
  #correctionUs = 0;
  #lastUs = Number.NEGATIVE_INFINITY;

  constructor(sampleRate: number) {
    this.#sampleRate = sampleRate;
  }

  input(timestampUs: number, samples: number, arrivalHostMs: number): void {
    const from = this.#given;
    this.#given += samples;
    this.#inputs.push({ from, to: this.#given, timestampUs, arrivalHostMs });
  }

  /**
   * Where a chunk goes, by its timestamp and duration as the encoder gave them; null when no input
   * behind it is known. The first chunk says where the encoder's count begins; from there each chunk
   * begins where the one before it ended. Never before the chunk before it. Without a duration
   * (0) the samples cannot be followed: from there the chunks keep the encoder's own timestamps.
   */
  place(timestampUs: number, durationUs: number): PlacedAudio | null {
    const oldest = this.#inputs.at(0);
    if (oldest === undefined) {
      return null;
    }
    if (durationUs <= 0) {
      this.#counting = false;
    }
    if (!this.#counting) {
      return this.#asStamped(timestampUs, durationUs);
    }
    const at = this.#next ?? this.#samples(timestampUs - oldest.timestampUs);
    // Whole samples: the durations are rounded to a microsecond, which would add up over an hour.
    this.#next = at + Math.max(0, this.#samples(durationUs));
    while (this.#inputs.length > 1 && this.#inputs[0].to <= at) {
      this.#inputs.shift();
    }
    const input = this.#inputs[0];
    const intoUs = ((at - input.from) * 1e6) / this.#sampleRate;
    const heardUs = input.timestampUs + intoUs;
    if (Math.abs(heardUs - timestampUs - this.#correctionUs) > AUDIO_GAP_MS * 1000) {
      this.#correctionUs = Math.round(heardUs - timestampUs);
    }
    return {
      timestampUs: this.#inOrder(timestampUs + this.#correctionUs, durationUs),
      arrivalHostMs: input.arrivalHostMs + intoUs / 1000,
    };
  }

  /**
   * A chunk by the encoder's timestamp (and the last correction, if any was made), arriving with the
   * input of that time.
   */
  #asStamped(timestampUs: number, durationUs: number): PlacedAudio {
    const heardUs = timestampUs + this.#correctionUs;
    while (this.#inputs.length > 1 && this.#inputs[1].timestampUs <= heardUs) {
      this.#inputs.shift();
    }
    const input = this.#inputs[0];
    return {
      timestampUs: this.#inOrder(heardUs, durationUs),
      arrivalHostMs: input.arrivalHostMs + (heardUs - input.timestampUs) / 1000,
    };
  }

  /** A step back shorter than a chunk overlaps the one before it; the order holds. */
  #inOrder(timestampUs: number, durationUs: number): number {
    this.#lastUs = Math.max(timestampUs, this.#lastUs + Math.max(1, Math.round(durationUs / 2)));
    return this.#lastUs;
  }

  #samples(us: number): number {
    return Math.round((us * this.#sampleRate) / 1e6);
  }
}
