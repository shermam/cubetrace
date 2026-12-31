// A clip's time against the host clock (docs/DATA-MODEL.md §7, §9): a frame's host time is when it
// reached the browser, later than the light by the camera's lag, which the sync check measures
// (`syncResidualMs`); the clip viewer (T3.8) places the moves and the gyro samples with it.
import type { VideoClip } from './attempt';
import type { CameraClock, CameraInfo } from './session';

/**
 * How far the camera's picture lags the cube in `clip`, in ms: its `syncResidualMs`, measured by
 * the sync check (docs/DATA-MODEL.md §6, §7), 0 when none was made. A frame whose host time is `t`
 * shows the world as it was at `t − lag`, so a move made at host time `m` is in the picture at
 * `m + lag`.
 */
export function clipLagMs(clip: VideoClip): number {
  return clip.syncResidualMs ?? 0;
}

/** The host time the picture at `seconds` into `clip` shows: `firstFrameHostMs + seconds × 1000 − lag`. */
export function clipHostMs(clip: VideoClip, seconds: number): number {
  return clip.firstFrameHostMs + seconds * 1000 - clipLagMs(clip);
}

/** Where `clip` shows the host time `hostMs`, in seconds from its first frame: the lag later. */
export function clipSeconds(clip: VideoClip, hostMs: number): number {
  return (hostMs + clipLagMs(clip) - clip.firstFrameHostMs) / 1000;
}

/** The platform a native camera app names itself by in its `hello` (docs/RTC.md §12). */
export const NATIVE_PLATFORM = 'android-native';

/**
 * Whether the frames of `clip` are timed by the camera's sensor, on a clock synced with the host's: a
 * native camera's (`camera`, the clip's entry in the session's `cameras`), whose capture latency then
 * is from the sensor's own time (docs/RTC.md §12). A browser's frames are timed by their arrival,
 * whatever its latency's basis; so are a native camera's whose sensor counts on a clock of its own,
 * which says no capture latency.
 */
export function sensorTimed(
  clip: Pick<VideoClip, 'captureLatencyMs'>,
  camera: Pick<CameraInfo, 'remote'> | undefined,
): boolean {
  return (
    camera?.remote?.platform === NATIVE_PLATFORM && clip.captureLatencyMs?.basis === 'capture-time'
  );
}

/**
 * The camera's lag behind the cube from a clip's own moves (docs/PLAN.md T5.3, docs/DATA-MODEL.md §7:
 * `motionLagMs`): the camera's sync check's lag (`offsetMs` of `check`, its entry in `clock.cameras`)
 * plus how far the clip's motion peak around its moves (`motionPeakMs`) sits from where the check's
 * own motion peaked around its turns (`motionPeakAtCheckMs`), ms to 0.1. The peak sits a little after
 * the camera's lag, by a constant of the camera and the hands, which the difference cancels. Null
 * without a peak, without a check (none, or a remote camera's entry before its check:
 * `clapperboardSamples` 0), or with a check that kept no peak of its own (fewer than four single
 * turns among its frames, none clear of its spread, a record written before T5.3), unless the frames
 * are `sensorTimed` (N4): with no delivery in their times, the motion peaks at the turns themselves
 * (docs/DEVICES.md: 0.8 to 1.8 ms before them at the median of three recordings, 3.7 before them in the
 * one check that had a peak), so that 0 stands for the check's peak and the lag is `offsetMs` plus
 * `motionPeakMs`.
 */
export function anchoredMotionLag(
  motionPeakMs: number | null | undefined,
  check: CameraClock | undefined,
  sensorTimed = false,
): number | null {
  const anchor = check?.motionPeakAtCheckMs ?? (sensorTimed ? 0 : null);
  if (
    check === undefined ||
    check.clapperboardSamples === 0 ||
    anchor === null ||
    motionPeakMs === undefined ||
    motionPeakMs === null
  ) {
    return null;
  }
  return Math.round((check.offsetMs + motionPeakMs - anchor) * 10) / 10 + 0;
}
