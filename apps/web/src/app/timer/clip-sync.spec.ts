import type { VideoClip } from '@cubetrace/core';

import {
  INTO_FRAME_MS,
  MAX_TRIM,
  type TimedClip,
  catchUpRate,
  clipRate,
  clipTiming,
  clipsExtent,
  fastestClip,
  needsSeek,
  nominalTiming,
  placeAt,
  stepFrom,
} from './clip-sync';

/** A clip of `frames` frames, `dt` ms apart, from `from` on the host clock, its camera `lag` late. */
function timed(from: number, frames: number, dt: number, lag: number | null = null): TimedClip {
  const clip: VideoClip = {
    camera: 'laptop',
    segment: 'solve',
    file: 'laptop.solve.mp4',
    bytes: 1,
    codec: 'avc1.640028',
    audio: null,
    width: 1920,
    height: 1080,
    crop: null,
    fpsNominal: 1000 / dt,
    frames,
    firstFrameHostMs: from,
    framesFile: 'laptop.solve.frames.json',
    syncResidualMs: lag,
    truncatedStart: false,
  };
  const dtMs = [0, ...Array<number>(frames - 1).fill(dt)];
  return { clip, timing: clipTiming(clip, { dtMs }) };
}

describe('clipTiming and nominalTiming', () => {
  const { clip } = timed(0, 5, 20);

  it('add up the frames file’s intervals; a frame lasts their median, a dropped one or not', () => {
    const { times, frameMs } = clipTiming(clip, { dtMs: [0, 30, 40, 80, 30, 34] });
    expect(times).toEqual([0, 30, 70, 150, 180, 214]);
    expect(frameMs).toBe(34);
    expect(clipTiming(clip, { dtMs: [0, 30, 40] }).frameMs).toBe(35);
  });

  it('take the nominal rate for a clip of one frame, and without the file', () => {
    expect(clipTiming(clip, { dtMs: [0] })).toEqual({ times: [0], frameMs: 20 });
    expect(nominalTiming(clip)).toEqual({ times: [0, 20, 40, 60, 80], frameMs: 20 });
    expect(nominalTiming({ ...clip, fpsNominal: 0, frames: 0 })).toEqual({
      times: [0],
      frameMs: 1000 / 30,
    });
  });
});

describe('clipsExtent', () => {
  it('goes from the earliest first frame to the latest last one, each less its camera’s lag', () => {
    expect(clipsExtent([])).toBeNull();
    expect(clipsExtent([timed(1000, 11, 100)])).toEqual({ fromMs: 1000, toMs: 2000 });
    expect(clipsExtent([timed(1000, 11, 100), timed(900, 6, 100), timed(1500, 11, 100)])).toEqual({
      fromMs: 900,
      toMs: 2500,
    });
    // A picture 150 ms late shows the world 150 ms before its frames' times.
    expect(clipsExtent([timed(1000, 11, 100), timed(1100, 11, 100, 150)])).toEqual({
      fromMs: 950,
      toMs: 2000,
    });
  });
});

describe('placeAt', () => {
  it('puts a clip where it shows the world’s instant, the lag later', () => {
    expect(placeAt(timed(1000, 11, 100), 1400)).toEqual({ seconds: 0.4, inside: true });
    expect(placeAt(timed(1000, 11, 100, 50), 1400)).toEqual({ seconds: 0.45, inside: true });
    // Two cameras at one instant: their own times, the same world.
    expect(placeAt(timed(800, 11, 100, 120), 1400)).toEqual({ seconds: 0.72, inside: true });
  });

  it('holds the first frame before the clip and the last one after it', () => {
    const clip = timed(1000, 11, 100, 50);
    expect(placeAt(clip, 900)).toEqual({ seconds: 0, inside: false });
    expect(placeAt(clip, 950)).toEqual({ seconds: 0, inside: true });
    expect(placeAt(clip, 1950)).toEqual({ seconds: 1, inside: true });
    expect(placeAt(clip, 1951)).toEqual({ seconds: 1, inside: false });
  });
});

describe('needsSeek', () => {
  it('while playing, past half a frame of the clip’s own rate', () => {
    expect(needsSeek(1, 1.016, 1000 / 30, true)).toBe(false);
    expect(needsSeek(1, 1.017, 1000 / 30, true)).toBe(true);
    expect(needsSeek(1.017, 1, 1000 / 30, true)).toBe(true);
    expect(needsSeek(1, 1.009, 1000 / 60, true)).toBe(true);
    expect(needsSeek(1, 1.008, 1000 / 60, true)).toBe(false);
  });

  it('while standing, whenever it is not there', () => {
    expect(needsSeek(1, 1.0004, 1000 / 30, false)).toBe(false);
    expect(needsSeek(1, 1.001, 1000 / 30, false)).toBe(true);
  });
});

