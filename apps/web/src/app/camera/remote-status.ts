// A phone's status line (docs/PLAN.md T5.1): the words and colours of what a remote camera reports in
// its `state` messages, the twin of the host's own line under its preview (`CameraPreview`), from one
// pure function, so that the Timer page's line under a phone's picture, a tile's caption (in short)
// and the Cameras list's report never disagree. Since T5.2 it says, in red, a mode the phone's camera
// changed by itself (its `controls`' drift); since T5.3, in amber, its capture latency's drift from
// its sync check and its last solve clip's motion lag when far from the check's (issue #67).
import type { ControlDrift } from '@cubetrace/capture';
import type { CameraState } from '@cubetrace/rtc';

import { fpsText, sharpnessText } from './camera-format';
import { CONTROL_WORD, controlValueText, driftWords } from './controls-source';
import {
  MOTION_LAG_LIMIT_MS,
  latencyWords,
  motionLagWords,
  signedMs,
  type MotionLagOff,
} from './latency-words';
import type { RemoteCameraPhase } from './remote-camera-registry';

/** What the line reads of a phone's last `state` (docs/RTC.md §1). */
export type RemoteReport = Pick<
  CameraState,
  | 'recording'
  | 'framing'
  | 'fps'
  | 'sharpness'
  | 'battery'
  | 'thermal'
  | 'batteryCelsius'
  | 'pressure'
  | 'pressureSource'
  | 'pendingClips'
  | 'latencyMs'
>;

/**
 * How a part reads: `ok` (green: the sharpness good), `warn` (amber: soft, a battery under 20% and
 * not charging, the frame rate dropped, a hot phone, fair pressure, reconnecting), `bad` (red: a battery under 10%
 * and not charging, serious or critical pressure, not recording, no report, a mode the camera changed
 * by itself), `plain` (muted).
 */
export type StatusTone = 'ok' | 'warn' | 'bad' | 'plain';

/** The parts of the line, in their order; a drift's part is named after its control (T5.2). */
export type StatusKey =
  | 'report'
  | 'fps'
  | 'sharpness'
  | 'recording'
  | 'framing'
  | 'battery'
  | 'temperature'
  | 'thermal'
  | 'pressure'
  | 'latency'
  | 'motion-lag'
  | `drift-${ControlDrift['name']}`
  | 'clips'
  | 'connection'
  | 'stale';

/** One part of the line: "sharpness 41", the value coloured by its tone. */
export interface StatusPart {
  readonly key: StatusKey;
  /** The words before the value, muted ("sharpness", "battery"); empty when the value says it all. */
  readonly label: string;
  /** The value, in its tone's colour ("41", "83%, charging", "recording", "reconnecting…"). */
  readonly value: string;
  readonly tone: StatusTone;
  /** The part in a tile's caption, where it says that something is wrong; null otherwise. */
  readonly short: string | null;
  /** What the part means (its title). */
  readonly title: string;
}

/** What the line is made from: the phone's last report and its connection, as the host sees them. */
export interface RemoteStatusInput {
  /** The phone's last `state`; null before the first. */
  readonly report: RemoteReport | null;
  /** When it came, on the host clock; null before the first. */
  readonly reportMs: number | null;
  /** The host clock now. */
  readonly nowMs: number;
  /**
   * Where the camera is, and since when on the host clock (the Cameras list's state; a connected
   * camera's is the start of its connection).
   */
  readonly state: RemoteCameraPhase;
  readonly sinceMs: number;
  /** The clock sync has converged. */
  readonly converged: boolean;
  /** The host's sharpness threshold (Settings → Camera): good from it up. */
  readonly sharpnessThreshold: number;
  /**
   * What the phone's camera changed by itself and still differs, as its last `controls` says (T5.2,
   * its watchdog): a part each, in red; none when absent.
   */
  readonly drift?: readonly ControlDrift[];
  /**
   * While the phone's capture latency drifts from its sync check's (T5.3, the host's watch of its
   * reports' `latencyMs`): by how much, ms; null or absent otherwise.
   */
  readonly latencyDeltaMs?: number | null;
  /**
   * The phone's last solve clip's motion lag and its check's, when they are far apart (T5.3,
   * `motionLagOff`); null or absent otherwise.
   */
  readonly motionLag?: MotionLagOff | null;
}

/**
 * `line`: the Timer page's, under a phone's picture (and, in short, its tile's caption): the frame
 * rate, the sharpness, the recording, the battery, the health (the frame rate dropped, the pressure),
 * the connection when it is not plainly connected, and a report that stopped coming. `list`: the
 * Cameras list's report, with the framing and the clips still to send, and without the connection,
 * which the list says on lines of its own.
 */
export type StatusForm = 'line' | 'list';

/** A connected phone whose last report is this old is said to have stopped (it sends one every 2 s). */
export const STALE_REPORT_MS = 10_000;

