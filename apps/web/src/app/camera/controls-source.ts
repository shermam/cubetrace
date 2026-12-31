import type { Signal } from '@angular/core';
import type {
  CameraControls,
  ControlDrift,
  ControlName,
  ControlValue,
  ControlValues,
} from '@cubetrace/capture';

import { exposureText, focusText, isoText, temperatureText, zoomText } from './camera-format';
import type { DriftSaid } from './controls-watch';

/**
 * A camera's manual controls as the controls panel (`app-camera-controls`, T2.1) shows and changes
 * them (docs/PLAN.md T5.2): an open camera of this device (`HostCamera.controlsSource`), or a
 * phone's over the connection (`RemoteControlsSource`, the Cameras section's, from the phone's last
 * `controls` message and its answers to `set-controls`). The panel is the same component over either.
 */
export interface ControlsSource {
  /** The controls the camera has (`@cubetrace/capture`'s `controlsOf`); null while there is none. */
  readonly controls: Signal<CameraControls | null>;
  /**
   * What the camera's settings say of them: what the camera holds, as it names it (the Moto g60
   * reports a manual exposure as `none` and a focus distance as its reciprocal, docs/DEVICES.md).
   */
  readonly values: Signal<ControlValues>;
  /**
   * What the app applied (the controls kept for the camera and those set since; the mode each other
   * group opened in): what the panel shows, with the camera's reading beside a value it reports
   * otherwise (T5.2a), and what the watchdog applies again (`ControlsWatch`, which holds the camera to
   * its own reading of them).
   */
  readonly applied: Signal<ControlValues>;
  /** The controls the camera changed by itself, as the watchdog saw them; empty when none. */
  readonly drift: Signal<readonly ControlDrift[]>;
  /** A change is in flight: the panel's controls wait for it. */
  readonly busy: Signal<boolean>;
  /** Why the last change did not take (a phone that did not answer, a value refused); null when it did. */
  readonly error: Signal<string | null>;
  /** Sets one control: a mode alone switches its group, a value switches its group to manual. */
  set(name: ControlName, value: ControlValue): Promise<void>;
  /**
   * Opens the camera again in the capture mode `id`, one of `controls().modes` (N4); absent where no
   * camera offers any (this device's own).
   */
  setCaptureMode?(id: string): Promise<void>;
  /** Reset to auto: every control automatic again, the kept ones forgotten. */
  reset(): Promise<void>;
  /**
   * A slider of the panel is held or moved (true), or let go (false): the watchdog skips its readings
   * meanwhile and for a second after (`ControlsWatch`), so that a value on its way is not a drift.
   */
  adjusting(active: boolean): void;
}

/** How each control is named in the words about it. */
export const CONTROL_WORD: Readonly<Record<ControlName, string>> = {
  exposureMode: 'exposure',
  exposureTime: 'exposure time',
  iso: 'ISO',
  focusMode: 'focus',
  focusDistance: 'focus distance',
  whiteBalanceMode: 'white balance',
  colorTemperature: 'colour temperature',
  zoom: 'zoom',
  torch: 'torch',
};

/**
 * A control's value in words: a mode as the camera calls it (`manual`, `continuous`, `single-shot`,
 * `none`), a number as the panel shows it, the torch on or off.
 */
export function controlValueText(name: ControlName, value: ControlValue): string {
  if (typeof value === 'boolean') {
    return value ? 'on' : 'off';
  }
  if (typeof value === 'string') {
    return value;
  }
  switch (name) {
    case 'exposureTime':
      return exposureText(value);
    case 'iso':
      return isoText(value);
    case 'focusDistance':
      return focusText(value);
    case 'colorTemperature':
      return temperatureText(value);
    case 'zoom':
      return zoomText(value);
    default:
      return String(value);
  }
}

/** "focus went manual", and `where` after it: "focus went manual on the phone". */
export function driftWords(drift: ControlDrift, where = ''): string {
  const words = `${CONTROL_WORD[drift.name]} went ${controlValueText(drift.name, drift.actual)}`;
  return where === '' ? words : `${words} ${where}`;
}

/** "The camera set the focus to manual by itself." */
export function driftSentence(drift: ControlDrift): string {
  return `The camera set the ${CONTROL_WORD[drift.name]} to ${controlValueText(drift.name, drift.actual)} by itself.`;
}

/**
 * "The camera keeps setting the exposure to none: left as it is." (T5.2a): the watchdog gave the
 * drift up after three re-applications within a minute, and names the control it leaves.
 */
export function gaveUpSentence(drift: ControlDrift): string {
  return `The camera keeps setting the ${CONTROL_WORD[drift.name]} to ${controlValueText(drift.name, drift.actual)}: left as it is.`;
}

/**
 * What the device says of a drift its watchdog saw (T5.2), a sentence per control: set back ("Keep
 * the camera's modes"), given up after three re-applications in a minute, or left (the setting off).
 */
export function outcomeSentences(event: DriftSaid): string[] {
  return event.drift.map((drift) => {
    if (event.gaveUp) {
      return gaveUpSentence(drift);
    }
    const set = `The camera set the ${CONTROL_WORD[drift.name]} to ${controlValueText(drift.name, drift.actual)} by itself`;
    return event.reapplied
      ? `${set}: set back to ${controlValueText(drift.name, drift.expected)}.`
      : `${set}: left so (Keep the camera's modes is off).`;
  });
}

/**
 * The drifts as an event's facts (an event's facts nest one level only, docs/DIAGNOSTICS.md): each
 * control's name with its expected and actual values, `{focusMode: 'continuous → manual'}`.
 */
export function driftFacts(drift: readonly ControlDrift[]): Record<string, string> {
  return Object.fromEntries(
    drift.map((d) => [d.name, `${String(d.expected)} → ${String(d.actual)}`]),
  );
}
