// The sound of the clip viewer (docs/PLAN.md, T6.2): the grid shows the world at one instant, each
// picture shifted by its camera's lag (clip-sync.ts), and the sound of the chosen tile is held back so
// that a click is heard as its turn shows. A clip's sound comes before its picture of the same turn:
// by the camera's lag less the sound's own (`audioLagMs`, measured from the cube's clicks; negative
// where the capture placed the sound early). The video element plays both together, so the sound goes through
// the Web Audio API: the element's source node, a delay, the speakers.
import { signal } from '@angular/core';
import { type VideoClip, clipLagMs } from '@cubetrace/core';

import type { BrowserGlobals } from '../device/browser-globals';

/** A sound earlier than this, ms, is not played: the tile says how early it is. */
export const MAX_SOUND_LEAD_MS = 2000;

/**
 * No more than this of a sound's lag is taken off its delay, ms: a late sound is late by tens of ms, and
 * a false peak at half a second must not take the camera's lag away.
 */
export const MAX_SOUND_LATE_MS = 100;

/** The delay's room over what is asked of it, s. */
const DELAY_ROOM_S = 0.1;

/** After a jump or a change while it plays, the sound begins again once nothing changed for this long, ms. */
export const SOUND_SETTLE_MS = 150;

/** The speakers' latency reads 0 when the audio begins to run, and is known this much later, ms. */
export const LATENCY_KNOWN_MS = 1000;

/** How far the clip's sound leads the cube, ms: 0 when it does not, or was not measured. */
export function soundLeadMs(clip: Pick<VideoClip, 'audioLagMs'>): number {
  return Math.max(0, -(clip.audioLagMs ?? 0));
}

/** "sound 2.3 s early", for a clip whose sound is too early to be played with its picture; or null. */
export function tooEarlyWords(clip: Pick<VideoClip, 'audioLagMs'>): string | null {
  const lead = soundLeadMs(clip);
  return lead > MAX_SOUND_LEAD_MS ? `sound ${(lead / 1000).toFixed(1)} s early` : null;
}

/**
 * How long the clip's sound waits for its picture, in ms of the clip: the camera's lag less the sound's
 * own (`syncResidualMs − audioLagMs`), so longer when the sound leads; the camera's lag alone when the
 * sound was not measured. A sound later than its picture cannot be moved forward: 0.
 */
export function soundDelayMs(clip: VideoClip): number {
  return Math.max(0, clipLagMs(clip) - Math.min(MAX_SOUND_LATE_MS, clip.audioLagMs ?? 0));
}

/** What is heard: a video, how long its sound waits, in ms of the clip, and the speed it plays at. */
interface Heard {
  readonly video: HTMLMediaElement;
  readonly delayMs: number;
  readonly speed: number;
}

/** The sound on its way: the heard video's source into a delay, which holds what was not heard yet. */
interface Line {
  readonly source: MediaElementAudioSourceNode;
  readonly delay: DelayNode;
}

/**
 * The delay between the videos and the speakers. A video element goes through it from the first time
 * its sound must wait, and for good (the browser gives an element one source node, once); before the
 * browser lets the audio run (`ready`), none does: an element whose graph does not run does not play.
 * Nor does one whose source leads nowhere (measured in Chromium 158), so every source also goes into a
 * silent sink.
 *
 * The line exists only while the grid plays: made when it begins, dropped with what it holds when it
 * stops, so that nothing of before is heard later.
 */