/** A battery under this many percent and not charging is amber; under {@link BATTERY_EMPTY_PERCENT}, red. */
export const BATTERY_LOW_PERCENT = 20;
export const BATTERY_EMPTY_PERCENT = 10;

const PRESSURE_TONE: Readonly<Record<NonNullable<CameraState['pressure']>, StatusTone>> = {
  nominal: 'plain',
  fair: 'warn',
  serious: 'bad',
  critical: 'bad',
};

const PRESSURE_MEANING: Readonly<Record<NonNullable<CameraState['pressure']>, string>> = {
  nominal: 'no adverse effect',
  fair: 'slightly elevated: it is warming up',
  serious: 'consistently high: it may be hot, and may slow down',
  critical: 'it is hot and must cool down',
};

/**
 * The parts of a phone's status line, in order (see {@link StatusForm}); before its first report,
 * "no report yet" in their place.
 */
export function remoteStatusLine(
  input: RemoteStatusInput,
  form: StatusForm = 'line',
): StatusPart[] {
  const report = input.report;
  const parts: StatusPart[] =
    report === null
      ? [part('report', '', 'no report yet', 'plain', null, 'The phone has sent no report yet.')]
      : reportParts(report, input.sharpnessThreshold, form);
  const latency = input.latencyDeltaMs ?? null;
  if (latency !== null) {
    parts.splice(
      clipsIndex(parts),
      0,
      part(
        'latency',
        '',
        latencyWords(latency),
        'warn',
        `latency ${signedMs(latency)}`,
        `The phone's frames reach its capture ${signedMs(latency)} later than when its sync check ran, for 5 s and more: its clips' labels would be late by as much. A sync check of the phone measures its lag again.`,
      ),
    );
  }
  const lag = input.motionLag ?? null;
  if (lag !== null) {
    parts.splice(
      clipsIndex(parts),
      0,
      part(
        'motion-lag',
        '',
        motionLagWords(lag),
        'warn',
        `lag ${String(lag.lagMs)} ms`,
        `In the last solve the phone's picture lagged the cube by ${String(lag.lagMs)} ms by the motion around its turns, more than ${String(MOTION_LAG_LIMIT_MS)} ms from its sync check's ${String(lag.checkMs)} ms: the clip keeps both. A sync check of the phone measures its lag again.`,
      ),
    );
  }
  for (const drift of input.drift ?? []) {
    parts.splice(clipsIndex(parts), 0, driftPart(drift));
  }
  if (form === 'line') {
    const connection = connectionPart(input);
    if (connection !== null) {
      parts.push(connection);
    }
  }
  // From the last report, or from the connection's start when that came after it (a phone back from
  // a drop sends its first report at once: the one before the drop is no measure).
  const age = input.nowMs - Math.max(input.reportMs ?? input.sinceMs, input.sinceMs);
  if (input.state === 'connected' && age >= STALE_REPORT_MS) {
    const seconds = String(Math.floor(age / 1000));
    parts.push(
      part(
        'stale',
        '',
        `no report for ${seconds} s`,
        'bad',
        'no report',
        `The phone sends its state every 2 s: none came for ${seconds} s, although it is connected.`,
      ),
    );
  }
  return parts;
}

/** The line as text: "29.9 fps · sharpness 41 · recording · battery 83%, charging". */
export function statusText(parts: readonly StatusPart[]): string {
  return parts.map((p) => (p.label === '' ? p.value : `${p.label} ${p.value}`)).join(' · ');
}

/** The parts a tile's caption shows, in short: those that say something is wrong. */
export function shortParts(parts: readonly StatusPart[]): StatusPart[] {
  return parts.filter((p) => p.short !== null);
}

