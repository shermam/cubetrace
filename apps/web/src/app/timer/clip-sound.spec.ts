import type { VideoClip } from '@cubetrace/core';

import type { BrowserGlobals } from '../device/browser-globals';
import { ClipSound, soundDelayMs, soundLeadMs, tooEarlyWords } from './clip-sound';
import { FakeAudioContext } from './clip-sound-testing';

const GLOBALS = { AudioContext: FakeAudioContext } as unknown as BrowserGlobals;

function clip(syncResidualMs: number | null, audioLagMs?: number | null): VideoClip {
  return { syncResidualMs, audioLagMs } as VideoClip;
}

describe('the sound’s delay', () => {
  it('is the camera’s lag plus the sound’s lead, never negative', () => {
    expect(soundDelayMs(clip(54, -896))).toBe(950);
    expect(soundDelayMs(clip(54))).toBe(54);
    // A sound that lags is late already: the camera's lag alone.
    expect(soundDelayMs(clip(54, 26))).toBe(54);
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
  beforeEach(() => {
    FakeAudioContext.instances.length = 0;
  });

  it('takes an element through the delay once the audio runs, less the speakers’ own latency', () => {
    const sound = new ClipSound(GLOBALS);
    const video = document.createElement('video');
    sound.start();
    const context = FakeAudioContext.instances[0];
    context.outputLatency = 0.2;
    sound.hear(video, 950, 1);
    expect(context.sources).toEqual([]);
    // Asked again on Play, which the browser allows.
    context.allowed = true;
    sound.start();
    expect(FakeAudioContext.instances).toHaveLength(1);
    expect(sound.ready()).toBe(true);
    sound.hear(video, 950, 1);
    expect(context.heardAfter(video)).toBeCloseTo(0.75, 9);
    sound.hear(video, 950, 0.5);
    expect(context.heardAfter(video)).toBeCloseTo(1.7, 9);
    // It stays in the graph when it need not wait any more.
    sound.hear(video, 0, 1);
    expect(context.heardAfter(video)).toBe(0);
    expect(context.sources).toEqual([video]);
    // The same again changes nothing: what is on its way is heard.
    const delays = context.delays.length;
    sound.hear(video, 0, 1);
    expect(context.delays).toHaveLength(delays);
    sound.keep([]);
    expect(context.heardAfter(video)).toBeNull();
  });

  it('leaves an element that need not wait to itself, and does nothing without Web Audio', () => {
    const sound = new ClipSound(GLOBALS);
    sound.start();
    FakeAudioContext.instances[0].run();
    sound.hear(document.createElement('video'), 0, 1);
    expect(FakeAudioContext.instances[0].sources).toEqual([]);
    const none = new ClipSound({});
    none.start();
    none.hear(document.createElement('video'), 950, 1);
    none.flush();
    none.close();
    expect(none.missing).toBe(true);
    expect(none.ready()).toBe(false);
  });
});
