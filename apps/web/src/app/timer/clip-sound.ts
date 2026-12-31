// The sound of the clip viewer (docs/PLAN.md, T6.2): the grid shows the world at one instant, each
// picture shifted by its camera's lag (clip-sync.ts), and the sound of the chosen tile is held back so
// that a click is heard as its turn shows. A clip's sound comes before its picture of the same turn:
// by the camera's lag, and by the sound's own lead where the capture placed it early (`audioLagMs`,
// measured from the cube's clicks). The video element plays both together, so the sound goes through
// the Web Audio API: the element's source node, a delay, the speakers.
import { signal } from '@angular/core';
import { type VideoClip, clipLagMs } from '@cubetrace/core';

import type { BrowserGlobals } from '../device/browser-globals';

/** A sound earlier than this, ms, is not played: the tile says how early it is. */
export const MAX_SOUND_LEAD_MS = 2000;

/** The longest delay asked of the browser, s: a lead of 2 s and a camera's lag, at a quarter speed. */
const MAX_DELAY_S = 12;

/** How far the clip's sound leads the cube, ms: 0 when it does not, or was not measured. */
export function soundLeadMs(clip: Pick<VideoClip, 'audioLagMs'>): number {
  return Math.max(0, -(clip.audioLagMs ?? 0));
}

/** "sound 2.3 s early", for a clip whose sound is too early to be played with its picture; or null. */
export function tooEarlyWords(clip: Pick<VideoClip, 'audioLagMs'>): string | null {
  const lead = soundLeadMs(clip);
  return lead > MAX_SOUND_LEAD_MS ? `sound ${(lead / 1000).toFixed(1)} s early` : null;
}

/** How long the clip's sound waits for its picture, in ms of the clip: the camera's lag and the lead. */
export function soundDelayMs(clip: VideoClip): number {
  return Math.max(0, clipLagMs(clip) + soundLeadMs(clip));
}

/** A video element's way to the speakers. */
interface SoundPath {
  readonly source: MediaElementAudioSourceNode;
  delay: DelayNode;
}

/**
 * The delay between the videos and the speakers. A video element goes through it from the first time
 * its sound must wait, and for good (the browser gives an element one source node, once); before the
 * browser lets the audio run (`ready`), none does: an element whose graph does not run would not play.
 */
export class ClipSound {
  readonly #globals: BrowserGlobals;
  readonly #paths = new Map<HTMLMediaElement, SoundPath>();
  #context: AudioContext | null = null;
  #heard: {
    readonly video: HTMLMediaElement;
    readonly delayMs: number;
    readonly speed: number;
  } | null = null;
  /** The browser has no Web Audio: the sound plays with its element, undelayed. */
  readonly missing: boolean;
  /** The audio graph runs: `hear` takes the elements through it. */
  readonly ready = signal(false);

  constructor(globals: BrowserGlobals) {
    this.#globals = globals;
    this.missing = globals.AudioContext === undefined;
  }

  /** Asks the browser to let the audio run: on a click or a key, or once the page had one. */
  start(): void {
    const Context = this.#globals.AudioContext;
    if (Context === undefined) {
      return;
    }
    if (this.#context === null) {
      const context = new Context();
      this.#context = context;
      const follow = (): void => {
        this.ready.set(context.state === 'running');
      };
      context.addEventListener('statechange', follow);
      follow();
    }
    if (this.#context.state === 'suspended') {
      this.#context.resume().catch(() => {
        // Not allowed yet: Play asks again.
      });
    }
  }

  /**
   * The sound of `video` waits `delayMs` of the clip, played at `speed`: the delay is in seconds as
   * they are heard, so four times as long at a quarter speed, less what the speakers take themselves.
   */
  hear(video: HTMLMediaElement, delayMs: number, speed: number): void {
    const context = this.#context;
    if (context === null || !this.ready()) {
      return;
    }
    const changed =
      this.#heard?.video !== video ||
      this.#heard.delayMs !== delayMs ||
      this.#heard.speed !== speed;
    this.#heard = { video, delayMs, speed };
    if (!this.#paths.has(video)) {
      if (delayMs <= 0) {
        return;
      }
      const source = context.createMediaElementSource(video);
      this.#paths.set(video, { source, delay: context.createDelay(MAX_DELAY_S) });
      this.flush();
    } else if (changed) {
      this.flush();
    }
  }

  /**
   * Silences what is still on its way to the speakers, after a pause, a jump or a change of speed: the
   * delay holds the sound of where the clip was. The next sound comes after the delay.
   */
  flush(): void {
    const context = this.#context;
    const heard = this.#heard;
    const path = heard === null ? undefined : this.#paths.get(heard.video);
    if (context === null || heard === null || path === undefined) {
      return;
    }
    path.source.disconnect();
    path.delay.disconnect();
    path.delay = context.createDelay(MAX_DELAY_S);
    // Bluetooth headphones take 0.2 s, which the element made up for when it played by itself.
    const seconds = heard.delayMs / 1000 / heard.speed - (context.outputLatency || 0);
    path.delay.delayTime.value = Math.min(MAX_DELAY_S, Math.max(0, seconds));
    path.source.connect(path.delay);
    path.delay.connect(context.destination);
  }

  /** Lets go of the elements that are gone. */
  keep(videos: readonly HTMLMediaElement[]): void {
    for (const [video, path] of this.#paths) {
      if (!videos.includes(video)) {
        path.source.disconnect();
        path.delay.disconnect();
        this.#paths.delete(video);
      }
    }
    if (this.#heard !== null && !videos.includes(this.#heard.video)) {
      this.#heard = null;
    }
  }

  close(): void {
    this.keep([]);
    this.#context?.close().catch(() => undefined);
    this.#context = null;
    this.ready.set(false);
  }
}