function reportParts(report: RemoteReport, threshold: number, form: StatusForm): StatusPart[] {
  const parts: StatusPart[] = [
    part(
      'fps',
      '',
      report.fps === null ? '– fps' : fpsText(report.fps),
      'plain',
      null,
      "The phone's frame rate over the last second, as it measures it.",
    ),
    sharpnessPart(report.sharpness, threshold),
    report.recording
      ? part('recording', '', 'recording', 'plain', null, "The phone's recording runs.")
      : part(
          'recording',
          '',
          'not recording',
          'bad',
          'not recording',
          "The phone's recording does not run: it has no clips to give.",
        ),
  ];
  if (form === 'list') {
    parts.push(
      part(
        'framing',
        '',
        report.framing === null
          ? 'full frame'
          : `framing ${String(report.framing.w)}×${String(report.framing.h)}`,
        'plain',
        null,
        "The phone's framing rectangle, in the pixels of its frames.",
      ),
    );
  }
  const battery = report.battery;
  if (battery !== null) {
    const percent = Math.round(battery.level * 100);
    const tone: StatusTone = battery.charging
      ? 'plain'
      : percent < BATTERY_EMPTY_PERCENT
        ? 'bad'
        : percent < BATTERY_LOW_PERCENT
          ? 'warn'
          : 'plain';
    parts.push(
      part(
        'battery',
        'battery',
        `${String(percent)}%${battery.charging ? ', charging' : ''}`,
        tone,
        tone === 'plain' ? null : `${String(percent)}%`,
        battery.charging
          ? "The phone's battery, charging."
          : "The phone's battery, not charging: plug the phone in.",
      ),
    );
  }
  if (report.batteryCelsius !== null) {
    // The native camera app's hint is of its heat, not of its frame rate (N4).
    const hot = report.thermal === 'throttled';
    const celsius = `${report.batteryCelsius.toFixed(1)} °C`;
    parts.push(
      part(
        'temperature',
        '',
        hot ? `${celsius}: hot` : celsius,
        hot ? 'warn' : 'plain',
        hot ? celsius : null,
        hot
          ? "The phone's battery temperature. The phone is hot: its battery is at 45 °C or more, or Android says it is throttled. Take it off its charger, out of the sun or its case."
          : "The phone's battery temperature.",
      ),
    );
  } else if (report.thermal === 'throttled') {
    parts.push(
      part(
        'thermal',
        '',
        'hot: the frame rate dropped',
        'warn',
        'hot',
        "The phone's frame rate fell under 80% of what its camera promised: it may be hot.",
      ),
    );
  }
  const pressure = report.pressure;
  if (pressure !== null) {
    const source = report.pressureSource === 'thermals' ? 'its thermals' : 'its CPU';
    parts.push(
      part(
        'pressure',
        'pressure',
        pressure,
        PRESSURE_TONE[pressure],
        pressure === 'nominal' ? null : `pressure ${pressure}`,
        `The phone's Compute Pressure state, from ${source}: ${PRESSURE_MEANING[pressure]}.`,
      ),
    );
  }
  if (form === 'list' && report.pendingClips > 0) {
    const clips = report.pendingClips;
    parts.push(
      part(
        'clips',
        '',
        `${String(clips)} ${clips === 1 ? 'clip' : 'clips'} to send`,
        'plain',
        null,
        'Clips cut on the phone that this device has not received yet.',
      ),
    );
  }
  return parts;
}

/** Where a drift's part goes: before the clips still to send (the list's last part), else last. */
function clipsIndex(parts: readonly StatusPart[]): number {
  const clips = parts.findIndex((p) => p.key === 'clips');
  return clips === -1 ? parts.length : clips;
}

/** "focus went manual on the phone", in red; "focus manual" in a tile's caption (T5.2). */
function driftPart(drift: ControlDrift): StatusPart {
  const word = CONTROL_WORD[drift.name];
  const actual = controlValueText(drift.name, drift.actual);
  return part(
    `drift-${drift.name}`,
    '',
    driftWords(drift, 'on the phone'),
    'bad',
    `${word} ${actual}`,
    `The phone's camera set its ${word} to ${actual} by itself (it held ${controlValueText(drift.name, drift.expected)}). Reset sets the automatic mode again; on the phone, Keep the camera's modes sets it back by itself.`,
  );
}

function sharpnessPart(value: number | null, threshold: number): StatusPart {
  const limit = String(threshold);
  if (value === null) {
    return part(
      'sharpness',
      'sharpness',
      '–',
      'plain',
      null,
      "Sharpness of the phone's framing rectangle: not measured yet.",
    );
  }
  return value >= threshold
    ? part(
        'sharpness',
        'sharpness',
        sharpnessText(value),
        'ok',
        null,
        `Sharpness of the phone's framing rectangle: good (${limit} or more, Settings).`,
      )
    : part(
        'sharpness',
        'sharpness',
        sharpnessText(value),
        'warn',
        'soft',
        `Sharpness of the phone's framing rectangle: soft (under ${limit}, Settings).`,
      );
}

/** The connection when it is not plainly connected, or the clock sync before it converged. */
function connectionPart(input: RemoteStatusInput): StatusPart | null {
  switch (input.state) {
    case 'connecting':
      return part('connection', '', 'connecting…', 'plain', null, 'The phone is connecting.');
    case 'reconnecting':
      return part(
        'connection',
        '',
        'reconnecting…',
        'warn',
        'reconnecting…',
        'The connection dropped: the phone calls again by itself for five minutes.',
      );
    case 'finishing':
      return part(
        'connection',
        '',
        'sending its last clips',
        'plain',
        null,
        'The session ended: the phone stays until its last clips are in, 15 s at most.',
      );
    case 'connected':
      return input.converged
        ? null
        : part(
            'connection',
            '',
            'clock syncing…',
            'plain',
            null,
            "The clock sync has not converged yet: the phone's clips are cut all the same, with a wider margin.",
          );
  }
}

function part(
  key: StatusKey,
  label: string,
  value: string,
  tone: StatusTone,
  short: string | null,
  title: string,
): StatusPart {
  return { key, label, value, tone, short, title };
}