export class ClipSound {
  readonly #globals: BrowserGlobals;
  readonly #sources = new Map<HTMLMediaElement, MediaElementAudioSourceNode>();
  #context: AudioContext | null = null;
  /** Where every source goes, heard or not: it plays, and is not heard. */
  #sink: GainNode | null = null;
  #heard: Heard | null = null;
  #line: Line | null = null;
  #playing = false;
  /** The timers waited for: the line made again after a change, the speakers' latency read again. */
  #settling: number | null = null;
  #latency: number | null = null;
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
      this.#sink = context.createGain();
      this.#sink.gain.value = 0;
      this.#sink.connect(context.destination);
      const follow = (): void => {
        const running = context.state === 'running';
        this.ready.set(running);
        if (running && this.#latency === null) {
          this.#latency = this.#after(LATENCY_KNOWN_MS, () => {
            this.#setDelay();
          });
        }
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
   * The sound of `video` is the one heard (null for none), `delayMs` of the clip late, played at
   * `speed`. What was on its way of another video, or by another delay, is not heard any more.
   */
  hear(video: HTMLMediaElement | null, delayMs = 0, speed = 1): void {
    const context = this.#context;
    if (context === null || !this.ready()) {
      return;
    }
    const before = this.#heard;
    if (
      before?.video === (video ?? undefined) &&
      (before === null || (before.delayMs === delayMs && before.speed === speed))
    ) {
      return;
    }
    this.#heard = video === null ? null : { video, delayMs, speed };
    if (video !== null && delayMs > 0 && !this.#sources.has(video)) {
      const source = context.createMediaElementSource(video);
      this.#sources.set(video, source);
      if (this.#sink !== null) {
        source.connect(this.#sink);
      }
    }
    this.jump();
  }

  /** The grid begins to play. */
  play(): void {
    this.#playing = true;
    this.#open();
  }

  /** The grid stops: so does the sound on its way. */
  stop(): void {
    this.#playing = false;
    this.#cut();
  }

  /**
   * The grid went elsewhere, or what is heard changed: what is on its way is not heard, and the sound
   * begins again once nothing changed for {@link SOUND_SETTLE_MS}, once for a whole drag of the bar.
   */
  jump(): void {
    this.#cut();
    if (this.#playing) {
      this.#settling = this.#after(SOUND_SETTLE_MS, () => {
        this.#settling = null;
        this.#open();
      });
    }
  }

  /** Lets go of the elements that are gone. */
  keep(videos: readonly HTMLMediaElement[]): void {
    if (this.#heard !== null && !videos.includes(this.#heard.video)) {
      this.#cut();
      this.#heard = null;
    }
    for (const [video, source] of this.#sources) {
      if (!videos.includes(video)) {
        source.disconnect();
        this.#sources.delete(video);
      }
    }
  }

  close(): void {
    this.stop();
    this.keep([]);
    if (this.#latency !== null) {
      this.#cancel(this.#latency);
    }
    this.#context?.close().catch(() => undefined);
    this.#context = null;
    this.#sink = null;
    this.ready.set(false);
  }

  /** A fresh delay between the video heard and the speakers, when it goes through the graph. */
  #open(): void {
    this.#cut();
    const context = this.#context;
    const heard = this.#heard;
    const source = heard === null ? undefined : this.#sources.get(heard.video);
    if (context === null || heard === null || source === undefined) {
      return;
    }
    const delay = context.createDelay(heard.delayMs / 1000 / heard.speed + DELAY_ROOM_S);
    this.#line = { source, delay };
    this.#setDelay();
    source.connect(delay);
    delay.connect(context.destination);
  }

  /** Drops the line with what it holds; the source goes on into the sink. */
  #cut(): void {
    if (this.#settling !== null) {
      this.#cancel(this.#settling);
      this.#settling = null;
    }
    if (this.#line !== null) {
      this.#line.source.disconnect(this.#line.delay);
      this.#line.delay.disconnect();
      this.#line = null;
    }
  }

  /**
   * The line's delay, in seconds as they are heard: four times as long at a quarter speed, less what
   * the speakers take themselves (0.2 s for Bluetooth headphones), which the element makes up for when
   * it plays by itself.
   */
  #setDelay(): void {
    if (this.#line !== null && this.#heard !== null) {
      const seconds = this.#heard.delayMs / 1000 / this.#heard.speed;
      this.#line.delay.delayTime.value = Math.max(0, seconds - (this.#context?.outputLatency || 0));
    }
  }

  #after(ms: number, callback: () => void): number {
    const { setTimeout } = this.#globals;
    return setTimeout === undefined
      ? window.setTimeout(callback, ms)
      : setTimeout.call(this.#globals, callback, ms);
  }

  #cancel(timer: number): void {
    if (this.#globals.clearTimeout === undefined) {
      window.clearTimeout(timer);
    } else {
      this.#globals.clearTimeout(timer);
    }
  }
}