describe('catchUpRate', () => {
  it('leaves the speed by a fifth at most, in hundredths, and not within an eighth of a frame', () => {
    expect(catchUpRate(1, 1.004, 1000 / 30, 1)).toBe(1);
    expect(catchUpRate(1, 1.03, 1000 / 30, 1)).toBe(1.1);
    expect(catchUpRate(1.03, 1, 1000 / 30, 1)).toBe(0.9);
    expect(catchUpRate(1, 3, 1000 / 30, 1)).toBe(1 + MAX_TRIM);
    expect(catchUpRate(1, 1.015, 1000 / 30, 0.5)).toBe(0.55);
  });
});

describe('stepFrom', () => {
  it('goes by the frames of the fastest clip', () => {
    const slow = timed(1000, 31, 33.3);
    const fast = timed(1000, 61, 16.7);
    expect(fastestClip([slow, fast])).toBe(fast);
    expect(fastestClip([])).toBeNull();
  });

  it('lands just into the next and the previous frame, over a dropped one too', () => {
    const { clip } = timed(1000, 4, 30, 50);
    const dropped: TimedClip = { clip, timing: clipTiming(clip, { dtMs: [0, 30, 60, 30] }) };
    const at = (ms: number): number => 950 + ms;
    let world = at(0);
    const visited = [1, 1, 1].map(() => (world = stepFrom(dropped, world, 1)) - 950);
    expect(visited).toEqual([30, 90, 120].map((ms) => ms + INTO_FRAME_MS));
    // From inside a frame, back to the one before it, and to the very start.
    expect(stepFrom(dropped, at(80), -1)).toBe(at(0));
    expect(stepFrom(dropped, at(100), -1)).toBe(at(30 + INTO_FRAME_MS));
  });

  it('goes by the 8.3 ms of a 120 fps clip beside the laptop’s (N3)', () => {
    const { clip } = timed(1000, 601, 1000 / 120, -40);
    // Its frames file as the native app writes it: intervals to 0.1 ms, two of 8.3 and one of 8.4.
    const dtMs = [0, ...Array.from({ length: 600 }, (_, k) => (k % 3 === 2 ? 8.4 : 8.3))];
    const native: TimedClip = {
      clip: { ...clip, fpsNominal: 120 },
      timing: clipTiming(clip, { dtMs }),
    };
    expect(native.timing.frameMs).toBe(8.3);
    // Its rate is not the median's 120.5, nor lowered by a dropped frame.
    expect(clipRate(native.timing)).toBeCloseTo(120, 6);
    const dropped = dtMs.map((dt, k) => (k === 300 ? 16.7 : dt));
    expect(clipRate(clipTiming(clip, { dtMs: dropped }))).toBeCloseTo(120, 1);
    expect(clipRate(clipTiming(clip, { dtMs: [0] }))).toBeCloseTo(120, 6);
    expect(nominalTiming(native.clip).frameMs).toBeCloseTo(8.333, 3);
    expect(fastestClip([timed(1000, 151, 33.3), timed(1000, 301, 16.7), native])).toBe(native);
    // Its lag of −40 ms: its first frame is of the world at 1040.
    const start = 1040;
    let world = start;
    const forward = [1, 1, 1, 1].map(() => (world = stepFrom(native, world, 1)) - start);
    [8.3, 16.6, 25, 33.3].forEach((ms, k) => {
      expect(forward[k]).toBeCloseTo(ms + INTO_FRAME_MS, 6);
    });
    const back = [-1, -1].map(() => (world = stepFrom(native, world, -1)) - start);
    expect(back[0]).toBeCloseTo(25 + INTO_FRAME_MS, 6);
    expect(back[1]).toBeCloseTo(16.6 + INTO_FRAME_MS, 6);
  });

  it('goes a frame’s length where the clip has no frame', () => {
    const clip = timed(1000, 11, 100);
    expect(stepFrom(clip, 500, 1)).toBe(600);
    expect(stepFrom(clip, 2300, -1)).toBe(2200);
    expect(stepFrom(clip, 2000, 1)).toBe(2100);
    expect(stepFrom(clip, 1000, -1)).toBe(900);
  });
});
