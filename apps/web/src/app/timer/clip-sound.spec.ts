import type { VideoClip } from '@cubetrace/core';

import type { BrowserGlobals } from '../device/browser-globals';
import { FakePerformance, FakeTimers } from '../device/fake-browser';
import {
  ClipSound,
  LATENCY_KNOWN_MS,
  SOUND_SETTLE_MS,
  soundDelayMs,
  soundLeadMs,
  tooEarlyWords,
} from './clip-sound';
import { FakeAudioContext } from './clip-sound-testing';

function clip(syncResidualMs: number | null, audioLagMs?: number | null): VideoClip {
  return { syncResidualMs, audioLagMs } as VideoClip;
}

describe('the sound’s delay', () => {
  it('is the camera’s lag less the sound’s own, never negative', () => {
    expect(soundDelayMs(clip(54, -896))).toBe(950);
    expect(soundDelayMs(clip(54))).toBe(54);
    // A sound that lags is late already by as much, 100 ms of it at most.
    expect(soundDelayMs(clip(54, 26))).toBe(28);
    expect(soundDelayMs(clip(54, 80))).toBe(0);
    expect(soundDelayMs(clip(120, 480))).toBe(20);
    expect(soundDelayMs(clip(null, null))).toBe(0);
    expect(soundDelayMs(clip(-40, 0))).toBe(0);
    expect(soundLeadMs(clip(0, -896))).toBe(896);
  });

  it('is said instead of played over 2 s', () => {
    expect(tooEarlyWords(clip(0, -2000))).toBeNull();
    expect(tooEarlyWords(clip(0, -2310))).toBe('sound 2.3 s early');
    expect(tooEarlyWords(clip(0, 2310))).toBeNull();
  });
});

describe('ClipSound', () => {
  let timers: FakeTimers;
  let globals: BrowserGlobals;

  beforeEach(() => {
    FakeAudioContext.instances.length = 0;
    timers = new FakeTimers(new FakePerformance());
    globals = {
      AudioContext: FakeAudioContext,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
    } as unknown as BrowserGlobals;
  });

  /** The graph running, `video` heard with a delay of 950 ms. */
  function running(video: HTMLVideoElement): { sound: ClipSound; context: FakeAudioContext } {
    const sound = new ClipSound(globals);
    sound.start();
    const context = FakeAudioContext.instances[0];
    context.run();
    sound.hear(video, 950, 1);
    return { sound, context };
  }

  it('takes an element into the graph once the audio runs, and makes the delay as it plays', () => {
    const sound = new ClipSound(globals);
    const video = document.createElement('video');
    sound.start();
    const context = FakeAudioContext.instances[0];
    sound.hear(video, 950, 1);
    expect(context.sources).toEqual([]);
    // Asked again on Play, which the browser allows.
    context.allowed = true;
    sound.start();
    expect(FakeAudioContext.instances).toHaveLength(1);
    expect(sound.ready()).toBe(true);
    sound.hear(video, 950, 1);
    expect(context.sources).toEqual([video]);
    expect(context.heardAfter(video)).toBeNull();
    sound.play();
    expect(context.heardAfter(video)).toBeCloseTo(0.95, 9);
    // Room for this delay, not for the longest there is.
    expect(context.delays[0].maxSeconds).toBeLessThan(1.1);
    // The same again changes nothing: what is on its way is heard.
    sound.hear(video, 950, 1);
    expect(context.delays).toHaveLength(1);
    sound.keep([]);
    expect(context.delays[0].to.size).toBe(0);
  });

  it('drops what is on its way when it stops, and leaves no line until it plays again', () => {
    const video = document.createElement('video');
    const { sound, context } = running(video);
    sound.play();
    sound.stop();
    expect(context.heardAfter(video)).toBeNull();
    expect(context.delays[0].to.size).toBe(0);
    // Jumps and changes while it stands make nothing.
    sound.jump();
    sound.hear(video, 950, 0.25);
    timers.advance(5000);
    expect(context.delays).toHaveLength(1);
    sound.play();
    expect(context.heardAfter(video)).toBeCloseTo(3.8, 9);
    expect(context.delays).toHaveLength(2);
  });

  it('makes one line for a whole drag of the bar, once it rests', () => {
    const video = document.createElement('video');
    const { sound, context } = running(video);
    sound.play();
    for (let k = 0; k < 100; k++) {
      sound.jump();
      expect(context.heardAfter(video)).toBeNull();
      timers.advance(16);
    }
    expect(context.delays).toHaveLength(1);
    timers.advance(SOUND_SETTLE_MS);
    expect(context.delays).toHaveLength(2);
    expect(context.heardAfter(video)).toBeCloseTo(0.95, 9);
    // Stopped before it rests: nothing comes.
    sound.jump();
    sound.stop();
    timers.advance(5000);
    expect(context.delays).toHaveLength(2);
  });

  it('drops what is on its way of a video no longer heard', () => {
    const [first, second] = [document.createElement('video'), document.createElement('video')];
    const { sound, context } = running(first);
    sound.play();
    sound.hear(second, 54, 1);
    expect(context.heardAfter(first)).toBeNull();
    expect(context.delays[0].to.size).toBe(0);
    timers.advance(SOUND_SETTLE_MS);
    expect(context.heardAfter(second)).toBeCloseTo(0.054, 9);
    expect(context.heardAfter(first)).toBeNull();
    sound.hear(null);
    timers.advance(SOUND_SETTLE_MS);
    expect(context.heardAfter(second)).toBeNull();
    // It stays in the graph when it need not wait any more.
    sound.hear(first, 0, 1);
    timers.advance(SOUND_SETTLE_MS);
    expect(context.heardAfter(first)).toBe(0);
  });

  it('takes the speakers’ latency off, read again once it is known', () => {
    const video = document.createElement('video');
    const { sound, context } = running(video);
    sound.play();
    expect(context.heardAfter(video)).toBeCloseTo(0.95, 9);
    context.outputLatency = 0.2;
    timers.advance(LATENCY_KNOWN_MS);
    expect(context.heardAfter(video)).toBeCloseTo(0.75, 9);
    expect(context.delays).toHaveLength(1);
    context.outputLatency = 0.3;
    sound.play();
    expect(context.heardAfter(video)).toBeCloseTo(0.65, 9);
  });

  it('leaves an element that need not wait to itself, and does nothing without Web Audio', () => {
    const sound = new ClipSound(globals);
    sound.start();
    FakeAudioContext.instances[0].run();
    sound.hear(document.createElement('video'), 0, 1);
    sound.play();
    expect(FakeAudioContext.instances[0].sources).toEqual([]);
    const none = new ClipSound({});
    none.start();
    none.hear(document.createElement('video'), 950, 1);
    none.play();
    none.jump();
    none.close();
    expect(none.missing).toBe(true);
    expect(none.ready()).toBe(false);
  });
});
