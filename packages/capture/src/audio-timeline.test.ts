import { describe, expect, it } from 'vitest';

import { AUDIO_GAP_MS, AudioTimeline, type PlacedAudio } from './audio-timeline';

const RATE = 48_000;
/** AAC's chunk, 1024 samples, as the encoder rounds its duration. */
const CHUNK = 1024;
const CHUNK_US = 21_333;

/**
 * An encoder that counts samples from its first input, as Chrome's do, over inputs of 10 ms at
 * `times` (µs); each input arrives 5 ms after its timestamp.
 */
function encode(times: readonly number[]): { stamped: number; placed: PlacedAudio }[] {
  const timeline = new AudioTimeline(RATE);
  const out: { stamped: number; placed: PlacedAudio }[] = [];
  times.forEach((timestampUs, k) => {
    timeline.input(timestampUs, 480, timestampUs / 1000 + 5);
    while ((out.length + 1) * CHUNK <= (k + 1) * 480) {
      const stamped = times[0] + Math.round((out.length * CHUNK * 1e6) / RATE);
      const placed = timeline.place(stamped, CHUNK_US);
      if (placed === null) {
        throw new Error('No input behind the chunk.');
      }
      out.push({ stamped, placed });
    }
  });
  return out;
}

const steady = (from: number, count: number, stepUs = 10_000): number[] =>
  Array.from({ length: count }, (_, k) => from + Math.round(k * stepUs));

describe('AudioTimeline', () => {
  it("keeps the encoder's timestamps while the audio is whole, whatever its inputs' jitter", () => {
    const times = steady(1_000_000, 500).map((t, k) => t + (k % 3) * 3000);
    for (const { stamped, placed } of encode(times)) {
      expect(placed.timestampUs).toBe(stamped);
      expect(Math.abs(placed.arrivalHostMs - stamped / 1000 - 5)).toBeLessThan(10);
    }
  });

  it('moves the chunks after a gap by the gap, at the start or later', () => {
    const chunks = encode([0, ...steady(900_000, 200), ...steady(3_400_000, 200)]);
    const at = (ms: number): number =>
      chunks[Math.floor((ms * RATE) / 1000 / CHUNK)].placed.timestampUs;
    // 1 s and 3 s of samples in: after the first gap (890 ms), and after both (500 ms more).
    expect(at(1000) - 1_890_000).toBeLessThan(1000);
    expect(at(1000) - 1_890_000).toBeGreaterThan(-22_000);
    expect(at(3000) - 4_390_000).toBeLessThan(1000);
    expect(at(3000) - 4_390_000).toBeGreaterThan(-22_000);
  });

  it("follows the inputs' clock when the microphone's samples drift from it", () => {
    // 100 ppm for 20 minutes: 120 ms, which a count of samples would be off by at the end.
    const chunks = encode(steady(0, 120_000, 10_001));
    const { stamped, placed } = chunks[chunks.length - 1];
    const heardUs = stamped * 1.0001;
    expect(heardUs - stamped).toBeGreaterThan(100_000);
    expect(Math.abs(placed.timestampUs - heardUs)).toBeLessThanOrEqual(AUDIO_GAP_MS * 1000 + 1);
    // And the other way, never going back.
    const back = encode(steady(0, 120_000, 9_999)).map((chunk) => chunk.placed.timestampUs);
    expect(back.every((t, k) => k === 0 || t > back[k - 1])).toBe(true);
    expect(Math.abs(back[back.length - 1] - stamped * 0.9999)).toBeLessThan(21_000);
  });

  it("keeps the encoder's own timestamps when it does not say how long its chunks are", () => {
    const timeline = new AudioTimeline(RATE);
    for (let k = 0; k < 100; k++) {
      timeline.input(k * 10_000, 480, k * 10 + 5);
    }
    for (let k = 0; k < 45; k++) {
      const stamped = Math.round((k * CHUNK * 1e6) / RATE);
      const placed = timeline.place(stamped, 0);
      expect(placed?.timestampUs).toBe(stamped);
      expect(placed?.arrivalHostMs).toBeCloseTo(stamped / 1000 + 5, 6);
    }
  });

  it('knows nothing of a chunk without an input', () => {
    expect(new AudioTimeline(RATE).place(0, CHUNK_US)).toBeNull();
  });
});
