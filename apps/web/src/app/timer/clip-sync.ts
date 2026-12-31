// The clip viewer's master clock (docs/PLAN.md T6.1): the arithmetic that plays every camera's clip
// of a segment as one picture. The clock `W` is the world's instant on the host clock; a clip's
// picture at `t` seconds shows the world at `firstFrameHostMs + 1000·t − lag` (core's `clipHostMs`),
// so for `W` the clip stands at `(W − firstFrameHostMs + lag) / 1000` (`clipSeconds`). Pure: the
// component drives the video elements with it.
import { type FramesJson, type VideoClip, clipHostMs, clipSeconds } from '@cubetrace/core';

/** When a clip's frames come, from its frames file ({@link clipTiming}) or without it ({@link nominalTiming}). */
export interface ClipTiming {
  /** Each frame's time from the first one, in ms: 0, then increasing. Never empty. */
  readonly times: readonly number[];
  /** The time a frame lasts, in ms: the median of the intervals. */
  readonly frameMs: number;
}

/** A clip and when its frames come. */
export interface TimedClip {
  readonly clip: VideoClip;
  readonly timing: ClipTiming;
}

/** A span of the world's time on the host clock, in ms. */
export interface Extent {
  readonly fromMs: number;
  readonly toMs: number;
}

/** Where a clip stands for an instant of the world. */
export interface Place {
  /** In seconds into the clip: the first frame before it begins, the last one after it ends. */
  readonly seconds: number;
  /** The clip has a picture of that instant; outside, it shows its first or last frame, paused. */
  readonly inside: boolean;
}

/** The rate taken for a clip that says none. */
const DEFAULT_FPS = 30;

/** A standing clip is put on its wanted time to within this, in ms: the frames' times are to 0.1. */
export const STANDING_TOLERANCE_MS = 0.5;

/**
 * How far into a frame a step lands, in ms: the frames file's times are rounded to 0.1 ms, and a seek
 * a hair before a frame's own time would show the frame before it.
 */
export const INTO_FRAME_MS = 1;

function nominalFrameMs(clip: VideoClip): number {
  return 1000 / (clip.fpsNominal > 0 ? clip.fpsNominal : DEFAULT_FPS);
}

/** When the frames of `clip` come, as its frames file has them (docs/DATA-MODEL.md §9). */
export function clipTiming(clip: VideoClip, frames: Pick<FramesJson, 'dtMs'>): ClipTiming {
  const intervals = frames.dtMs.slice(1);
  let at = 0;
  const times = [0, ...intervals.map((dt) => (at += dt))];
  const sorted = intervals.filter((dt) => dt > 0).sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const frameMs =
    sorted.length === 0
      ? nominalFrameMs(clip)
      : sorted.length % 2 === 1
        ? sorted[middle]
        : (sorted[middle - 1] + sorted[middle]) / 2;
  return { times, frameMs };
}

/** The same without the frames file: as many frames as the record says, at the nominal rate. */
export function nominalTiming(clip: VideoClip): ClipTiming {
  const frameMs = nominalFrameMs(clip);
  return {
    times: Array.from({ length: Math.max(1, clip.frames) }, (_, k) => k * frameMs),
    frameMs,
  };
}

/**
 * The frame rate of a clip, from its frames' times: the mean of the intervals without the gaps a
 * dropped frame leaves (over 1.5 times the median). The mean, since the file has the intervals to 0.1
 * ms: at 120 fps they read 8.3 and 8.4, and their median says 120.5.
 */
export function clipRate({ times, frameMs }: ClipTiming): number {
  const steady = times
    .slice(1)
    .map((time, k) => time - times[k])
    .filter((dt) => dt > 0 && dt <= 1.5 * frameMs);
  return steady.length === 0
    ? 1000 / frameMs
    : (1000 * steady.length) / steady.reduce((sum, dt) => sum + dt, 0);
}

function lastMs(timing: ClipTiming): number {
  return timing.times[timing.times.length - 1];
}

/**
 * The world's time the clips of a segment show between them: from the earliest first frame to the
 * latest last frame, each less its camera's lag. Its start depends on the record alone, so that the
 * times into it hold while the frames files are read. Null without a clip.
 */
