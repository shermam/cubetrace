import {
  DestroyRef,
  Injectable,
  InjectionToken,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import {
  AttemptMachine,
  CubeClockFit,
  anchoredMotionLag,
  sensorTimed,
  GYRO_FILE,
  GYRO_LEAD_MS,
  GYRO_TAIL_MS,
  GyroBuffer,
  createSession,
  formatMove,
  generateScramble,
  gyroFile,
  gyroSummary,
  isSolved,
  labelFor,
  summarize,
  withBattery,
  type AttemptEvents,
  type AttemptRecord,
  type AttemptState,
  type BatteryReading,
  type CameraClock,
  type CameraIdentity,
  type CameraInfo,
  type CubeInfo,
  type Facelets,
  type GyroSummary,
  type ScrambleProgress,
  type SessionRecord,
  type SessionStore,
  type VideoClip,
} from '@cubetrace/core';
import type { CubeBatteryEvent, CubeEvent, CubeGyroEvent, CubeMoveEvent } from '@cubetrace/gan';
import type { StorageProblem } from '@cubetrace/storage';
import { Subject, type Observable } from 'rxjs';

import { APP_BUILD } from '../../environments/version';
import { SessionIndexService } from '../cloud/session-index';
import { CubeService } from '../cube/cube-service';
import { BROWSER_GLOBALS, hostNow } from '../device/browser-globals';
import { StorageService } from '../device/storage-service';
import { WakeLockService } from '../device/wake-lock-service';
import { DiagnosticsService } from '../diagnostics/diagnostics-service';
import { SettingsService, hostPlatform } from '../settings/settings-service';
import { errorMessage } from '../shared/error-message';
import { ATTEMPT_FILES } from './attempt-files';
import { ClipsInFlight } from './clips-in-flight';
import { clipsOnDevice } from './clips-on-device';
import { PICKUP_THRESHOLD_DEG, rotationDeg, type Quaternion } from './pickup';
import { SessionChanges } from './session-changes';
import { SESSION_STORAGE } from './session-storage';
import { sessionMean } from './session-stats';
import { timerDisplay } from './timer-display';
import { NO_UNDO, nextUndoGuide, type UndoGuide } from './undo-guide';

/** The `localStorage` key of the current session's id: a reload resumes that session. */
export const CURRENT_SESSION_KEY = 'cubetrace.currentSession';

/**
 * How long an attempt waits, after a cube connects, for the cube to say what it is (its `hardware`
 * event, which session.json records and which tells a different cube from the session's). A GAN
 * cube answers within a second; after this the attempt begins anyway, in the current session, or
 * in a new one that records {@link UNKNOWN_CUBE}.
 */
export const HARDWARE_WAIT_MS = 3000;

/**
 * After a sync check ends (T2.8), the timer tracks no attempt until the cube has been still this
 * long, ms, or the check's result is dismissed: the turns a solver still makes for the check go to
 * no attempt.
 */
export const SYNC_SETTLE_MS = 2000;

/**
 * Once a sync check's suspension ends (T2.8), no attempt begins until the cube has been still this
 * long, ms: a turn made just then is the check's, not a scramble's.
 */
export const SYNC_GRACE_MS = 1000;

/**
 * The gyro file of an attempt is written this long after its window ends (1 s after the attempt,
 * `GYRO_TAIL_MS`, as the clips' margin), so that the samples up to the window's end have arrived from
 * the cube (T3.7): the time the recording gives the encoder (`ENCODER_SETTLE_MS`).
 */
export const GYRO_SETTLE_MS = 250;

/**
 * An attempt's `attempt.done` event (T3.9, docs/DIAGNOSTICS.md) waits for its clips and its gyro
 * file (`ClipsInFlight`), so that it counts them, at most this long after the attempt ended, ms.
 */
export const DONE_EVENT_WAIT_MS = 15_000;

/** The cube of a session created before the cube said what it is. */
export const UNKNOWN_CUBE: CubeInfo = {
  model: 'Unknown cube',
  hardware: '',
  firmware: '',
  gyro: false,
  productDate: null,
};

/** Makes the scrambles: @cubetrace/core's `generateScramble`; the unit tests give fixed ones. */
export type ScrambleSource = () => Promise<string>;

export const SCRAMBLE_SOURCE = new InjectionToken<ScrambleSource>('SCRAMBLE_SOURCE', {
  providedIn: 'root',
  factory: () => generateScramble,
});

/** The current attempt as the timer page shows it: a snapshot of its machine. */
export interface AttemptView {
  /** Its 1-based position in the session. */
  readonly index: number;
  readonly scramble: string;
  readonly state: AttemptState;
  readonly progress: ScrambleProgress;
  readonly events: AttemptEvents;
  /** While scrambling off the scramble's path: the moves that bring the cube back. */
  readonly undo: UndoGuide;
}

/**
 * Where the timer is, for the page's status line: `loading` (reading the stored session),
 * `sync-check` (a sync check is under way: no attempt is tracked, T2.5), `no-cube`, `connecting`,
 * `solve-first` (a cube is connected but not solved), `scramble-wait` (making a scramble),
 * `cube-info` (waiting for the cube to say what it is, which a new session records), `next` (an
 * attempt ended; auto-advance is off, so the next one waits for Next), the attempt's own
 * `scrambling`, `armed` and `solving`, and `paused` (an attempt is under way and the cube is gone).
 */
export type TimerPhase =
  | 'loading'
  | 'sync-check'
  | 'no-cube'
  | 'connecting'
  | 'solve-first'
  | 'scramble-wait'
  | 'cube-info'
  | 'next'
  | 'scrambling'
  | 'armed'
  | 'solving'
  | 'paused';

/** A stored session, for the Sessions page. */
export interface SessionListItem {
  readonly session: SessionRecord;
  readonly attempts: number;
  /** As the solve list writes the mean: a time, `DNF` or `–`. */
  readonly mean: string;
  /**
   * The clips of its attempts (their `video` entries, T2.4), the bytes of their MP4s on this device,
   * and how many are no longer on it, deleted once uploaded (T3.3: `video[].local` false, from the
   * attempts' folders since T4.2a).
   */
  readonly clips: number;
  readonly clipBytes: number;
  readonly cloudClips: number;
  /** The session the timer is recording. */
  readonly current: boolean;
  /** Its `attempt.json` files that could not be read, left out of `attempts` and `mean`. */
  readonly unreadable: readonly StorageProblem[];
}

/** The stored sessions, for the Sessions page. */
export interface SessionList {
  /** The readable sessions, newest first. */
  readonly sessions: readonly SessionListItem[];
  /** The sessions whose `session.json` could not be read, which can only be deleted. */
  readonly unreadable: readonly StorageProblem[];
}

/**
 * An attempt, as the recording (T2.4) names it: its session, its index, and when its scramble was
 * shown (`events.scrambleShown`), which tells it from an attempt begun again with the same index
 * (after "Mark as solved", or when "Delete last" freed the index).
 */
export interface AttemptRef {
  readonly session: string;
  readonly index: number;
  readonly scrambleShown: number;
}

/**
 * What happens to an attempt, for the recording (T2.4), which saves a clip of its scramble and one
 * of its solve: `armed`, its scramble is done (the time of its first move, or of the scramble's
 * end when no move was seen, and of the scramble's end); `ended`, its record is saved (solved or a
 * DNF: `endMs` is `solveEnd`, or the time of the DNF); `dropped`, it went without a record (a
 * skip, "Mark as solved", a new connection of the demo cube, a new session, its session deleted),
 * with the clips kept for it (`attachClip`), whose files are now nobody's.
 */
export type AttemptMilestone =
  | {
      readonly type: 'armed';
      readonly attempt: AttemptRef;
      readonly scrambleStart: number;
      readonly scrambleDone: number;
    }
  | {
      readonly type: 'ended';
      readonly attempt: AttemptRef;
      readonly record: AttemptRecord;
      readonly endMs: number;
    }
  | {
      readonly type: 'dropped';
      readonly attempt: AttemptRef;
      readonly clips: readonly VideoClip[];
    };

/** What `attachClip` did with a clip: kept for a record to come, saved in one, or nothing. */
export type ClipAttachment = 'kept' | 'saved' | 'gone';

/**
 * The name a session tells a camera by (`labelFor`'s `deviceLabel`, T2.14: the browser's name for
 * it), with a remote camera's model where the phone gave one (T5.6, `remote.model`). The host knows
 * a phone by its installation id only while its page is open (no record keeps one): after a reload,
 * two phones whose cameras the browser names alike ("camera 0, facing back") are still two devices
 * by their models, each getting its label back as it pairs again in whatever order; two phones of
 * one model, or without one, by the name alone, as before (`SessionService`'s `labelIn` has the
 * order of the rules: an entry without a model, recorded before T5.6, is matched by the name alone).
 */
export function identityName(camera: Pick<CameraInfo, 'deviceLabel' | 'remote'>): string {
  const model = camera.remote?.model ?? null;
  return model === null || model === ''
    ? camera.deviceLabel
    : `${camera.deviceLabel}\u0000${model}`;
}

/** The device ids of a session's cameras by their labels, as known on this page (T2.14). */
interface CameraIds {
  readonly session: string;
  readonly ids: ReadonlyMap<string, string>;
}

/** An attempt under way or just ended, with what its machine does not expose. */
interface Current {
  readonly machine: AttemptMachine;
  readonly session: string;
  readonly index: number;
  readonly scramble: string;
  /** Clips saved while it was under way, for its record (T2.4). */
  clips: VideoClip[];
}

/**
 * `clip` with its camera's lag behind the cube in `session` as its `syncResidualMs` (T2.5: the
 * `offsetMs` of the camera's sync check, `clock.cameras`), unless it has one; null before a check.
 * A remote camera's entry before its check (T4.1 writes its clock sync there, the clapperboard's
 * fields at 0 until a sync check of the camera measures them, T4.3) is no check: its clips keep null.
 * Since T5.3 a solve clip whose motion peaked around its moves (`motionPeakMs`) also gets its
 * camera's lag from them (`motionLagMs`, core's `anchoredMotionLag`: the check's `offsetMs` plus how
 * far the peak moved from the check's own), unless it has one; null without a check that kept its
 * peak, but for a native camera's clip, whose frames its sensor timed (N4, core's `sensorTimed`). The recording's `clip.saved` event and the Timer page's line read the clip so.
 */
export function withCameraLag(clip: VideoClip, session: SessionRecord | null): VideoClip {
  if (session === null) {
    return clip;
  }
  const sync = session.clock.cameras[clip.camera] as CameraClock | undefined;
  if (sync === undefined || sync.clapperboardSamples === 0) {
    return clip;
  }
  const residual = clip.syncResidualMs ?? sync.offsetMs;
  const motionLag =
    clip.motionLagMs === undefined || clip.motionLagMs === null
      ? anchoredMotionLag(
          clip.motionPeakMs,
          sync,
          sensorTimed(
            clip,
            session.cameras.find((camera) => camera.label === clip.camera),
          ),
        )
      : clip.motionLagMs;
  if (residual === clip.syncResidualMs && motionLag === (clip.motionLagMs ?? null)) {
    return clip;
  }
  // A clip written before T5.3 (no motionPeakMs) stays without the field: its text is unchanged.
  return 'motionLagMs' in clip || motionLag !== null
    ? { ...clip, syncResidualMs: residual, motionLagMs: motionLag }
    : { ...clip, syncResidualMs: residual };
}

/** `clips` with `clip`, which replaces the clip of the same camera and segment. */
function withClip(clips: readonly VideoClip[], clip: VideoClip): VideoClip[] {
  const at = clips.findIndex((c) => c.camera === clip.camera && c.segment === clip.segment);
  return at < 0 ? [...clips, clip] : clips.map((c, k) => (k === at ? clip : c));
}

/** Whether `record` is the attempt `ref` names. */
function isAttempt(record: AttemptRecord, ref: AttemptRef): boolean {
  return (
    record.session === ref.session &&
    record.index === ref.index &&
    record.events.scrambleShown === ref.scrambleShown
  );
}

/** `notes` with one more line. */
function withNote(notes: string, line: string): string {
  return notes === '' ? line : `${notes}\n${line}`;
}

/** The states of an attempt under way: not over yet. */
type ActiveState = Extract<AttemptState, 'scrambling' | 'armed' | 'solving'>;

function isActive(state: AttemptState): state is ActiveState {
  return state === 'scrambling' || state === 'armed' || state === 'solving';
}

/** The attempt `ref` as `SessionService.doneWaiting` keys it. */
function doneKey(ref: AttemptRef): string {
  return `${ref.session}/${String(ref.index)}/${String(ref.scrambleShown)}`;
}

/** The attempt `current` as the recording names it. */
function refOf(current: Current): AttemptRef {
  return {
    session: current.session,
    index: current.index,
    scrambleShown: current.machine.events.scrambleShown,
  };
}

/** The cube as the connection describes it: a `CubeInfo`, or the driver's `hardware` event. */
type CubeDescription = Omit<CubeInfo, 'productDate'> & { productDate?: string | null };

function sameCube(cube: CubeInfo, hardware: CubeDescription): boolean {
  return (
    cube.model === hardware.model &&
    cube.hardware === hardware.hardware &&
    cube.firmware === hardware.firmware &&
    cube.gyro === hardware.gyro
  );
}

/**
 * The timer's state (docs/PLAN.md, T1.6b): the current session and its attempts, the attempt under
 * way as an `AttemptMachine` fed by `CubeService.events$`, and the session store. Every state
 * transition comes from @cubetrace/core; this service decides when attempts begin and end, keeps
 * the records, and exposes signals for the pages.
 *
 * - An attempt begins when a cube is connected, no attempt is under way, and the cube is solved
 *   (the machine starts from a solved cube; otherwise the page says "Solve the cube first"). Its
 *   scramble is the one on screen: the demo solve's when the demo cube has just connected, else
 *   one generated in advance. Its index follows the last saved attempt's.
 * - Moves go to the machine, whose record keeps the cube clock fit of the attempt's own moves, and
 *   to the session's coarse clock fit, which starts over with every connection (the cube's clock
 *   restarts at 0). A `facelets` report that differs from the machine's state is adopted
 *   (`resync`), so the attempt follows the cube; its record then says `replayOk: false` if moves
 *   of the solve went unseen. The gyroscope marks the pickup: the first reading after the attempt
 *   is armed is the reference, and a rotation of more than 15° from it is the pickup.
 * - When an attempt ends (solved or DNF) its record is saved with the session's summary and
 *   clock fit; with auto-advance the next attempt begins at once with a scramble generated
 *   during the solve. A disconnection pauses the running time and leaves the attempt as it is;
 *   when the cube connects again it continues, after a resync if the cube moved meanwhile. A new
 *   connection of the demo cube replays its solve from the start, so it drops an attempt under
 *   way and begins one with the demo's scramble.
 * - "Mark as solved" (a `facelets` event flagged `reset`, T1.14) drops the attempt under way
 *   (scrambling, armed or solving) without a record and begins it again from the solved state,
 *   with the same scramble and number; an attempt that has ended is untouched. A reset never
 *   produces a record: the solved state it brings is not the end of a solve.
 * - A session is created with its first attempt (or by New session while a cube is connected),
 *   and a new one when a different cube connects (the first attempt of a connection waits for the
 *   cube to say what it is, up to {@link HARDWARE_WAIT_MS}); its id is kept in `localStorage`, so a
 *   reload resumes it. The screen is kept on while a cube is connected and a session is open, and
 *   persistent storage is asked for once, with the first session created.
 * - The cube's whole record (T3.7): every `gyro` event goes into a ring buffer of the last 10
 *   minutes (`GyroBuffer`, nothing allocated per event), and once an attempt ends, a second after
 *   it (its window's end margin, `GYRO_TAIL_MS`, plus `GYRO_SETTLE_MS`), the samples from 2 s
 *   before its first scramble turn to that second after its end are written to its folder as
 *   `gyro.json` and the record is saved again with `gyro`, their summary; meanwhile `ClipsInFlight`
 *   holds the attempt back from the upload queue, as a clip still to come does. No file for a cube
 *   without a gyroscope, or an attempt without a sample in its window; a file that cannot be
 *   written is noted in the session's `notes` (`gyro failed: …`). Each move's counter and packet
 *   flag go to the machine, which keeps them with the move and logs the states it adopts at a
 *   resync; each attempt names the build. The cube's battery reports go to the session's `battery`
 *   (consecutive equal levels coalesced), its production date to the session's `cube`.
 * - For the recording (T2.4, `RecordingService`): `milestones$` says when an attempt's scramble is
 *   done, when it ended and when it went without a record; `attachClip` adds a clip to the
 *   attempt's record (saved again, nothing else changed), `putCamera` the camera to the session's
 *   `cameras`, under a label of its own in the session (T2.14: `cameraLabel`, one per device, which
 *   names its clips and its `clock.cameras` entry), and `addNote` a line to its `notes`. For the
 *   sync check (T2.5, `SyncService`), `putCameraClock` keeps a camera's lag behind the cube in
 *   `clock.cameras`, which the camera's later clips carry as their `syncResidualMs`;
 *   `suspendForSyncCheck`, `holdAfterSyncCheck` and `resumeAfterSyncCheck` keep the check's turns
 *   out of the attempts: while it runs no attempt is tracked, nor after it until the cube has been
 *   still for {@link SYNC_SETTLE_MS} or its result is dismissed, and then for
 *   {@link SYNC_GRACE_MS} of stillness more (T2.8); an attempt that had not started its solve
 *   begins again afterwards, with its scramble and number, once the cube is solved.
 */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly cube = inject(CubeService);
  private readonly settings = inject(SettingsService);
  private readonly storage = inject(StorageService);
  private readonly wakeLock = inject(WakeLockService);
  private readonly globals = inject(BROWSER_GLOBALS);
  private readonly sessionStorage = inject(SESSION_STORAGE);
  private readonly cloudIndex = inject(SessionIndexService);
  /** Where the gyro file goes: the attempt's folder in the origin private file system (T3.7). */
  private readonly files = inject(ATTEMPT_FILES);
  /** The attempts whose gyro file is still to be written, for the upload queue (T3.7). */
  private readonly inFlight = inject(ClipsInFlight);
  private readonly diagnostics = inject(DiagnosticsService);
  /**
   * The store, whose writes also go to the session index in the cloud while an account is signed in
   * (T3.1, `SessionIndexService`): never awaited, and a refusal is noted in the session; and then to
   * `SessionChanges`, which the upload queue follows (T3.3). The attempts it saves are the dataset's
   * records, without `local`, and those it reads say which clips' MP4s are not on this device, from
   * their folders (T4.2a, `clipsOnDevice`).
   */
  private readonly store = clipsOnDevice(
    inject(SessionChanges).track(
      this.cloudIndex.track(this.sessionStorage.store, (sessionId, line) =>
        this.addNote(sessionId, line),
      ),
    ),
    this.files,
  );
  private readonly makeScramble = inject(SCRAMBLE_SOURCE);

  private readonly readySignal = signal(false);
  private readonly sessionSignal = signal<SessionRecord | null>(null);
  private readonly attemptsSignal = signal<readonly AttemptRecord[]>([]);
  private readonly attemptSignal = signal<AttemptView | null>(null);
  /** A scramble made in advance, for the next attempt. */
  private readonly reserveSignal = signal<string | null>(null);
  /** A given scramble that the next attempt takes before the reserve: the demo's, or a restart's. */
  private readonly queuedSignal = signal<string | null>(null);
  private readonly lastResultSignal = signal<AttemptRecord | null>(null);
  /** The next attempt begins as soon as it can; false after an attempt when auto-advance is off. */
  private readonly awaitingSignal = signal(true);
  /** The host time of the latest animation frame, while the timer runs. */
  private readonly frameSignal = signal(0);
  private readonly pausedAtSignal = signal<number | null>(null);
  private readonly pendingWritesSignal = signal(0);
  private readonly saveErrorSignal = signal<string | null>(null);
  private readonly scrambleErrorSignal = signal<string | null>(null);
  private readonly noticeSignal = signal<string | null>(null);
  /** A sync check is under way (T2.5): attempts are not tracked meanwhile. */
  private readonly suspendedSignal = signal(false);
  /** The sync check is over; the suspension holds until the cube is still (T2.8). */
  private readonly settlingSignal = signal(false);
  /** The suspension is over; no attempt begins until the cube is still (T2.8). */
  private readonly graceSignal = signal(false);
  /**
   * The device ids of the current session's cameras (T2.14), which tell two cameras of one name
   * apart: never recorded, so known only for the cameras put since the page loaded.
   */
  private readonly cameraIdsSignal = signal<CameraIds | null>(null);

  /** `opfs`: sessions are kept in the browser; `memory`: they last until the page closes. */
  readonly storageKind = this.sessionStorage.kind;
  /** The stored session (if any) has been read: attempts can begin. */
  readonly ready = this.readySignal.asReadonly();
  /** The session being recorded; null until the first attempt of a new one. */
  readonly session = this.sessionSignal.asReadonly();
  /** The session's saved attempts, by index. */
  readonly attempts = this.attemptsSignal.asReadonly();
  /** The attempt under way, or the one that just ended; null when there is none. */
  readonly attempt = this.attemptSignal.asReadonly();
  /** The last attempt that ended while the page was open: the timer shows its time. */
  readonly lastResult = this.lastResultSignal.asReadonly();
  /** Why the last save failed; null while saving works. */
  readonly saveError = this.saveErrorSignal.asReadonly();
  /** Why no scramble could be made; null otherwise. */
  readonly scrambleError = this.scrambleErrorSignal.asReadonly();
  /** Something the timer page should say once, such as a session that could not be resumed. */
  readonly notice = this.noticeSignal.asReadonly();
  /** Records are being written to the store. */
  readonly saving = computed(() => this.pendingWritesSignal() > 0);
  /**
   * A sync check is under way (T2.5, `suspendForSyncCheck`): the cube's moves go to no attempt, and
   * the next attempt begins once it ends.
   */
  readonly suspended = this.suspendedSignal.asReadonly();
  /**
   * A sync check is over, but no attempt begins yet: the cube has not been still long enough since
   * (`holdAfterSyncCheck`, and the grace after `resumeAfterSyncCheck`, T2.8).
   */
  readonly syncCheckOver = computed(() => this.settlingSignal() || this.graceSignal());

  /** The index of the attempt under way, or of the next one. */
  readonly index = computed(() => {
    const view = this.attemptSignal();
    return view !== null && isActive(view.state)
      ? view.index
      : (this.attemptsSignal().at(-1)?.index ?? 0) + 1;
  });

  /**
   * The scramble on screen: the attempt's while one is under way, else the one the next attempt
   * will take (null while it is being made).
   */
  readonly scramble = computed(() => {
    const view = this.attemptSignal();
    return view !== null && isActive(view.state)
      ? view.scramble
      : (this.queuedSignal() ?? this.reserveSignal());
  });

  /** See {@link TimerPhase}. */
  readonly phase = computed<TimerPhase>(() => {
    if (!this.readySignal()) {
      return 'loading';
    }
    if (this.suspendedSignal() || this.graceSignal()) {
      return 'sync-check';
    }
    const view = this.attemptSignal();
    const status = this.cube.status();
    if (view !== null && isActive(view.state)) {
      return status === 'connected' ? view.state : 'paused';
    }
    if (status !== 'connected') {
      return status === 'connecting' ? 'connecting' : 'no-cube';
    }
    if (!this.awaitingSignal()) {
      return 'next';
    }
    if (!this.cube.solved()) {
      return 'solve-first';
    }
    return this.queuedSignal() === null && this.reserveSignal() === null
      ? 'scramble-wait'
      : 'cube-info';
  });

  /** What the big timer shows (see `timerDisplay`). */
  readonly display = computed(() =>
    timerDisplay({
      attempt: this.attemptSignal(),
      lastResult: this.lastResultSignal(),
      nowMs: this.frameSignal(),
      pausedAtMs: this.pausedAtSignal(),
      inspection: this.settings.inspection(),
    }),
  );

  /** A DNF can be marked: an attempt is under way and has begun (a fresh scramble cannot be DNF). */
  readonly canDnf = computed(() => {
    const view = this.attemptSignal();
    return (
      view !== null &&
      isActive(view.state) &&
      (view.state !== 'scrambling' || view.events.scrambleStart !== null)
    );
  });
  /** Skip (or Next): not once the scramble is done and the solve is about to start or running. */
  readonly canSkip = computed(() => this.ready() && !this.solveStarted());
  /** Delete last and New session: when the session has attempts, and not during a solve. */
  readonly canDeleteLast = computed(
    () => this.ready() && this.attemptsSignal().length > 0 && !this.solveStarted(),
  );
  readonly canNewSession = this.canDeleteLast;

  private current: Current | null = null;
  /** The sessions deleted while the page is open: their attempts are gone. */
  private readonly deletedSessions = new Set<string>();
  private readonly milestones = new Subject<AttemptMilestone>();
  /** See {@link AttemptMilestone}; emitted as they happen, in the cube event's own turn. */
  readonly milestones$: Observable<AttemptMilestone> = this.milestones.asObservable();
  private clockFit = new CubeClockFit();
  private undoGuide: UndoGuide = NO_UNDO;
  /** The cube's latest orientation, and the one the pickup is measured from. */
  private lastGyro: Quaternion | null = null;
  private pickupFrom: Quaternion | null = null;
  /** The cube's gyroscope reports of the last 10 minutes, for the attempts' gyro files (T3.7). */
  private readonly gyro = new GyroBuffer();
  /** The gyro files waiting for their attempt's window to end, by attempt. */
  private readonly gyroTimers = new Map<string, number>();
  /**
   * The `attempt.done` events waiting for their attempt's clips and gyro file (T3.9), by attempt:
   * each checks whether it may go, and goes once at the latest {@link DONE_EVENT_WAIT_MS} after the
   * end.
   */
  private readonly doneWaiting = new Map<string, { check: () => void; timer: number }>();
  /** The connection's latest battery report, which a session created now begins with (T3.7). */
  private lastBattery: BatteryReading | null = null;
  /** Between a connection's first event and its `disconnected`. */
  private connectionOpen = false;
  /** Set when the connection's cube has not said what it is within {@link HARDWARE_WAIT_MS}. */
  private hardwareWaitOver = false;
  private hardwareTimer: ReturnType<typeof setTimeout> | undefined;
  /** The host time of the cube's latest move, for the sync check's stillness (T2.8). */
  private lastMoveMs = Number.NEGATIVE_INFINITY;
  /** When the sync check's suspension ended, for its grace (T2.8). */
  private resumedMs = Number.NEGATIVE_INFINITY;
  private settleTimer: number | null = null;
  private graceTimer: number | null = null;
  private generating = false;
  private restoring: Promise<void> | null = null;
  /** The end of the last write queued; never rejects. */
  private writes: Promise<void> = Promise.resolve();
  private persistAsked = false;
  /** This service asked for the wake lock (the Settings switch may hold it too). */
  private wakeLockHeld = false;
  private frameHandle: number | null = null;

  constructor() {
    const subscription = this.cube.events$.subscribe((event) => {
      this.onCubeEvent(event);
    });
    inject(DestroyRef).onDestroy(() => {
      subscription.unsubscribe();
      this.stopTicker();
      clearTimeout(this.hardwareTimer);
      this.clearTimer(this.settleTimer);
      this.clearTimer(this.graceTimer);
      for (const timer of this.gyroTimers.values()) {
        this.clearTimer(timer);
      }
      this.gyroTimers.clear();
    });
    effect(() => {
      const active = this.cube.status() === 'connected' && this.sessionSignal() !== null;
      untracked(() => {
        this.holdWakeLock(active);
      });
    });
    // The diagnostics' events say which session and attempt they belong to (T3.9).
    effect(() => {
      const session = this.sessionSignal()?.id ?? null;
      const view = this.attemptSignal();
      const attempt = view !== null && isActive(view.state) ? view.index : null;
      untracked(() => {
        this.diagnostics.setSession(session);
        this.diagnostics.setAttempt(attempt);
      });
    });
    // An attempt's clips and gyro file came, or went: its `attempt.done` event may go now.
    effect(() => {
      this.inFlight.version();
      untracked(() => {
        for (const { check } of [...this.doneWaiting.values()]) {
          check();
        }
      });
    });
    inject(DestroyRef).onDestroy(() => {
      for (const { timer } of this.doneWaiting.values()) {
        this.clearTimer(timer);
      }
      this.doneWaiting.clear();
    });
    void this.whenReady();
  }

  /** Resolves once the stored session, if any, has been read (it starts on creation). */
  whenReady(): Promise<void> {
    this.restoring ??= this.restore();
    return this.restoring;
  }

  /** Resolves when every record queued so far has been written (or has failed to be). */
  whenSaved(): Promise<void> {
    return this.writes;
  }

  /** Makes the next scramble in advance, so that the page shows one before a cube connects. */
  prepare(): void {
    this.fillReserve();
    this.ensureAttempt();
  }

  /** The Skip button and `N`: Next after an attempt that ended without auto-advance, else Skip. */
  advance(): void {
    if (this.phase() === 'next') {
      this.next();
    } else {
      this.skip();
    }
  }

  /**
   * A new scramble instead of the one on screen: the attempt, if it has not started its solve, is
   * dropped (nothing is recorded) and a new one begins with another scramble, at once when the
   * cube is solved.
   */
  skip(): void {
    if (!this.canSkip()) {
      return;
    }
    const current = this.current;
    if (current !== null && isActive(current.machine.state)) {
      this.dropCurrent();
    } else if (this.queuedSignal() !== null) {
      this.queuedSignal.set(null);
    } else {
      this.reserveSignal.set(null);
    }
    this.awaitingSignal.set(true);
    this.refresh();
    this.fillReserve();
    this.ensureAttempt();
  }

  /** After an attempt that ended without auto-advance: begins the next one. */
  next(): void {
    if (!this.ready() || this.awaitingSignal()) {
      return;
    }
    this.current = null;
    this.awaitingSignal.set(true);
    this.refresh();
    this.fillReserve();
    this.ensureAttempt();
  }

  /**
   * Ends the attempt under way as a DNF, once it has begun (see {@link canDnf}); its record is
   * saved, and the next attempt begins when the cube is solved again.
   */
  dnf(): void {
    const current = this.activeCurrent();
    if (current === null || !this.canDnf()) {
      return;
    }
    const before = current.machine.state;
    current.machine.markDnf(this.now());
    this.afterChange(current, before);
  }

  /**
   * Removes the session's last saved attempt, from the store too. Its number is free again: an
   * attempt that has not started its solve takes it (it begins again, with the same scramble, when
   * the cube is solved), and so does the next attempt otherwise. Not during a solve.
   */
  deleteLast(): void {
    const session = this.sessionSignal();
    const attempts = this.attemptsSignal();
    const last = attempts.at(-1);
    if (!this.canDeleteLast() || session === null || last === undefined) {
      return;
    }
    const remaining = attempts.slice(0, -1);
    const saved: SessionRecord = { ...session, summary: summarize(session, remaining) };
    this.attemptsSignal.set(remaining);
    this.sessionSignal.set(saved);
    if (this.lastResultSignal()?.index === last.index) {
      this.lastResultSignal.set(null);
    }
    this.forgetDone(last);
    this.diagnostics.record(
      'attempt.deleted',
      { status: last.result.status, timeMs: last.result.timeMs, clips: last.video.length },
      { session: session.id, attempt: last.index },
    );
    const current = this.current;
    if (current?.machine.state === 'scrambling') {
      this.queuedSignal.set(current.scramble);
      this.dropCurrent();
      this.awaitingSignal.set(true);
    } else if (current?.index === last.index) {
      this.current = null;
    }
    this.refresh();
    void this.save(async (store) => {
      await store.deleteAttempt(session.id, last.index);
      await store.saveSession(saved);
    });
    this.ensureAttempt();
  }

  /**
   * Closes the current session: the next attempt goes to a new one, created now if a cube is
   * connected. An attempt that has not started its solve begins again in the new session, with
   * its scramble. Not during a solve, and not while the session has no attempt.
   */
  newSession(): void {
    if (!this.canNewSession()) {
      return;
    }
    const current = this.current;
    if (current?.machine.state === 'scrambling') {
      this.queuedSignal.set(current.scramble);
    }
    this.dropCurrent();
    this.forgetSession();
    const hardware = this.cube.hardware();
    if (this.cube.status() === 'connected' && hardware !== null) {
      this.startSession(hardware);
    }
    this.awaitingSignal.set(true);
    this.refresh();
    this.ensureAttempt();
  }

  /**
   * The stored sessions, newest first, with their attempt counts and means, and the files that the
   * store could not read: a session whose `session.json` is unreadable is listed apart, and an
   * unreadable `attempt.json` is left out of its session's count and mean.
   */
  async listSessions(): Promise<SessionList> {
    await this.whenReady();
    await this.whenSaved();
    const sessions = await this.store.listSessions();
    const attempts = await Promise.all(sessions.map((s) => this.store.loadAttempts(s.id)));
    const problems = (await this.store.listProblems?.()) ?? [];
    const currentId = this.sessionSignal()?.id;
    return {
      sessions: sessions.map((session, k) => {
        const clips = attempts[k].flatMap((attempt) => attempt.video);
        return {
          session,
          attempts: attempts[k].length,
          mean: sessionMean(attempts[k]),
          clips: clips.length,
          clipBytes: clips
            .filter((clip) => clip.local !== false)
            .reduce((sum, clip) => sum + clip.bytes, 0),
          cloudClips: clips.filter((clip) => clip.local === false).length,
          current: session.id === currentId,
          unreadable: problems.filter((p) => p.kind === 'attempt' && p.sessionId === session.id),
        };
      }),
      unreadable: problems.filter((p) => p.kind === 'session'),
    };
  }

  /** A session with its attempts, as one export file holds them, once pending writes are done. */
  async exportSession(id: string): Promise<{ session: SessionRecord; attempts: AttemptRecord[] }> {
    await this.whenSaved();
    return this.store.exportSession(id);
  }

  /**
   * Deletes a stored session with its attempts. If it is the current one, the timer forgets it
   * (an attempt under way is dropped) and the next attempt starts a new session.
   */
  async deleteSession(id: string): Promise<void> {
    this.deletedSessions.add(id);
    this.diagnostics.record(
      'session.deleted',
      { current: this.sessionSignal()?.id === id, attempts: this.countOf(id) },
      { session: id },
    );
    if (this.sessionSignal()?.id === id) {
      const current = this.current;
      if (current !== null && isActive(current.machine.state)) {
        this.queuedSignal.set(current.scramble);
      }
      this.dropCurrent();
      this.forgetSession();
      this.awaitingSignal.set(true);
      this.refresh();
    }
    await this.save((store) => store.deleteSession(id));
  }

  /**
   * Adds `clip` to the attempt `ref` (T2.4), replacing a clip of the same camera and segment: while
   * the attempt is under way it is kept for its record (`kept`); once it has ended, its record is
   * saved again with the clip in `video` and nothing else changed (`saved`), also when the session
   * is no longer the current one. The clip gets its camera's lag behind the cube as its
   * `syncResidualMs` when the session has a sync check of that camera (T2.5); a clip attached
   * before the check keeps null. Resolves to `gone`, changing nothing, when the attempt went
   * without a record or was deleted. Rejects when the record could not be saved (the timer says so
   * too, as for any save).
   */
  async attachClip(ref: AttemptRef, clip: VideoClip): Promise<ClipAttachment> {
    const current = this.current;
    const session = this.sessionSignal();
    if (
      current !== null &&
      isActive(current.machine.state) &&
      current.session === ref.session &&
      current.index === ref.index &&
      current.machine.events.scrambleShown === ref.scrambleShown
    ) {
      const own = session?.id === ref.session ? session : null;
      current.clips = withClip(current.clips, withCameraLag(clip, own));
      return 'kept';
    }
    if (session?.id === ref.session) {
      const record = this.attemptsSignal().find((attempt) => isAttempt(attempt, ref));
      if (record === undefined) {
        return 'gone';
      }
      const updated: AttemptRecord = {
        ...record,
        video: withClip(record.video, withCameraLag(clip, session)),
      };
      this.attemptsSignal.update((attempts) => attempts.map((a) => (a === record ? updated : a)));
      if (this.lastResultSignal() === record) {
        this.lastResultSignal.set(updated);
      }
      await this.save((store) => store.saveAttempt(updated));
      return 'saved';
    }
    // The session changed since (New session right after the solve): its record in the store.
    let outcome: ClipAttachment = 'gone';
    await this.save(async (store) => {
      const stored = await store.exportSession(ref.session);
      const record = stored.attempts.find((a) => isAttempt(a, ref));
      if (record !== undefined) {
        const attached = withCameraLag(clip, stored.session);
        await store.saveAttempt({ ...record, video: withClip(record.video, attached) });
        outcome = 'saved';
      }
    });
    return outcome;
  }

  /**
   * Puts `gyro`, the summary of the gyro file written into the attempt `ref`'s folder (T3.7), in
   * the attempt's record and saves it again, nothing else changed, also when its session is no
   * longer the current one. Resolves to `saved`, or to `gone`, changing nothing, when the attempt
   * went without a record or was deleted. Rejects when the record could not be saved.
   */
  async attachGyro(ref: AttemptRef, gyro: GyroSummary): Promise<Exclude<ClipAttachment, 'kept'>> {
    const session = this.sessionSignal();
    if (session?.id === ref.session) {
      const record = this.attemptsSignal().find((attempt) => isAttempt(attempt, ref));
      if (record === undefined) {
        return 'gone';
      }
      const updated: AttemptRecord = { ...record, gyro: { ...gyro } };
      this.attemptsSignal.update((attempts) => attempts.map((a) => (a === record ? updated : a)));
      if (this.lastResultSignal() === record) {
        this.lastResultSignal.set(updated);
      }
      await this.save((store) => store.saveAttempt(updated));
      return 'saved';
    }
    let outcome: Exclude<ClipAttachment, 'kept'> = 'gone';
    await this.save(async (store) => {
      let attempts: AttemptRecord[];
      try {
        attempts = await store.loadAttempts(ref.session);
      } catch {
        return;
      }
      const record = attempts.find((a) => isAttempt(a, ref));
      if (record !== undefined) {
        await store.saveAttempt({ ...record, gyro: { ...gyro } });
        outcome = 'saved';
      }
    });
    return outcome;
  }

  /**
   * Lets the upload queue delete the clips `files` (their MP4s' names) of the attempt `ref` from this
   * device (T3.3: once their upload is confirmed, by policy; it does so once this resolves to true),
   * also when its session is not the current one. The timer's copy of the current session's attempt
   * then says that they are not here (`video[].local` false, in memory: its pages say "in the
   * cloud"); nothing is saved (T4.2a): the record stays as it was uploaded, and an attempt read again
   * from the store says it from its folder (`clipsOnDevice`). Resolves to false, changing nothing,
   * when the attempt is not there (deleted, or begun again with its index) or its session cannot be
   * read.
   */
  async releaseClips(ref: AttemptRef, files: readonly string[]): Promise<boolean> {
    // The current session's attempts are the timer's once they are read from the store.
    await this.whenReady();
    const session = this.sessionSignal();
    if (session?.id === ref.session) {
      const record = this.attemptsSignal().find((attempt) => isAttempt(attempt, ref));
      if (record === undefined) {
        return false;
      }
      const updated: AttemptRecord = {
        ...record,
        video: record.video.map((clip) =>
          files.includes(clip.file) ? { ...clip, local: false } : clip,
        ),
      };
      this.attemptsSignal.update((attempts) => attempts.map((a) => (a === record ? updated : a)));
      if (this.lastResultSignal() === record) {
        this.lastResultSignal.set(updated);
      }
      return true;
    }
    // Another session's: as the store has it once the writes queued so far are done (Delete last).
    await this.whenSaved();
    try {
      return (await this.store.loadAttempts(ref.session)).some((attempt) =>
        isAttempt(attempt, ref),
      );
    } catch {
      return false;
    }
  }

  /**
   * The record of the attempt `ref` as the current session keeps it (T5.3: a phone's solve clip
   * places its motion by the attempt's moves); null for an attempt under way, gone, or of another
   * session.
   */
  attemptRecord(ref: AttemptRef): AttemptRecord | null {
    if (this.sessionSignal()?.id !== ref.session) {
      return null;
    }
    return this.attemptsSignal().find((attempt) => isAttempt(attempt, ref)) ?? null;
  }

  /**
   * The moves of the attempt `ref` so far and the cube clock's fit over them, whether it is under way
   * (its scramble clip is saved during the solve) or saved in the current session (T6.2: the clicks
   * that say where a clip's sound is); null when it is gone, or of another session.
   */
  attemptMoves(ref: AttemptRef): Pick<AttemptRecord, 'moves' | 'clock'> | null {
    const current = this.current;
    if (
      current?.session === ref.session &&
      current.index === ref.index &&
      current.machine.events.scrambleShown === ref.scrambleShown
    ) {
      return { moves: current.machine.moves, clock: current.machine.clock };
    }
    return this.attemptRecord(ref);
  }

  /**
   * Whether the attempt `ref` is still there: under way, or saved in the current session. An
   * attempt of another session counts as there (its record is in the store) unless that session was
   * deleted.
   */
  hasAttempt(ref: AttemptRef): boolean {
    if (this.deletedSessions.has(ref.session)) {
      return false;
    }
    const current = this.current;
    if (
      current !== null &&
      isActive(current.machine.state) &&
      current.session === ref.session &&
      current.index === ref.index &&
      current.machine.events.scrambleShown === ref.scrambleShown
    ) {
      return true;
    }
    if (this.sessionSignal()?.id !== ref.session) {
      return true;
    }
    return this.attemptsSignal().some((attempt) => isAttempt(attempt, ref));
  }

  /**
   * The label that the current session gives `camera` (T2.14, @cubetrace/core's `labelFor`): one
   * per device within the session, which names its entry in `cameras`, its clips and its sync check
   * in `clock.cameras`. That of its entry when the session has one of the same device (the same
   * browser name, and the same device id when both are known on this page), else the camera's own
   * label (`laptop`, `phone-front`) when no entry has it, else the first of `<label>-2`,
   * `<label>-3`, … that none has; its own label without a session. It follows the session in a
   * computed or an effect.
   */
  cameraLabel(camera: CameraIdentity): string {
    const session = this.sessionSignal();
    return session === null ? camera.label : labelFor(this.cameraIdentities(session), camera);
  }

  /**
   * The labels the current session gives `cameras` taken in their order (T5.5: the host's cameras,
   * whose entries the recording puts in that order): each as `cameraLabel` gives it, the cameras
   * before it counted as entries, so that two cameras of the laptop are `laptop` and `laptop-2` from
   * the start, before their entries are in the session (and without a session). Null for a camera
   * that is not open (null).
   */
  cameraLabels(cameras: readonly (CameraIdentity | null)[]): (string | null)[] {
    const session = this.sessionSignal();
    const known: CameraIdentity[] = session === null ? [] : this.cameraIdentities(session);
    return cameras.map((camera) => {
      if (camera === null) {
        return null;
      }
      const label = labelFor(known, camera);
      if (!known.some((entry) => entry.label === label)) {
        known.push({ ...camera, label });
      }
      return label;
    });
  }

  /**
   * Puts `camera` in the current session's `cameras` (T2.4) under the label the session gives it
   * (`cameraLabel`, with `deviceId`, the camera's device id when the browser gives one, T2.14; a
   * remote camera's, its phone's installation id, and its name with its phone's model, T5.6,
   * `identityName`),
   * replacing the entry of that label, the same device's, its `microphone` included (T2.12: what
   * the browser applied to the microphone of its clips), and `audio` in its `audio`, and saves
   * session.json; nothing when both are already so. Returns the entry as the session has it, its
   * label the one its clips take; null, changing nothing, without a session.
   */
  putCamera(camera: CameraInfo, audio: boolean, deviceId: string | null = null): CameraInfo | null {
    const session = this.sessionSignal();
    if (session === null) {
      return null;
    }
    const label = this.labelIn(session, camera, deviceId);
    const entry: CameraInfo = { ...camera, label };
    if (deviceId !== null) {
      this.rememberCameraId(session.id, label, deviceId);
    }
    const at = session.cameras.findIndex((known) => known.label === label);
    if (
      at >= 0 &&
      session.audio === audio &&
      JSON.stringify(session.cameras[at]) === JSON.stringify(entry)
    ) {
      return entry;
    }
    const cameras =
      at < 0
        ? [...session.cameras, entry]
        : session.cameras.map((known, k) => (k === at ? entry : known));
    const saved: SessionRecord = { ...session, cameras, audio };
    this.sessionSignal.set(saved);
    void this.save((store) => store.saveSession(saved));
    return entry;
  }

  /**
   * Puts `clock`, a camera's clock sync (T2.5: its sync check), in the current session's
   * `clock.cameras` under `label`, replacing the entry of that label, and saves session.json; from
   * then on the camera's clips get its `offsetMs` as their `syncResidualMs` (`attachClip`). False,
   * changing nothing, without a session.
   */
  putCameraClock(label: string, clock: CameraClock): boolean {
    const session = this.sessionSignal();
    if (session === null) {
      return false;
    }
    const saved: SessionRecord = {
      ...session,
      clock: { ...session.clock, cameras: { ...session.clock.cameras, [label]: clock } },
    };
    this.sessionSignal.set(saved);
    void this.save((store) => store.saveSession(saved));
    return true;
  }

  /**
   * Suspends attempt tracking for a sync check (T2.5), whose turns must not become an attempt's: an
   * attempt under way that has not started its solve is dropped without a record, as "Mark as
   * solved" drops it, and no attempt begins until `resumeAfterSyncCheck`, so the cube's moves go to
   * none meanwhile (they still feed the session's coarse cube clock fit). Refused (false) while an
   * attempt is armed or solving, and before the stored session has been read; true when tracking is
   * suspended (already, or now).
   */
  suspendForSyncCheck(): boolean {
    if (!this.readySignal() || this.solveStarted()) {
      return false;
    }
    // A check again, while the last one's suspension or grace lasts: it goes on for this one.
    this.settlingSignal.set(false);
    this.graceSignal.set(false);
    this.settleTimer = this.clearTimer(this.settleTimer);
    this.graceTimer = this.clearTimer(this.graceTimer);
    if (this.suspendedSignal()) {
      return true;
    }
    const current = this.activeCurrent();
    if (current !== null) {
      this.dropForRestart(current);
    }
    this.suspendedSignal.set(true);
    this.refresh();
    return true;
  }

  /**
   * The sync check ended (T2.8): the suspension holds until the cube has been still for
   * {@link SYNC_SETTLE_MS}, then ends by itself (`resumeAfterSyncCheck`), so that the turns a solver
   * still makes for the check, or turns back, go to no attempt; dismissing the check's result ends
   * it sooner. Nothing while no check suspends the timer.
   */
  holdAfterSyncCheck(): void {
    if (!this.suspendedSignal()) {
      return;
    }
    this.settlingSignal.set(true);
    this.armSettle();
  }

  /**
   * Ends the suspension of `suspendForSyncCheck`: once the cube has been still for
   * {@link SYNC_GRACE_MS} (T2.8), the attempt it dropped begins again, with its scramble and number,
   * as soon as the cube is solved (at once if it is; otherwise the timer says to solve it first), as
   * any next attempt does.
   */
  resumeAfterSyncCheck(): void {
    if (!this.suspendedSignal()) {
      return;
    }
    this.suspendedSignal.set(false);
    this.settlingSignal.set(false);
    this.settleTimer = this.clearTimer(this.settleTimer);
    this.resumedMs = this.now();
    this.graceSignal.set(true);
    this.armGrace();
  }

  /**
   * Adds `line` to the `notes` of session `sessionId` and saves its session.json (T2.4: a clip that
   * could not be saved), also when it is no longer the current session. Rejects when it could not be
   * saved.
   */
  async addNote(sessionId: string, line: string): Promise<void> {
    const session = this.sessionSignal();
    if (session?.id === sessionId) {
      const saved: SessionRecord = { ...session, notes: withNote(session.notes, line) };
      this.sessionSignal.set(saved);
      await this.save((store) => store.saveSession(saved));
      return;
    }
    await this.save(async (store) => {
      const stored = (await store.exportSession(sessionId)).session;
      await store.saveSession({ ...stored, notes: withNote(stored.notes, line) });
    });
  }

  /**
   * The cameras of `session` as `labelFor` tells them apart: with their device ids known here, and a
   * remote camera's name with its phone's model (`identityName`, T5.6). With `loose`, the camera to
   * label, a remote camera's entry is named by the name alone, as before T5.6, when it or `loose` has
   * no model (written before T5.6, or by a phone whose browser had not said its model yet).
   */
  private cameraIdentities(
    session: SessionRecord,
    loose: Pick<CameraInfo, 'remote'> | null = null,
  ): CameraIdentity[] {
    const known = this.cameraIdsSignal();
    const ids = known?.session === session.id ? known.ids : null;
    const model = loose?.remote?.model ?? null;
    return session.cameras.map((entry) => ({
      label: entry.label,
      deviceLabel:
        loose !== null && entry.remote !== undefined && (model === null || !entry.remote.model)
          ? identityName({ ...entry, remote: { ...entry.remote, model } })
          : identityName(entry),
      deviceId: ids?.get(entry.label) ?? null,
    }));
  }

  /**
   * The label that the session gives `camera`, of device id `deviceId` (`labelFor`, T2.14), as T5.6
   * tells phones apart: that of the entry of the same device id, known on this page, and the same
   * browser name, whatever the models say (a phone's model can come after its first hello); else
   * that of the entry of the same name and model (`identityName`: phones of two models, after a
   * reload of this page); else, for a remote camera, that of a remote camera's entry of the same name
   * where one of the two has no model (a phone recorded before T5.6, or before its browser said its
   * model), as before T5.6; else a new one.
   */
  private labelIn(session: SessionRecord, camera: CameraInfo, deviceId: string | null): string {
    const known = this.cameraIdsSignal();
    const ids = known?.session === session.id ? known.ids : null;
    const same =
      deviceId === null
        ? undefined
        : session.cameras.find(
            (entry) =>
              ids?.get(entry.label) === deviceId && entry.deviceLabel === camera.deviceLabel,
          );
    if (same !== undefined) {
      return same.label;
    }
    const own: CameraIdentity = { ...camera, deviceLabel: identityName(camera), deviceId };
    const exact = labelFor(this.cameraIdentities(session), own);
    return camera.remote === undefined || session.cameras.some((entry) => entry.label === exact)
      ? exact
      : labelFor(this.cameraIdentities(session, camera), own);
  }

  /** Keeps `deviceId` as the device id of the camera `label` of session `sessionId` (T2.14). */
  private rememberCameraId(sessionId: string, label: string, deviceId: string): void {
    const known = this.cameraIdsSignal();
    const ids = known?.session === sessionId ? known.ids : null;
    if (ids?.get(label) !== deviceId) {
      this.cameraIdsSignal.set({
        session: sessionId,
        ids: new Map([...(ids ?? []), [label, deviceId]]),
      });
    }
  }

  /**
   * Resumes the session of the current id, if any, with its readable attempts. A session whose
   * `session.json` is gone or unreadable is not resumed: its id is forgotten, the notice says why
   * (the store's error names the file), and the next attempt starts a new session.
   */
  private async restore(): Promise<void> {
    const id = this.readCurrentId();
    if (id !== null) {
      try {
        const { session, attempts } = await this.store.exportSession(id);
        this.sessionSignal.set(session);
        this.attemptsSignal.set(attempts);
      } catch (error: unknown) {
        this.writeCurrentId(null);
        this.noticeSignal.set(
          `The last session could not be resumed (${errorMessage(error)}); the next attempt starts a new one.`,
        );
      }
    }
    this.readySignal.set(true);
    this.ensureAttempt();
  }

  private onCubeEvent(event: CubeEvent): void {
    if (event.type === 'disconnected') {
      this.connectionOpen = false;
      this.onDisconnected();
      return;
    }
    if (!this.connectionOpen) {
      this.connectionOpen = true;
      this.onConnected();
    }
    switch (event.type) {
      case 'move':
        this.onMove(event);
        break;
      case 'facelets':
        if (event.reset === true) {
          this.onReset();
        } else {
          this.onFacelets(event.facelets, event.hostMs);
        }
        break;
      case 'gyro':
        this.onGyro(event);
        break;
      case 'hardware':
        // A new session records the cube: an attempt may have been waiting for it.
        this.ensureAttempt();
        break;
      case 'battery':
        this.onBattery(event);
        break;
    }
  }

  /** The first event of a connection (CubeService's state already describes it). */
  private onConnected(): void {
    this.clockFit = new CubeClockFit();
    this.lastGyro = null;
    this.pickupFrom = null;
    this.lastBattery = null;
    this.pausedAtSignal.set(null);
    this.hardwareWaitOver = false;
    clearTimeout(this.hardwareTimer);
    this.hardwareTimer = setTimeout(() => {
      this.hardwareWaitOver = true;
      this.ensureAttempt();
    }, HARDWARE_WAIT_MS);
    const demo = this.cube.demo();
    const current = this.activeCurrent();
    if (demo !== null) {
      // The demo cube starts solved and replays its solve from the start.
      this.dropCurrent();
      this.queuedSignal.set(demo.scramble);
      this.awaitingSignal.set(true);
      this.refresh();
    } else if (current !== null) {
      const facelets = this.cube.facelets();
      if (facelets !== null) {
        this.adopt(current, facelets, this.now());
      }
    }
    this.ensureAttempt();
    this.updateTicker();
  }

  private onDisconnected(): void {
    clearTimeout(this.hardwareTimer);
    if (this.current?.machine.state === 'solving') {
      this.pausedAtSignal.set(this.now());
    }
    this.updateTicker();
  }

  private onMove(event: CubeMoveEvent): void {
    this.clockFit.addSample(event.cubeMs, event.hostMs, event.packetLast);
    this.lastMoveMs = this.now();
    // After a sync check, the cube is not still yet: its suspension or its grace waits longer.
    if (this.settlingSignal()) {
      this.armSettle();
    }
    if (this.graceSignal()) {
      this.armGrace();
    }
    const current = this.activeCurrent();
    if (current === null) {
      // The cube may have become solved: the next attempt can begin.
      this.ensureAttempt();
      return;
    }
    const before = current.machine.state;
    current.machine.onMove({
      m: event.m,
      cubeMs: event.cubeMs,
      hostMs: event.hostMs,
      packetLast: event.packetLast,
      serial: event.serial ?? null,
    });
    this.afterChange(current, before);
  }

  /**
   * A battery report of the cube (T3.7): kept for the session begun on this connection, and added to
   * the current session's `battery` unless its level is the last one's, with session.json saved.
   */
  private onBattery(event: CubeBatteryEvent): void {
    const reading: BatteryReading = { hostMs: event.hostMs, level: event.level };
    this.lastBattery = reading;
    const session = this.sessionSignal();
    if (session === null || session.battery.at(-1)?.level === reading.level) {
      return;
    }
    const saved: SessionRecord = { ...session, battery: withBattery(session.battery, reading) };
    this.sessionSignal.set(saved);
    void this.save((store) => store.saveSession(saved));
  }

  private onFacelets(facelets: Facelets, hostMs: number): void {
    const current = this.activeCurrent();
    if (current === null) {
      this.ensureAttempt();
    } else {
      this.adopt(current, facelets, hostMs);
    }
  }

  /**
   * The cube was told it is solved ("Mark as solved"): an attempt under way is dropped, without a
   * record, and begins again with its scramble from the solved state (CubeService, whose handler
   * runs first, already holds it). The scramble on screen and the attempt's number stay.
   */
  private onReset(): void {
    const current = this.activeCurrent();
    if (current !== null) {
      this.dropForRestart(current);
      this.refresh();
    }
    this.ensureAttempt();
  }

  /**
   * Drops the attempt under way without a record, so that it begins again with its scramble and
   * number: "Mark as solved", and a sync check (T2.5).
   */
  private dropForRestart(current: Current): void {
    this.queuedSignal.set(current.scramble);
    this.dropCurrent();
    this.awaitingSignal.set(true);
    this.pausedAtSignal.set(null);
  }

  /** Resyncs the attempt to the state the cube reports, if it differs from the machine's. */
  private adopt(current: Current, facelets: Facelets, hostMs: number): void {
    if (current.machine.onFacelets(facelets).consistent) {
      return;
    }
    const before = current.machine.state;
    current.machine.resync(facelets, hostMs);
    this.diagnostics.record(
      'cube.resync',
      { state: before, after: current.machine.state },
      { session: current.session, attempt: current.index },
    );
    this.afterChange(current, before);
  }

  /** A gyro report: into the buffer (nothing allocated), then the pickup detection as before. */
  private onGyro(event: CubeGyroEvent): void {
    const { q, hostMs } = event;
    this.gyro.push(hostMs, q, event.v);
    this.lastGyro = q;
    const current = this.activeCurrent();
    if (current?.machine.state !== 'armed' || current.machine.events.pickup !== null) {
      return;
    }
    if (this.pickupFrom === null) {
      this.pickupFrom = q;
    } else if (rotationDeg(this.pickupFrom, q) > PICKUP_THRESHOLD_DEG) {
      current.machine.onPickup(hostMs);
      this.refresh();
    }
  }

  /** After the machine took an input: the pickup reference, the next scramble, the end. */
  private afterChange(current: Current, before: AttemptState): void {
    const state = current.machine.state;
    if (state === 'armed' && before !== 'armed') {
      this.pickupFrom = this.lastGyro;
    }
    const { scrambleStart, scrambleDone } = current.machine.events;
    if (before === 'scrambling' && scrambleDone !== null) {
      // A resync may have gone past armed at once: the scramble is done all the same.
      this.milestones.next({
        type: 'armed',
        attempt: refOf(current),
        scrambleStart: scrambleStart ?? scrambleDone,
        scrambleDone,
      });
    }
    if (state === 'solving' && before !== 'solving') {
      // Ready by the end of the solve, so that auto-advance shows it at once.
      this.fillReserve();
    }
    if (state === 'solved' || state === 'dnf') {
      this.finish(current);
    } else {
      this.refresh();
    }
  }

  /**
   * Saves the record of an attempt that ended, with the session's summary and clock fit, and the
   * clips saved while it was under way.
   */
  private finish(current: Current): void {
    const session = this.sessionSignal();
    if (session === null) {
      return;
    }
    const record: AttemptRecord = { ...current.machine.toRecord(), video: current.clips };
    const attempts = [
      ...this.attemptsSignal().filter((a) => a.index !== record.index),
      record,
    ].sort((p, q) => p.index - q.index);
    const saved: SessionRecord = {
      ...session,
      summary: summarize(session, attempts),
      clock: { ...session.clock, cube: this.clockFit.params },
    };
    this.attemptsSignal.set(attempts);
    this.sessionSignal.set(saved);
    this.lastResultSignal.set(record);
    this.pausedAtSignal.set(null);
    this.awaitingSignal.set(this.settings.autoAdvance());
    this.refresh();
    void this.save(async (store) => {
      await store.saveAttempt(record);
      await store.saveSession(saved);
    });
    const endMs = record.events.solveEnd ?? current.machine.dnfMs ?? this.now();
    if (saved.cube.gyro) {
      this.planGyro(refOf(current), record, endMs);
    }
    this.milestones.next({ type: 'ended', attempt: refOf(current), record, endMs });
    // Its event waits for the clips and the gyro file planned above, to count them (T3.9).
    this.planDone(refOf(current), endMs);
    this.ensureAttempt();
  }

  /**
   * Records `attempt.done` for the attempt `ref` (T3.9, docs/DIAGNOSTICS.md) once nothing of it is
   * still to come (`ClipsInFlight`: its clips, its gyro file), or {@link DONE_EVENT_WAIT_MS} after
   * its end at the latest, with its record as it is then; nothing for an attempt deleted meanwhile.
   */
  private planDone(ref: AttemptRef, endMs: number): void {
    const key = doneKey(ref);
    const settled = (): boolean => !this.inFlight.has(ref.session, ref.index);
    const go = (): void => {
      const waiting = this.doneWaiting.get(key);
      if (waiting === undefined) {
        return;
      }
      this.doneWaiting.delete(key);
      this.clearTimer(waiting.timer);
      const record = this.attemptsSignal().find((attempt) => isAttempt(attempt, ref));
      if (record !== undefined) {
        this.recordDone(record, endMs, settled());
      }
    };
    const check = (): void => {
      if (settled()) {
        go();
      }
    };
    const timer = this.setTimer(go, DONE_EVENT_WAIT_MS);
    this.doneWaiting.set(key, { check, timer });
    check();
  }

  /** The `attempt.done` of `last` is not to go: it was deleted (`deleteLast`). */
  private forgetDone(last: AttemptRecord): void {
    const key = doneKey({
      session: last.session,
      index: last.index,
      scrambleShown: last.events.scrambleShown,
    });
    const waiting = this.doneWaiting.get(key);
    if (waiting !== undefined) {
      this.doneWaiting.delete(key);
      this.clearTimer(waiting.timer);
    }
  }

  /** `attempt.done`: the attempt's outcome, timing, fits, clips and files, as docs/DIAGNOSTICS.md names them. */
  private recordDone(record: AttemptRecord, endMs: number, settled: boolean): void {
    const { result, events, clock, gyro, video } = record;
    this.diagnostics.record(
      'attempt.done',
      {
        status: result.status,
        timeMs: result.timeMs,
        inspectionMs: result.inspectionMs,
        movesQtm: result.movesQtm,
        tps: result.tps,
        replayOk: result.replayOk,
        scrambleCorrected: result.scrambleCorrected,
        scrambleExtraMoves: result.scrambleExtraMoves,
        phases: record.phases.length,
        pickup: events.pickup !== null,
        clockResidualP95Ms: clock?.residualP95Ms ?? null,
        clockSamples: clock?.samples ?? null,
        clockA: clock?.a ?? null,
        gyroSamples: gyro?.samples ?? null,
        gyroRateHz: gyro?.rateHz ?? null,
        gyroTruncated: gyro?.truncatedStart ?? null,
        resyncs: record.resyncs.length,
        clips: video.length,
        clipsLate: video.filter((clip) => clip.truncatedStart).length,
        clipBytes: video.reduce((sum, clip) => sum + clip.bytes, 0),
        syncResidualMs: video.find((clip) => clip.syncResidualMs !== null)?.syncResidualMs ?? null,
        scrambleMs:
          events.scrambleDone === null || events.scrambleStart === null
            ? null
            : events.scrambleDone - events.scrambleStart,
        settledMs: Math.round(this.now() - endMs),
        settled,
      },
      { session: record.session, attempt: record.index },
    );
  }

  /** How many attempts the session `sessionId` has on this page, if it is the current one. */
  private countOf(sessionId: string): number | null {
    return this.sessionSignal()?.id === sessionId ? this.attemptsSignal().length : null;
  }

  /**
   * Writes the gyro file of the attempt `ref` once its window is over (T3.7): a second after its
   * end, as the clips' margin, plus {@link GYRO_SETTLE_MS} for the last reports to arrive. The
   * upload queue waits for it as for a clip (`ClipsInFlight`).
   */
  private planGyro(ref: AttemptRef, record: AttemptRecord, endMs: number): void {
    const key = `${ref.session}/${String(ref.index)}/${String(ref.scrambleShown)}`;
    const previous = this.gyroTimers.get(key);
    if (previous !== undefined) {
      this.clearTimer(previous);
      this.inFlight.end(ref.session, ref.index);
    }
    this.inFlight.begin(ref.session, ref.index);
    const delay = Math.max(0, endMs + GYRO_TAIL_MS + GYRO_SETTLE_MS - this.now());
    const timer = this.setTimer(() => {
      this.gyroTimers.delete(key);
      void this.writeGyro(ref, record, endMs).finally(() => {
        this.inFlight.end(ref.session, ref.index);
      });
    }, delay);
    this.gyroTimers.set(key, timer);
  }

  /**
   * The gyro file of the attempt `ref`: the buffer's samples from 2 s before its first scramble turn
   * (`GYRO_LEAD_MS`; the scramble shown, for an attempt without a turn) to a second after `endMs`
   * (`GYRO_TAIL_MS`), written to its folder as `gyro.json`, then its summary into the record. Nothing
   * for an attempt that is gone, or without a sample in its window; a failure is noted in the
   * session's notes.
   */
  private async writeGyro(ref: AttemptRef, record: AttemptRecord, endMs: number): Promise<void> {
    if (!this.hasAttempt(ref)) {
      return;
    }
    const { scrambleStart, scrambleShown } = record.events;
    const window = this.gyro.window(
      (scrambleStart ?? scrambleShown) - GYRO_LEAD_MS,
      endMs + GYRO_TAIL_MS,
    );
    if (window.hostMs.length === 0) {
      return;
    }
    try {
      const file = gyroFile({ session: ref.session, index: ref.index, app: APP_BUILD, window });
      // The session's folder exists once its creation is written.
      await this.whenSaved();
      if (!this.hasAttempt(ref)) {
        return;
      }
      await this.files.write(ref.session, ref.index, GYRO_FILE, `${JSON.stringify(file)}\n`);
      await this.attachGyro(ref, gyroSummary(file));
    } catch (error: unknown) {
      if (!this.hasAttempt(ref)) {
        return;
      }
      const line = `gyro failed: attempt ${String(ref.index)}: ${errorMessage(error)}`;
      console.warn(`cubetrace: ${line}`);
      this.diagnostics.record('error.app', { where: 'gyro', message: line }, ref);
      this.addNote(ref.session, line).catch(() => undefined);
    }
  }

  /**
   * The sync check's suspension ends once the cube has been still for {@link SYNC_SETTLE_MS} since
   * its last move (at once when it has been already).
   */
  private armSettle(): void {
    this.settleTimer = this.clearTimer(this.settleTimer);
    const wait = this.lastMoveMs + SYNC_SETTLE_MS - this.now();
    if (wait <= 0) {
      this.resumeAfterSyncCheck();
      return;
    }
    this.settleTimer = this.setTimer(() => {
      this.settleTimer = null;
      this.resumeAfterSyncCheck();
    }, wait);
  }

  /**
   * The grace after the sync check's suspension ends once the cube has been still for
   * {@link SYNC_GRACE_MS} since the later of its last move and the suspension's end; then the next
   * attempt may begin.
   */
  private armGrace(): void {
    this.graceTimer = this.clearTimer(this.graceTimer);
    const wait = Math.max(this.lastMoveMs, this.resumedMs) + SYNC_GRACE_MS - this.now();
    const end = (): void => {
      this.graceTimer = null;
      this.graceSignal.set(false);
      this.refresh();
      this.ensureAttempt();
    };
    if (wait <= 0) {
      end();
    } else {
      this.graceTimer = this.setTimer(end, wait);
    }
  }

  /** A timer on the host clock (BROWSER_GLOBALS', which the tests fake). */
  private setTimer(callback: () => void, ms: number): number {
    const set =
      this.globals.setTimeout ?? ((cb: () => void, delay: number) => setTimeout(cb, delay));
    return set(callback, ms);
  }

  /** Clears the timer `handle`, if any; null, for the field that held it. */
  private clearTimer(handle: number | null): null {
    if (handle !== null) {
      const clear = this.globals.clearTimeout;
      if (clear === undefined) {
        clearTimeout(handle);
      } else {
        clear(handle);
      }
    }
    return null;
  }

  /** Begins the next attempt if one is due and everything it needs is there. */
  private ensureAttempt(): void {
    if (
      !this.readySignal() ||
      !this.awaitingSignal() ||
      this.activeCurrent() !== null ||
      this.suspendedSignal() ||
      this.graceSignal()
    ) {
      return;
    }
    const facelets = this.cube.facelets();
    if (this.cube.status() !== 'connected' || facelets === null || !isSolved(facelets)) {
      return;
    }
    const queued = this.queuedSignal();
    const scramble = queued ?? this.reserveSignal();
    if (scramble === null) {
      this.fillReserve();
      return;
    }
    // Which cube this is decides the session: wait for it to say (see HARDWARE_WAIT_MS).
    const hardware = this.cube.hardware();
    if (hardware === null && !this.hardwareWaitOver) {
      return;
    }
    let session = this.sessionSignal();
    if (session === null || (hardware !== null && !sameCube(session.cube, hardware))) {
      session = this.startSession(hardware ?? UNKNOWN_CUBE);
    }
    const index = (this.attemptsSignal().at(-1)?.index ?? 0) + 1;
    let machine: AttemptMachine;
    try {
      machine = new AttemptMachine({
        session: session.id,
        index,
        scramble,
        scrambleShownMs: this.now(),
        app: APP_BUILD,
      });
    } catch (error: unknown) {
      this.scrambleErrorSignal.set(
        `the scramble "${scramble}" cannot be used: ${errorMessage(error)}`,
      );
      this.dropScramble(queued !== null);
      this.fillReserve();
      return;
    }
    this.dropScramble(queued !== null);
    this.current = { machine, session: session.id, index, scramble, clips: [] };
    this.awaitingSignal.set(false);
    this.pickupFrom = null;
    this.undoGuide = NO_UNDO;
    this.refresh();
  }

  private dropScramble(queued: boolean): void {
    if (queued) {
      this.queuedSignal.set(null);
    } else {
      this.reserveSignal.set(null);
    }
  }

  private startSession(cube: CubeDescription): SessionRecord {
    const navigator = this.globals.navigator;
    const { platform, mobile } = hostPlatform(navigator);
    const session = createSession({
      host: {
        label: this.settings.hostLabel(),
        userAgent: typeof navigator?.userAgent === 'string' ? navigator.userAgent : '',
        platform,
        isPhone: mobile,
      },
      cube,
      settings: {
        inspection15s: this.settings.inspection(),
        autoAdvance: this.settings.autoAdvance(),
      },
      audio: this.settings.recordAudio(),
      appVersion: APP_BUILD.version,
      commit: APP_BUILD.commit,
      nowMs: this.now(),
      battery: this.lastBattery === null ? [] : [this.lastBattery],
    });
    this.sessionSignal.set(session);
    this.attemptsSignal.set([]);
    this.lastResultSignal.set(null);
    this.writeCurrentId(session.id);
    void this.save((store) => store.createSession(session));
    this.diagnostics.record(
      'session.started',
      {
        host: session.host.label,
        platform: session.host.platform,
        isPhone: session.host.isPhone,
        model: session.cube.model,
        hardware: session.cube.hardware,
        firmware: session.cube.firmware,
        gyro: session.cube.gyro,
        productDate: session.cube.productDate,
        audio: session.audio,
        inspection15s: session.settings.inspection15s,
        autoAdvance: session.settings.autoAdvance,
        battery: this.lastBattery?.level ?? null,
        storage: this.storageKind,
      },
      { session: session.id },
    );
    if (!this.persistAsked) {
      this.persistAsked = true;
      void this.storage.persist();
    }
    return session;
  }

  private forgetSession(): void {
    this.sessionSignal.set(null);
    this.attemptsSignal.set([]);
    this.lastResultSignal.set(null);
    this.writeCurrentId(null);
  }

  /** Makes a scramble for the next attempt, unless one is there or on its way. */
  private fillReserve(): void {
    if (this.reserveSignal() !== null || this.generating) {
      return;
    }
    this.generating = true;
    this.makeScramble().then(
      (scramble) => {
        this.generating = false;
        this.scrambleErrorSignal.set(null);
        this.reserveSignal.set(scramble);
        this.ensureAttempt();
      },
      (error: unknown) => {
        this.generating = false;
        this.scrambleErrorSignal.set(errorMessage(error));
      },
    );
  }

  /** Queues a write after the previous ones; a failure is shown, and the next writes still run. */
  private save(write: (store: SessionStore) => Promise<void>): Promise<void> {
    this.pendingWritesSignal.update((count) => count + 1);
    const run = this.writes.then(() => write(this.store));
    this.writes = run.then(
      () => {
        this.pendingWritesSignal.update((count) => count - 1);
        this.saveErrorSignal.set(null);
      },
      (error: unknown) => {
        this.pendingWritesSignal.update((count) => count - 1);
        this.saveErrorSignal.set(errorMessage(error));
        this.diagnostics.record('error.app', {
          where: 'store',
          message: `a record could not be saved: ${errorMessage(error)}`,
        });
      },
    );
    return run;
  }

  /** Publishes the current attempt's state, and runs or stops the timer's frames. */
  private refresh(): void {
    const current = this.current;
    if (current === null) {
      this.undoGuide = NO_UNDO;
      this.attemptSignal.set(null);
    } else {
      const { machine } = current;
      const progress = machine.scrambleProgress;
      const undo =
        machine.state === 'scrambling' && progress.diverged ? progress.undo.map(formatMove) : [];
      this.undoGuide = nextUndoGuide(this.undoGuide, undo);
      this.attemptSignal.set({
        index: current.index,
        scramble: current.scramble,
        state: machine.state,
        progress,
        events: machine.events,
        undo: this.undoGuide,
      });
    }
    this.updateTicker();
  }

  private activeCurrent(): Current | null {
    const current = this.current;
    return current !== null && isActive(current.machine.state) ? current : null;
  }

  /** Forgets the current attempt; one under way goes without a record (`dropped`). */
  private dropCurrent(): void {
    const current = this.current;
    this.current = null;
    if (current !== null && isActive(current.machine.state)) {
      this.milestones.next({ type: 'dropped', attempt: refOf(current), clips: current.clips });
    }
  }

  /** Armed or solving: the scramble is done and the solve is about to start, or running. */
  private solveStarted(): boolean {
    const state = this.attemptSignal()?.state;
    return state === 'armed' || state === 'solving';
  }

  /** The timer runs (one update per animation frame) while solving, and while inspecting. */
  private ticking(): boolean {
    const view = this.attemptSignal();
    return (
      view !== null &&
      this.cube.status() === 'connected' &&
      this.pausedAtSignal() === null &&
      (view.state === 'solving' || (view.state === 'armed' && this.settings.inspection()))
    );
  }

  private updateTicker(): void {
    if (!this.ticking()) {
      this.stopTicker();
      return;
    }
    this.frameSignal.set(this.now());
    if (this.frameHandle === null) {
      this.requestFrame();
    }
  }

  private requestFrame(): void {
    const handle = this.globals.requestAnimationFrame?.(() => {
      this.frameHandle = null;
      if (this.ticking()) {
        this.frameSignal.set(this.now());
        this.requestFrame();
      }
    });
    this.frameHandle = handle ?? null;
  }

  private stopTicker(): void {
    if (this.frameHandle !== null) {
      this.globals.cancelAnimationFrame?.(this.frameHandle);
      this.frameHandle = null;
    }
  }

  private holdWakeLock(active: boolean): void {
    if (active && !this.wakeLockHeld && !this.wakeLock.wanted()) {
      this.wakeLockHeld = true;
      void this.wakeLock.request();
    } else if (!active && this.wakeLockHeld) {
      this.wakeLockHeld = false;
      void this.wakeLock.release();
    }
  }

  private now(): number {
    return hostNow(this.globals);
  }

  private readCurrentId(): string | null {
    try {
      return this.globals.localStorage?.getItem(CURRENT_SESSION_KEY) ?? null;
    } catch {
      return null; // Storage is blocked: the session is not resumed after a reload.
    }
  }

  private writeCurrentId(id: string | null): void {
    try {
      const storage = this.globals.localStorage;
      if (id === null) {
        storage?.removeItem(CURRENT_SESSION_KEY);
      } else {
        storage?.setItem(CURRENT_SESSION_KEY, id);
      }
    } catch {
      // Storage is blocked: the session is not resumed after a reload.
    }
  }
}