export function clipsExtent(clips: readonly TimedClip[]): Extent | null {
  if (clips.length === 0) {
    return null;
  }
  return {
    fromMs: Math.min(...clips.map(({ clip }) => clipHostMs(clip, 0))),
    toMs: Math.max(...clips.map(({ clip, timing }) => clipHostMs(clip, lastMs(timing) / 1000))),
  };
}

/** Where `clip` stands for the world's instant `worldMs`: its wanted time, held within its frames. */
export function placeAt({ clip, timing }: TimedClip, worldMs: number): Place {
  const wanted = clipSeconds(clip, worldMs);
  const last = lastMs(timing) / 1000;
  return {
    seconds: Math.min(last, Math.max(0, wanted)),
    inside: wanted >= 0 && wanted <= last,
  };
}

/**
 * Whether a clip at `seconds` must be seeked to stand at `wanted`: while it plays, when it is more
 * than half a frame of its own rate away; while it stands, whenever it is not there
 * ({@link STANDING_TOLERANCE_MS}), so that a step always shows the next frame.
 */
export function needsSeek(
  seconds: number,
  wanted: number,
  frameMs: number,
  playing: boolean,
): boolean {
  return Math.abs(seconds - wanted) * 1000 > (playing ? frameMs / 2 : STANDING_TOLERANCE_MS);
}

/**
 * How long after a seek a playing clip is left to catch up by its rate ({@link catchUpRate}) before
 * another seek, in ms. A seek of a playing video takes the browser tens of ms (it decodes from the
 * keyframe before), while the clock goes on: the clip lands late by that much, more than half a
 * frame, and seeking it again at once would do the same, for ever, the picture never playing.
 */
export const SETTLE_MS = 1500;

/** The most a clip's rate leaves the speed to catch up: a fifth. */
export const MAX_TRIM = 0.2;

/** The time a clip aims to catch up in, in seconds, when that takes less than {@link MAX_TRIM}. */
const CATCH_UP_SECONDS = 0.3;

/**
 * The playback rate that brings a clip playing at `seconds` to `wanted`, at `speed`: faster when it
 * is behind, slower when ahead, by at most {@link MAX_TRIM}; the speed itself once it is within an
 * eighth of a frame.
 */
export function catchUpRate(
  seconds: number,
  wanted: number,
  frameMs: number,
  speed: number,
): number {
  const behind = wanted - seconds;
  if (Math.abs(behind) * 1000 <= frameMs / 8) {
    return speed;
  }
  const trim = behind / speed / CATCH_UP_SECONDS;
  // In steps of a hundredth: the rate is not set anew on every frame.
  return speed * (1 + Math.round(Math.min(MAX_TRIM, Math.max(-MAX_TRIM, trim)) * 100) / 100);
}

/** The clip whose frames are the shortest: the one a step follows. Null without a clip. */
export function fastestClip<T extends TimedClip>(clips: readonly T[]): T | null {
  return clips.reduce<T | null>(
    (best, clip) => (best === null || clip.timing.frameMs < best.timing.frameMs ? clip : best),
    null,
  );
}

/**
 * The world's instant a frame of the clip after (`direction` 1) or before (−1) `worldMs`: just into
 * the clip's next or previous frame by its own times (a dropped frame is one step), or a frame's
 * length away where the clip has no frame there.
 */
export function stepFrom(timed: TimedClip, worldMs: number, direction: 1 | -1): number {
  const { clip, timing } = timed;
  const intoClip = clipSeconds(clip, worldMs) * 1000;
  const inside =
    intoClip >= -STANDING_TOLERANCE_MS && intoClip <= lastMs(timing) + STANDING_TOLERANCE_MS;
  const next =
    timing.times.findLastIndex((time) => time <= intoClip + STANDING_TOLERANCE_MS) + direction;
  if (!inside || next < 0 || next >= timing.times.length) {
    return worldMs + direction * timing.frameMs;
  }
  const into = next === 0 ? 0 : INTO_FRAME_MS;
  return clipHostMs(clip, (timing.times[next] + into) / 1000);
}
