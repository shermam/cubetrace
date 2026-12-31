import { type ComponentFixture, TestBed } from '@angular/core/testing';
import {
  type AttemptRecord,
  type GyroJson,
  type GyroSummary,
  type Quat,
  VIEWER_DEFAULT,
  type CameraInfo,
  type FramesJson,
  type VideoClip,
  type ViewerChoice,
  fromAxisAngle,
  mirrored,
  sameOrientation,
  toPlayerFrame,
} from '@cubetrace/core';

import { BROWSER_GLOBALS } from '../device/browser-globals';
import {
  FakeAnimationFrames,
  FakeLocalStorage,
  FakePerformance,
  polyfillDialog,
  settle,
} from '../device/fake-browser';
import { ATTEMPT_FILES } from '../session/attempt-files';
import { SESSION_A, testAttempt } from '../session/session-testing';
import { SETTINGS_STORAGE_KEY, SettingsService } from '../settings/settings-service';
import type { PuzzleObject, Renderable } from './clip-cube';
import { FakeOrbitModel } from './clip-cube-testing';
import {
  CUBE_CAMERA_DISTANCE,
  CUBE_TEMPO_SCALE,
  ClipViewer,
  VIEW_HELP,
  attemptFileName,
  clipMoves,
  inCameraOrder,
  moveAt,
} from './clip-viewer';
import { clipsExtent, nominalTiming, placeAt } from './clip-sync';
import { FakeAudioContext } from './clip-sound-testing';
import { ClipViewing } from './clip-viewing';
import { TWISTY_LOADER } from './scramble-view';

/**
 * cubing.js's `<twisty-player>`, as far as the viewer drives it (`CubePlayer`), defined in jsdom
 * in place of the real one (whose chunk the fake `TWISTY_LOADER` never loads): it records the algs
 * set, the moves added, the quaternions set on its puzzle object and the renders asked.
 */
class FakeTwistyPlayer extends HTMLElement {
  static readonly instances: FakeTwistyPlayer[] = [];
  alg = '';
  experimentalSetupAlg = '';
  timestamp: number | 'start' | 'end' = 0;
  /** The model's orbit (T3.10): the requests made of it, and the user's drags. */
  readonly experimentalModel = new FakeOrbitModel();
  readonly added: string[] = [];
  readonly quaternions: Quat[] = [];
  renders = 0;

  constructor() {
    super();
    FakeTwistyPlayer.instances.push(this);
  }

  experimentalAddMove(move: string): void {
    this.added.push(move);
  }

  experimentalCurrentThreeJSPuzzleObject(): Promise<PuzzleObject> {
    return Promise.resolve({
      quaternion: {
        set: (x: number, y: number, z: number, w: number) => {
          this.quaternions.push([x, y, z, w]);
        },
      },
    });
  }

  experimentalCurrentVantages(): Promise<Iterable<Renderable>> {
    return Promise.resolve([
      {
        scheduleRender: () => {
          this.renders++;
        },
      },
    ]);
  }
}

if (customElements.get('twisty-player') === undefined) {
  customElements.define('twisty-player', FakeTwistyPlayer);
}

/** testAttempt's moves: the scramble R U F at 100, 200, 300 ms, the solve at 1400, 2400, 3400. */
function clip(
  segment: 'scramble' | 'solve',
  firstFrameHostMs: number,
  syncResidualMs: number | null = null,
  camera = 'laptop',
): VideoClip {
  return {
    camera,
    segment,
    file: `${camera}.${segment}.mp4`,
    bytes: 1_234_567,
    codec: 'vp09.00.40.08',
    audio: 'opus',
    width: 1920,
    height: 1080,
    crop: null,
    fpsNominal: 30,
    frames: 150,
    firstFrameHostMs,
    framesFile: `${camera}.${segment}.frames.json`,
    syncResidualMs,
    truncatedStart: false,
  };
}

const ATTEMPT: AttemptRecord = {
  ...testAttempt(3, 2000),
  video: [clip('scramble', -2000), clip('solve', -1000)],
};

/** The frames file of a clip of 150 frames, `dt` ms apart: 40 (25 fps), 5.96 s in all, by default. */
function framesFile(name: string, dt = 40): FramesJson {
  const [camera, segment] = name.split('.');
  return {
    schema: 2,
    camera,
    segment: segment === 'solve' ? 'solve' : 'scramble',
    t0HostMs: 0,
    dtMs: [0, ...Array<number>(149).fill(dt)],
    keyframes: [0],
    arrival: { offsetMs: 0, residualP95Ms: 1 },
  };
}

/** A camera of the session, as session.json lists it: the host's, or a phone's with its model. */
function camera(label: string, model?: string | null): CameraInfo {
  return {
    label,
    local: model === undefined,
    facing: 'environment',
    deviceLabel: 'camera 0, facing back',
    settings: {},
    capabilities: {},
    constraints: {},
    crop: null,
    mode: 'full',
    microphone: null,
    ...(model === undefined
      ? {}
      : { remote: { label: 'Android phone', platform: 'Android', model } }),
  };
}

/**
 * What jsdom's video elements lack, for the grid to drive: a time that can be set, playing and
 * pausing; the test moves the time of those that play. `seeks` are the times set.
 */
interface FakeVideo {
  time: number;
  paused: boolean;
  seeking: boolean;
  readonly seeks: number[];
}

const videos = new WeakMap<HTMLMediaElement, FakeVideo>();

function fakeVideo(element: HTMLMediaElement): FakeVideo {
  let state = videos.get(element);
  if (state === undefined) {
    state = { time: 0, paused: true, seeking: false, seeks: [] };
    videos.set(element, state);
  }
  return state;
}

function polyfillVideo(): void {
  Object.defineProperties(HTMLMediaElement.prototype, {
    currentTime: {
      configurable: true,
      get(this: HTMLMediaElement) {
        return fakeVideo(this).time;
      },
      set(this: HTMLMediaElement, seconds: number) {
        const state = fakeVideo(this);
        state.time = seconds;
        state.seeks.push(seconds);
      },
    },
    paused: {
      configurable: true,
      get(this: HTMLMediaElement) {
        return fakeVideo(this).paused;
      },
    },
    seeking: {
      configurable: true,
      get(this: HTMLMediaElement) {
        return fakeVideo(this).seeking;
      },
    },
    play: {
      configurable: true,
      value(this: HTMLMediaElement) {
        fakeVideo(this).paused = false;
        return Promise.resolve();
      },
    },
    pause: {
      configurable: true,
      value(this: HTMLMediaElement) {
        fakeVideo(this).paused = true;
      },
    },
  });
}

/** The cube's white axis (+Z of its frame) and cubing.js's up (+Y), which it maps to. */
const WHITE = [0, 0, 1] as const;
const UP = [0, 1, 0] as const;

/**
 * A gyro file over the attempt: a sample every 100 ms from −1000 to 4400 ms (the solve clip's
 * span), the cube turned about its white axis by `yawAt` degrees at each.
 */
function gyroFile(yawAt: (hostMs: number) => number, truncatedStart = false): GyroJson {
  const times = Array.from({ length: 55 }, (_, k) => -1000 + k * 100);
  return {
    schema: 1,
    session: SESSION_A,
    index: 3,
    app: { version: '0.4.0', commit: 'abc1234' },
    t0HostMs: times[0],
    dtMs: times.map((_t, k) => (k === 0 ? 0 : 100)),
    q: times.flatMap((t) => [...fromAxisAngle(WHITE, yawAt(t))]),
    v: null,
    truncatedStart,
  };
}

/** 50° of arbitrary yaw at the clip's first frame, then 10° per 100 ms. */
const TURNING = gyroFile((hostMs) => 50 + (hostMs + 1000) / 10);

const GYRO_SUMMARY: GyroSummary = {
  file: 'gyro.json',
  samples: 55,
  fromHostMs: -1000,
  toHostMs: 4400,
  rateHz: 10,
  truncatedStart: false,
};

const WITH_GYRO: AttemptRecord = { ...ATTEMPT, gyro: GYRO_SUMMARY };

describe('clipMoves, moveAt and inCameraOrder', () => {
  it('time the moves of the segment from the extent’s start, and find the one shown', () => {
    const moves = clipMoves(ATTEMPT, 'solve', -1000);
    expect(moves.map((move) => [move.m, move.seconds])).toEqual([
      ["F'", 2.4],
      ["U'", 3.4],
      ["R'", 4.4],
    ]);
    expect([-1000, 1399, 1400, 2500, 9000].map((world) => moveAt(moves, world))).toEqual([
      -1, -1, 0, 1, 2,
    ]);
    expect(clipMoves(ATTEMPT, 'scramble', -2000).map((move) => move.m)).toEqual(['R', 'U', 'F']);
    expect(attemptFileName(ATTEMPT, 'laptop.solve.mp4')).toBe(
      `cubetrace-session-${SESSION_A}-attempt-0003-laptop.solve.mp4`,
    );
  });

  it('with the camera’s lag: a clip alone shows a move syncResidualMs after its host time (T3.8)', () => {
    const lagging = clip('solve', -1000, 50);
    const timed = { clip: lagging, timing: nominalTiming(lagging) };
    const from = clipsExtent([timed])?.fromMs ?? 0;
    expect(from).toBe(-1050);
    const moves = clipMoves(ATTEMPT, 'solve', from);
    expect(moves.map((move) => move.seconds)).toEqual([2.45, 3.45, 4.45]);
    // The clip then stands where the picture shows the move: the same time into it.
    expect(placeAt(timed, moves[0].hostMs).seconds).toBeCloseTo(2.45, 9);
  });

  it('put the host’s cameras first, the phones after, each in the session’s order', () => {
    const labels = ['phone-rear', 'laptop-2', 'phone-front', 'laptop'];
    const clips = labels.map((label) => clip('solve', 0, null, label));
    const order = (cameras: readonly CameraInfo[]): string[] =>
      inCameraOrder(clips, cameras).map((entry) => entry.camera);
    expect(
      order([
        camera('laptop'),
        camera('phone-front', null),
        camera('phone-rear', null),
        camera('laptop-2'),
      ]),
    ).toEqual(['laptop', 'laptop-2', 'phone-front', 'phone-rear']);
    expect(order([camera('phone-rear', null)])).toEqual([
      'laptop-2',
      'phone-front',
      'laptop',
      'phone-rear',
    ]);
    expect(order([])).toEqual(labels);
  });
});

describe('ClipViewer', () => {
  let urls: string[];
  let revoked: string[];
  let reads: string[];
  let frames: FakeAnimationFrames;
  let performance: FakePerformance;
  /** The settings' storage: the view and the mirror kept per camera (T3.10). */
  let storage: FakeLocalStorage;
  let fixture: ComponentFixture<ClipViewer>;

  async function render(
    missing: readonly string[] = [],
    attempt: AttemptRecord = ATTEMPT,
    options: {
      gyro?: GyroJson;
      picture?: boolean;
      viewer?: Record<string, ViewerChoice>;
      cameras?: readonly CameraInfo[];
      /** The interval of the frames of a frames file, by its name; 40 ms otherwise. */
      dt?: Record<string, number>;
      /** Whether the videos' metadata load by themselves (they do unless false). */
      load?: boolean;
      /** The Web Audio API (T6.2); none, as in jsdom, by default. */
      audio?: boolean;
    } = {},
  ): Promise<HTMLElement> {
    urls = [];
    revoked = [];
    reads = [];
    frames = new FakeAnimationFrames();
    performance = new FakePerformance();
    storage = new FakeLocalStorage();
    if (options.viewer !== undefined) {
      storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ viewer: options.viewer }));
    }
    FakeTwistyPlayer.instances.length = 0;
    polyfillDialog();
    polyfillVideo();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: BROWSER_GLOBALS,
          useValue: {
            localStorage: storage,
            performance,
            URL: {
              createObjectURL: (blob: Blob) => {
                const url = `blob:${String(urls.length)}:${blob.type}`;
                urls.push(url);
                return url;
              },
              revokeObjectURL: (url: string) => {
                revoked.push(url);
              },
            },
            ...(options.audio === true ? { AudioContext: FakeAudioContext } : {}),
            requestAnimationFrame: frames.request,
            cancelAnimationFrame: frames.cancel,
          },
        },
        {
          provide: TWISTY_LOADER,
          useValue: () =>
            options.picture === false
              ? Promise.reject(new Error('Failed to fetch dynamically imported module'))
              : Promise.resolve(),
        },
        {
          provide: ATTEMPT_FILES,
          useValue: {
            read: (sessionId: string, index: number, name: string) => {
              reads.push(`${sessionId}/${String(index)}/${name}`);
              if (missing.includes(name)) {
                return Promise.reject(
                  new DOMException('A requested file was not found.', 'NotFoundError'),
                );
              }
              if (name === 'gyro.json' && options.gyro !== undefined) {
                return Promise.resolve(
                  new Blob([JSON.stringify(options.gyro)], { type: 'application/json' }),
                );
              }
              if (name.endsWith('.frames.json')) {
                return Promise.resolve(
                  new Blob([JSON.stringify(framesFile(name, options.dt?.[name]))]),
                );
              }
              return Promise.resolve(
                new Blob([name], {
                  type: name.endsWith('.mp4') ? 'video/mp4' : 'application/json',
                }),
              );
            },
          },
        },
      ],
    });
    TestBed.inject(ClipViewing).open(3);
    fixture = TestBed.createComponent(ClipViewer);
    fixture.componentRef.setInput('attempt', attempt);
    fixture.componentRef.setInput('cameras', options.cameras ?? []);
    await update();
    if (options.load !== false) {
      await load();
    }
    return fixture.nativeElement as HTMLElement;
  }

  async function update(): Promise<void> {
    await settle();
    await fixture.whenStable();
  }

  /** Every video's metadata: the transport is enabled. */
  async function load(): Promise<void> {
    for (const player of (fixture.nativeElement as HTMLElement).querySelectorAll('video')) {
      player.dispatchEvent(new Event('loadedmetadata'));
    }
    await update();
  }

  /** The button of a segment clicked, and its videos' metadata loaded. */
  async function choose(element: HTMLElement, segment: 'scramble' | 'solve'): Promise<void> {
    element.querySelector<HTMLButtonElement>(`[data-segment="${segment}"]`)?.click();
    await update();
    await load();
  }

  function video(element: HTMLElement, label = 'laptop'): HTMLVideoElement {
    const found = element.querySelector<HTMLVideoElement>(`[data-camera="${label}"] video`);
    if (found === null) {
      throw new Error('No video.');
    }
    return found;
  }

  function scrub(element: HTMLElement): HTMLInputElement {
    const found = element.querySelector<HTMLInputElement>('[data-testid="clip-scrub"]');
    if (found === null) {
      throw new Error('No scrub bar.');
    }
    return found;
  }

  /** The scrub bar moved to `seconds`. */
  async function seek(element: HTMLElement, seconds: number): Promise<void> {
    const bar = scrub(element);
    bar.value = String(seconds);
    bar.dispatchEvent(new Event('input'));
    await update();
  }

  /** `ms` pass on the page's clock, the videos that play with them, and an animation frame runs. */
  async function pass(element: HTMLElement, ms: number): Promise<void> {
    performance.advance(ms);
    for (const player of element.querySelectorAll('video')) {
      const state = fakeVideo(player);
      if (!state.paused) {
        state.time += (ms / 1000) * player.playbackRate;
      }
    }
    frames.frame();
    await update();
  }

  /** A key pressed with the focus where it is. */
  function press(key: string, target: EventTarget | null = document.activeElement): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target?.dispatchEvent(event);
    return event;
  }

  /** Each tile's caption. */
  function captions(element: HTMLElement): string[] {
    return Array.from(element.querySelectorAll('[data-testid="clip-facts"]'), (caption) =>
      caption.textContent.replace(/\s+/g, ' ').trim(),
    );
  }

  /** The clips read, without the frames files. */
  function mp4s(): string[] {
    return reads.filter((name) => name.endsWith('.mp4'));
  }

  /** The 3D cube's element, the one made for the clip on screen. */
  function cube(): FakeTwistyPlayer {
    const player = FakeTwistyPlayer.instances.at(-1);
    if (player === undefined) {
      throw new Error('No 3D cube.');
    }
    return player;
  }

  /** A move as listed: its time and the move. */
  function moveText(item: Element): string {
    return `${item.querySelector('.t')?.textContent ?? ''} ${item.querySelector('.m')?.textContent ?? ''}`;
  }

  function current(element: HTMLElement): string[] {
    return Array.from(element.querySelectorAll('[data-testid="clip-move"].current'), moveText);
  }

  function orientationLine(element: HTMLElement): string {
    return element.querySelector('[data-testid="clip-orientation"]')?.textContent.trim() ?? '';
  }

  /** The choice kept for the camera labelled `camera`, as the viewer's host keeps it. */
  function kept(camera: string): ViewerChoice | null {
    return TestBed.inject(SettingsService).viewerChoiceFor(camera);
  }

  /** The orbit the model holds: where the player's camera looks from. */
  function orbit(): [number, number] {
    const { latitude, longitude } = cube().experimentalModel.orbit;
    return [latitude, longitude];
  }

  function click(element: HTMLElement, testId: string): void {
    element.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)?.click();
  }

  function mirrorSelect(element: HTMLElement): HTMLSelectElement {
    const select = element.querySelector<HTMLSelectElement>('[data-testid="clip-mirror"]');
    if (select === null) {
      throw new Error('No mirror select.');
    }
    return select;
  }

  function expectOrientation(actual: Quat | undefined, expected: Quat, what: string): void {
    expect(actual, what).toBeDefined();
    expect(sameOrientation(actual ?? [0, 0, 0, 1], expected), `${what}: ${String(actual)}`).toBe(
      true,
    );
  }

  it("opens modal on the solve's clip, read from the attempt's folder behind an object URL", async () => {
    const element = await render([], ATTEMPT, { load: false });

    expect(element.querySelector('dialog')?.hasAttribute('open')).toBe(true);
    expect(reads).toEqual([
      `${SESSION_A}/3/laptop.solve.frames.json`,
      `${SESSION_A}/3/laptop.solve.mp4`,
    ]);
    expect(video(element).getAttribute('src')).toBe('blob:0:video/mp4');
    expect(video(element).hasAttribute('controls')).toBe(false);
    expect(
      Array.from(
        element.querySelectorAll<HTMLButtonElement>('[data-testid="clip-segment"]'),
        (button) => [
          button.textContent.trim(),
          button.getAttribute('aria-pressed'),
          button.disabled,
        ],
      ),
    ).toEqual([
      ['Scramble', 'false', false],
      ['Solve', 'true', false],
    ]);
    expect(captions(element)).toEqual(['laptop · 1920×1080 · 25.0 fps']);
    expect(element.querySelector('[data-testid="clip-facts"]')?.getAttribute('title')).toBe(
      'laptop.solve.mp4: 150 frames, 1.2 MB, vp09.00.40.08, opus.',
    );
    expect(Array.from(element.querySelectorAll('[data-testid="clip-move"]'), moveText)).toEqual([
      "2.40 s F'",
      "3.40 s U'",
      "4.40 s R'",
    ]);
    expect(
      element.querySelector('[data-testid="clip-move"] button')?.getAttribute('aria-label'),
    ).toBe("F' at 2.40 s");
    // The transport waits for the video's metadata.
    const play = element.querySelector<HTMLButtonElement>('[data-testid="clip-play"]');
    expect(play?.disabled).toBe(true);
    expect(scrub(element).disabled).toBe(true);
    await load();
    expect(play?.disabled).toBe(false);
    expect(element.querySelector('[data-testid="clip-time"]')?.textContent.trim()).toBe(
      '0.00 / 5.96 s',
    );
  });

  it('has a button per segment, the one without a clip disabled and saying so', async () => {
    const element = await render([], { ...ATTEMPT, video: [clip('scramble', -2000)] });
    const [scramble, solve] = element.querySelectorAll<HTMLButtonElement>(
      '[data-testid="clip-segment"]',
    );
    expect(scramble.getAttribute('aria-pressed')).toBe('true');
    expect(solve.disabled).toBe(true);
    expect(solve.title).toBe('The attempt has no clip of its solve');
    expect(mp4s()).toEqual([`${SESSION_A}/3/laptop.scramble.mp4`]);
  });

  it('shows the 3D cube under the video, seen straight on, set up for the solve from the scramble, and says the orientation is not recorded (T3.8, T3.10)', async () => {
    const element = await render();
    const player = element.querySelector('[data-testid="clip-cube-player"]');
    expect(player?.tagName.toLowerCase()).toBe('twisty-player');
    expect(
      [
        'puzzle',
        'visualization',
        'background',
        'control-panel',
        'hint-facelets',
        'experimental-drag-input',
        'camera-latitude',
        'camera-longitude',
        'camera-latitude-limit',
        'camera-distance',
        'tempo-scale',
      ].map((name) => player?.getAttribute(name)),
    ).toEqual([
      '3x3x3',
      '3D',
      'none',
      'none',
      'none',
      'auto',
      '0',
      '0',
      '90',
      String(CUBE_CAMERA_DISTANCE),
      String(CUBE_TEMPO_SCALE),
    ]);
    expect(cube().experimentalSetupAlg).toBe('R U F');
    expect(cube().alg).toBe('');
    expect(cube().timestamp).toBe('end');
    expect(orientationLine(element)).toBe(
      'Orientation not recorded: the attempt has no gyroscope file. The cube turns with the moves, upright.',
    );
    expect(element.querySelector('[data-testid="clip-rezero"]')).toBeNull();
    expect(element.querySelector('[data-testid="clip-raw"]')).toBeNull();
    // No gyro file: nothing is read but the clip, and the cube stays upright.
    expect(reads.filter((name) => name.endsWith('gyro.json'))).toEqual([]);
    expect(cube().quaternions).toEqual([[0, 0, 0, 1]]);
    // Under the video, in its column, as wide as it and half as tall (twice a 16:9 clip's ratio).
    const block = element.querySelector<HTMLElement>('.player [data-testid="clip-cube"]');
    expect(block).not.toBeNull();
    expect(block?.style.getPropertyValue('--cube-aspect')).toBe('3.556');
    expect(element.querySelector('video')?.compareDocumentPosition(block ?? element) ?? 0).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    // The view's controls, the mirror and the help line (T3.10); the model at the front view.
    expect(
      Array.from(element.querySelectorAll('.view-controls button'), (b) => b.textContent.trim()),
    ).toEqual(['Turn ◀', 'Turn ▶', 'Tilt ▲', 'Tilt ▼', 'Behind', 'Reset view']);
    expect(mirrorSelect(element).value).toBe('none');
    expect(
      Array.from(mirrorSelect(element).options, (option) => [option.value, option.text.trim()]),
    ).toEqual([
      ['none', 'none'],
      ['left-right', 'left–right'],
      ['up-down', 'up–down'],
      ['front-back', 'front–back'],
      ['all', 'all'],
    ]);
    expect(
      element
        .querySelector('[data-testid="clip-view-help"]')
        ?.textContent.replace(/\s+/g, ' ')
        .trim(),
    ).toBe(`${VIEW_HELP} The view and the mirror are kept for laptop, the first picture's camera.`);
    expect(orbit()).toEqual([0, 0]);
    expect(kept('laptop')).toBeNull();
  });

  it('turns and tilts the view by the presets, keeps the choice for the clip’s camera, and resets it (T3.10)', async () => {
    const element = await render();
    const model = cube().experimentalModel;
    click(element, 'clip-turn-right');
    await update();
    expect(orbit()).toEqual([0, 90]);
    expect(kept('laptop')).toEqual({ latitude: 0, longitude: 90, mirror: 'none' });
    click(element, 'clip-turn-left');
    click(element, 'clip-turn-left');
    await update();
    expect(orbit()).toEqual([0, -90]);
    expect(kept('laptop')).toEqual({ latitude: 0, longitude: -90, mirror: 'none' });
    // Tilts within what the camera allows: a second step up stays at 90.
    click(element, 'clip-tilt-up');
    await update();
    expect(orbit()).toEqual([90, -90]);
    const requests = model.requests.length;
    click(element, 'clip-tilt-up');
    await update();
    expect(orbit()).toEqual([90, -90]);
    expect(model.requests).toHaveLength(requests);
    expect(kept('laptop')).toEqual({ latitude: 90, longitude: -90, mirror: 'none' });
    click(element, 'clip-tilt-down');
    click(element, 'clip-tilt-down');
    await update();
    expect(orbit()).toEqual([-90, -90]);
    // Behind: longitude 180, kept as 180 and held by the model as 180.
    click(element, 'clip-behind');
    await update();
    expect(orbit()).toEqual([-90, 180]);
    expect(kept('laptop')).toEqual({ latitude: -90, longitude: 180, mirror: 'none' });
    click(element, 'clip-reset-view');
    await update();
    expect(orbit()).toEqual([0, 0]);
    expect(kept('laptop')).toEqual(VIEWER_DEFAULT);
    // The other clip, of the same camera: its view too; another camera's clip: the defaults.
    click(element, 'clip-turn-right');
    await update();
    await choose(element, 'scramble');
    expect(orbit()).toEqual([0, 90]);
    fixture.componentRef.setInput('attempt', {
      ...ATTEMPT,
      video: [clip('scramble', -2000, null, 'phone-rear'), clip('solve', -1000)],
    });
    await update();
    expect(orbit()).toEqual([0, 0]);
    expect(kept('phone-rear')).toBeNull();
    expect(kept('laptop')).toEqual({ latitude: 0, longitude: 90, mirror: 'none' });
  });

  it('keeps a drag’s orbit for the camera, to a tenth of a degree, without asking the player again (T3.10)', async () => {
    const element = await render();
    const model = cube().experimentalModel;
    const requests = model.requests.length;
    model.drag({ latitude: 12.34, longitude: -20.06 });
    await update();
    expect(kept('laptop')).toEqual({ latitude: 12.3, longitude: -20.1, mirror: 'none' });
    expect(model.requests).toHaveLength(requests);
    expect(orbit()).toEqual([12.34, -20.06]);
    model.drag({ latitude: 40, longitude: 170 });
    model.drag({ latitude: 45.55, longitude: 179.96 });
    await update();
    expect(kept('laptop')).toEqual({ latitude: 45.6, longitude: 180, mirror: 'none' });
    expect(model.requests).toHaveLength(requests);
    // A preset from where the drag left the camera, kept to a tenth of a degree.
    click(element, 'clip-tilt-down');
    await update();
    expect(orbit()).toEqual([-44.4, 180]);
    expect(kept('laptop')).toEqual({ latitude: -44.4, longitude: 180, mirror: 'none' });
  });

  it('opens a clip with the view and the mirror kept for its camera, which the player’s first report does not undo (T3.10)', async () => {
    const choice: ViewerChoice = { latitude: 90, longitude: 180, mirror: 'up-down' };
    const element = await render([], WITH_GYRO, {
      gyro: TURNING,
      viewer: { laptop: choice, 'phone-rear': { latitude: 0, longitude: -90, mirror: 'all' } },
    });
    const model = cube().experimentalModel;
    expect(model.requests).toEqual([{ latitude: 90, longitude: 180 }]);
    expect(orbit()).toEqual([90, 180]);
    expect(mirrorSelect(element).value).toBe('up-down');
    expect(kept('laptop')).toEqual(choice);
    // The orientation in the mirror: at 2.45 s (host time 1450, no lag), 245° about the vertical
    // since the first frame's sample, seen up–down.
    await seek(element, 2.45);
    expectOrientation(
      cube().quaternions.at(-1),
      mirrored(fromAxisAngle(UP, 245), 'up-down'),
      'at 2.45 s, up–down',
    );
    // A clip of another camera: its own choice; the scramble clip of this one: the same choice.
    fixture.componentRef.setInput('attempt', {
      ...WITH_GYRO,
      video: [clip('scramble', -2000, null, 'phone-rear'), clip('solve', -1000)],
    });
    await update();
    await choose(element, 'scramble');
    expect(orbit()).toEqual([0, -90]);
    expect(mirrorSelect(element).value).toBe('all');
    await choose(element, 'solve');
    expect(orbit()).toEqual([90, 180]);
    expect(mirrorSelect(element).value).toBe('up-down');
  });

  it('reflects the orientation in the mirror chosen, kept for the camera; Re-zero and Raw are not kept (T3.10)', async () => {
    const element = await render([], WITH_GYRO, { gyro: TURNING });
    await seek(element, 2.45);
    // At 2.45 s the picture shows host time 1450 (no lag): 245° since the first frame's sample.
    expectOrientation(cube().quaternions.at(-1), fromAxisAngle(UP, 245), 'no mirror');

    const select = mirrorSelect(element);
    select.value = 'left-right';
    select.dispatchEvent(new Event('change'));
    await update();
    expectOrientation(
      cube().quaternions.at(-1),
      mirrored(fromAxisAngle(UP, 245), 'left-right'),
      'left–right',
    );
    expect(kept('laptop')).toEqual({ latitude: 0, longitude: 0, mirror: 'left-right' });
    expect(select.value).toBe('left-right');
    // The mirror applies to the raw samples and after a re-zero too; neither is kept.
    click(element, 'clip-rezero');
    await update();
    expectOrientation(cube().quaternions.at(-1), [0, 0, 0, 1], 're-zeroed');
    await seek(element, 3.45);
    expectOrientation(
      cube().quaternions.at(-1),
      mirrored(fromAxisAngle(UP, 100), 'left-right'),
      're-zeroed, left–right',
    );
    element.querySelector<HTMLInputElement>('[data-testid="clip-raw"]')?.click();
    await update();
    expectOrientation(
      cube().quaternions.at(-1),
      mirrored(toPlayerFrame(fromAxisAngle(WHITE, 50 + 345)), 'left-right'),
      'raw, left–right',
    );
    expect(kept('laptop')).toEqual({ latitude: 0, longitude: 0, mirror: 'left-right' });
    select.value = 'all';
    select.dispatchEvent(new Event('change'));
    await update();
    expectOrientation(
      cube().quaternions.at(-1),
      mirrored(toPlayerFrame(fromAxisAngle(WHITE, 50 + 345)), 'all'),
      'raw, all',
    );
    select.value = 'none';
    select.dispatchEvent(new Event('change'));
    await update();
    expect(kept('laptop')).toEqual(VIEWER_DEFAULT);
    // A value that is no mirror changes nothing.
    select.dispatchEvent(new Event('change'));
    Object.defineProperty(select, 'value', { configurable: true, value: 'sideways' });
    select.dispatchEvent(new Event('change'));
    await update();
    expect(kept('laptop')).toEqual(VIEWER_DEFAULT);
  });

  it('highlights the move the pictures show, and goes to a move clicked', async () => {
    const element = await render();
    expect(current(element)).toEqual([]);

    await seek(element, 3.5);
    expect(video(element).currentTime).toBeCloseTo(3.5, 6);
    expect(current(element)).toEqual(["3.40 s U'"]);

    element.querySelectorAll<HTMLButtonElement>('[data-testid="clip-move"] button')[2].click();
    await update();
    expect(video(element).currentTime).toBeCloseTo(4.4, 6);
    expect(current(element)).toEqual(["4.40 s R'"]);
  });

  it('turns the 3D cube with the pictures: the next move animated, the state rebuilt after a seek or over several moves (T3.8)', async () => {
    const element = await render();
    expect(cube().alg).toBe('');

    await seek(element, 2);
    click(element, 'clip-play');
    // Two moves passed since the last frame: the state at once.
    await pass(element, 1500);
    expect(cube().alg).toBe("F' U'");
    expect(cube().timestamp).toBe('end');
    expect(cube().added).toEqual([]);

    // The next move, as the time passes it: animated.
    await pass(element, 950);
    expect(cube().added).toEqual(["R'"]);
    expect(cube().alg).toBe("F' U'");

    // Paused there: nothing more; a seek back: rebuilt.
    click(element, 'clip-play');
    await update();
    expect(cube().added).toEqual(["R'"]);
    await seek(element, 2.5);
    expect(cube().alg).toBe("F'");
    expect(current(element)).toEqual(["2.40 s F'"]);

    // The scramble's clip: the same cube, from solved, with the scramble's own moves.
    await choose(element, 'scramble');
    expect(FakeTwistyPlayer.instances).toHaveLength(1);
    expect(cube().experimentalSetupAlg).toBe('');
    expect(cube().alg).toBe('');
    await seek(element, 2.25);
    expect(cube().alg).toBe('R U');
  });

  it('runs on animation frames while it plays, until it pauses, the segment changes, or the viewer goes', async () => {
    const element = await render();
    expect(frames.waiting).toBe(0);
    click(element, 'clip-play');
    expect(frames.waiting).toBe(1);
    expect(video(element).paused).toBe(false);
    await pass(element, 2450);
    expect(current(element)).toEqual(["2.40 s F'"]);
    expect(frames.waiting).toBe(1);

    click(element, 'clip-play');
    expect(frames.waiting).toBe(0);
    expect(video(element).paused).toBe(true);

    click(element, 'clip-play');
    expect(frames.waiting).toBe(1);
    await choose(element, 'scramble');
    expect(frames.waiting).toBe(0);
    expect(scrub(element).value).toBe('0');
    expect(current(element)).toEqual([]);

    click(element, 'clip-play');
    expect(frames.waiting).toBe(1);
    fixture.destroy();
    expect(frames.waiting).toBe(0);
  });

  /** The laptop from −1000, the webcam from −1100 with 80 ms of lag at 50 fps, the phone from −400. */
  const RIG: AttemptRecord = {
    ...ATTEMPT,
    video: [
      ...ATTEMPT.video,
      { ...clip('solve', -400, 20, 'phone-rear'), audio: null },
      { ...clip('solve', -1100, 80, 'laptop-2'), audio: null },
    ],
  };
  const RIG_CAMERAS = [camera('laptop'), camera('phone-rear', 'moto g60'), camera('laptop-2')];

  it('shows a tile per camera and plays them by one clock, each at its own time (T6.1)', async () => {
    const element = await render([], RIG, {
      cameras: RIG_CAMERAS,
      dt: { 'laptop-2.solve.frames.json': 20 },
    });
    expect(captions(element)).toEqual([
      'laptop · 1920×1080 · 25.0 fps',
      'laptop-2 · 1920×1080 · 50.0 fps',
      'phone-rear · moto g60 · 1920×1080 · 25.0 fps',
    ]);
    const times = (): number[] =>
      ['laptop', 'laptop-2', 'phone-rear'].map(
        (label) => Math.round(video(element, label).currentTime * 1000) / 1000,
      );
    const paused = (): boolean[] =>
      ['laptop', 'laptop-2', 'phone-rear'].map((label) => video(element, label).paused);
    // The extent: from the webcam's first frame, −1180 in the world, to the phone's last, 5540.
    expect(scrub(element).max).toBe('6.72');
    expect(Array.from(element.querySelectorAll('[data-testid="clip-move"]'), moveText)[0]).toBe(
      "2.58 s F'",
    );
    expect(times()).toEqual([0, 0, 0]);

    // The world at 1400, the first move: each clip where it shows it.
    element.querySelector<HTMLButtonElement>('[data-testid="clip-move"] button')?.click();
    await update();
    expect(times()).toEqual([2.4, 2.58, 1.82]);
    expect(cube().alg).toBe("F'");

    // Played from the start: the clips not begun wait on their first frame.
    await seek(element, 0);
    click(element, 'clip-play');
    expect(paused()).toEqual([true, false, true]);
    await pass(element, 300);
    expect(paused()).toEqual([false, false, true]);
    expect(times()).toEqual([0, 0.3, 0]);
    // The laptop's begins late, and is seeked to its place.
    await pass(element, 20);
    expect(times()).toEqual([0.14, 0.32, 0]);
    await pass(element, 680);
    expect(paused()).toEqual([false, false, false]);
    expect(times()).toEqual([0.82, 1, 0.24]);

    // A clip behind by more than half a frame of its own rate is seeked, the others are not.
    const behind = (label: string, seconds: number): void => {
      fakeVideo(video(element, label)).time -= seconds;
    };
    behind('laptop', 0.015);
    behind('laptop-2', 0.015);
    const seeks = (label: string): number => fakeVideo(video(element, label)).seeks.length;
    const before = [seeks('laptop'), seeks('laptop-2')];
    await pass(element, 100);
    expect(times()).toEqual([0.905, 1.1, 0.34]);
    expect([seeks('laptop'), seeks('laptop-2')]).toEqual([before[0], before[1] + 1]);

    // A seek that landed late is caught up by the rate, not by another seek; then the speed again.
    behind('laptop-2', 0.09);
    await pass(element, 0);
    expect(seeks('laptop-2')).toBe(before[1] + 1);
    expect(video(element, 'laptop-2').playbackRate).toBe(1.2);
    await pass(element, 450);
    expect(video(element, 'laptop-2').playbackRate).toBe(1);
    expect(times()[1]).toBe(1.55);
    // Still away after that: seeked again.
    behind('laptop-2', 0.09);
    await pass(element, 1200);
    expect(seeks('laptop-2')).toBe(before[1] + 2);

    // To the end: the webcam's clip ended before; all stand on the last frames, paused.
    await pass(element, 60_000);
    expect(times()).toEqual([5.96, 2.98, 5.96]);
    expect(paused()).toEqual([true, true, true]);
    expect(frames.waiting).toBe(0);
    expect(element.querySelector('[data-testid="clip-play"]')?.textContent.trim()).toBe('Play');
    // Play again: from the start.
    click(element, 'clip-play');
    expect(times()).toEqual([0, 0, 0]);
  });

  it('starts its clock with the videos: it follows them as they begin, then leads', async () => {
    const element = await render();
    click(element, 'clip-play');
    // The video begins 70 ms after it is asked to: the grid is where it is, and seeks nothing.
    fakeVideo(video(element)).time = -0.07;
    await pass(element, 100);
    expect(Number(scrub(element).value)).toBeCloseTo(0.03, 6);
    await pass(element, 200);
    expect(Number(scrub(element).value)).toBeCloseTo(0.23, 6);
    await pass(element, 100);
    expect(Number(scrub(element).value)).toBeCloseTo(0.33, 6);
    expect(fakeVideo(video(element)).seeks).toEqual([]);
  });

  it('plays at the speed chosen, the videos too', async () => {
    const element = await render();
    click(element, 'clip-play');
    await pass(element, 1000);
    element.querySelector<HTMLButtonElement>('[data-speed="0.25"]')?.click();
    await update();
    expect(video(element).playbackRate).toBe(0.25);
    await pass(element, 1000);
    expect(Number(scrub(element).value)).toBeCloseTo(1.25, 6);
    expect(
      Array.from(element.querySelectorAll('[data-testid="clip-speed"]'), (button) => [
        button.textContent.trim(),
        button.getAttribute('aria-pressed'),
      ]),
    ).toEqual([
      ['0.25×', 'true'],
      ['0.5×', 'false'],
      ['1×', 'false'],
    ]);
  });

  it('steps by a frame of the fastest tile, paused', async () => {
    const element = await render([], RIG, {
      cameras: RIG_CAMERAS,
      dt: { 'laptop-2.solve.frames.json': 20 },
    });
    click(element, 'clip-play');
    click(element, 'clip-step-forward');
    await update();
    expect(frames.waiting).toBe(0);
    expect(video(element, 'laptop-2').currentTime).toBeCloseTo(0.021, 6);
    click(element, 'clip-step-forward');
    expect(video(element, 'laptop-2').currentTime).toBeCloseTo(0.041, 6);
    click(element, 'clip-step-back');
    expect(video(element, 'laptop-2').currentTime).toBeCloseTo(0.021, 6);
  });

  it('says a 120 fps phone’s rate on its tile, and steps by its frames (N3)', async () => {
    const native: AttemptRecord = {
      ...RIG,
      video: RIG.video.map((c) =>
        c.camera === 'phone-rear' && c.segment === 'solve'
          ? { ...c, codec: 'hvc1.1.6.L123.b0', fpsNominal: 120, syncResidualMs: -40 }
          : c,
      ),
    };
    const element = await render([], native, {
      cameras: RIG_CAMERAS,
      dt: { 'laptop-2.solve.frames.json': 20, 'phone-rear.solve.frames.json': 8.3 },
    });
    expect(captions(element)[2]).toBe('phone-rear · moto g60 · 1920×1080 · 120.5 fps');
    // The world at 0, 360 ms into the phone's clip: the next steps are 8.3 ms apart.
    const at = (): number => video(element, 'phone-rear').currentTime * 1000;
    await seek(element, 1.18);
    click(element, 'clip-step-forward');
    const first = at();
    click(element, 'clip-step-forward');
    expect(at() - first).toBeCloseTo(8.3, 6);
    click(element, 'clip-step-back');
    expect(at()).toBeCloseTo(first, 6);
  });

  it('plays the sound of one tile, the host’s by default, of the clips that have one', async () => {
    const withPhone: AttemptRecord = {
      ...RIG,
      video: RIG.video.map((c) => (c.camera === 'phone-rear' ? { ...c, audio: 'opus' } : c)),
    };
    const element = await render([], withPhone, { cameras: RIG_CAMERAS });
    const muted = (): boolean[] =>
      ['laptop', 'laptop-2', 'phone-rear'].map((label) => video(element, label).muted);
    const select = element.querySelector<HTMLSelectElement>('[data-testid="clip-sound"]');
    if (select === null) {
      throw new Error('No sound select.');
    }
    expect(Array.from(select.options, (option) => option.text.trim())).toEqual([
      'none',
      'laptop',
      'phone-rear · moto g60',
    ]);
    expect(select.value).toBe('laptop');
    expect(muted()).toEqual([false, true, true]);
    for (const [value, expected] of [
      ['phone-rear', [true, true, false]],
      ['', [true, true, true]],
    ] as const) {
      select.value = value;
      select.dispatchEvent(new Event('change'));
      await update();
      expect(muted()).toEqual(expected);
    }
  });

  it('holds the sound of the tile heard back until its picture: by the camera’s lag and the sound’s lead, longer at a slower speed (T6.2)', async () => {
    FakeAudioContext.instances.length = 0;
    const early: AttemptRecord = {
      ...ATTEMPT,
      video: [
        clip('scramble', -2000),
        { ...clip('solve', -1000, 54), audioLagMs: -896, audioLagZ: 6.5 },
      ],
    };
    const element = await render([], early, { audio: true });
    const context = FakeAudioContext.instances[0];
    // Silent until the browser lets the audio run: it would play ahead of its picture.
    expect(video(element).muted).toBe(true);
    expect(context.sources).toEqual([]);
    context.run();
    await update();
    expect(video(element).muted).toBe(false);
    expect(context.sources).toEqual([video(element)]);
    expect(context.heardAfter(video(element))).toBeNull();

    // The bar dragged while it stands makes nothing.
    await seek(element, 1);
    await seek(element, 0);
    expect(context.delays).toEqual([]);
    click(element, 'clip-play');
    await update();
    expect(context.heardAfter(video(element))).toBeCloseTo(0.95, 9);
    // Paused: nothing is on its way any more, nor taken in.
    click(element, 'clip-play');
    await update();
    expect(context.heardAfter(video(element))).toBeNull();
    element.querySelector<HTMLButtonElement>('[data-speed="0.25"]')?.click();
    await update();
    click(element, 'clip-play');
    await update();
    expect(context.heardAfter(video(element))).toBeCloseTo(3.8, 9);
    // "none": what was on its way is not heard.
    const select = element.querySelector<HTMLSelectElement>('[data-testid="clip-sound"]');
    if (select === null) {
      throw new Error('No sound select.');
    }
    select.value = '';
    select.dispatchEvent(new Event('change'));
    await update();
    expect(context.heardAfter(video(element))).toBeNull();
    expect(context.sources).toHaveLength(1);

    fixture.destroy();
    expect(context.state).toBe('closed');
  });

  it('plays the sound with its element when it need not wait, or the browser has no Web Audio (T6.2)', async () => {
    FakeAudioContext.instances.length = 0;
    const element = await render([], ATTEMPT, { audio: true });
    expect(FakeAudioContext.instances).toEqual([]);
    expect(video(element).muted).toBe(false);
    TestBed.resetTestingModule();

    const lagging: AttemptRecord = { ...ATTEMPT, video: [clip('solve', -1000, 54)] };
    expect(video(await render([], lagging)).muted).toBe(false);
  });

  it('says a sound more than 2 s early on its tile, and does not play it (T6.2)', async () => {
    const early: AttemptRecord = {
      ...ATTEMPT,
      video: [{ ...clip('solve', -1000, 54), audioLagMs: -2310, audioLagZ: 6 }],
    };
    const element = await render([], early, { audio: true });
    expect(captions(element)[0]).toMatch(/· sound 2\.3 s early$/);
    expect(video(element).muted).toBe(true);
  });

  it('takes Space, comma and full stop while no control has the focus', async () => {
    const element = await render();
    document.body.append(element);
    const dialog = element.querySelector('dialog');
    // The dialog itself has the focus when it opens; attached here again, it takes it again.
    dialog?.focus();
    expect(document.activeElement).toBe(dialog);
    expect(press(' ').defaultPrevented).toBe(true);
    expect(video(element).paused).toBe(false);
    press(' ');
    expect(video(element).paused).toBe(true);
    press('.');
    expect(video(element).currentTime).toBeCloseTo(0.041, 6);
    press(',');
    expect(video(element).currentTime).toBe(0);
    expect(press('x').defaultPrevented).toBe(false);

    // A press of a button with the mouse leaves the focus with the dialog; a control reached with
    // Tab has the key for itself.
    const play = element.querySelector<HTMLButtonElement>('[data-testid="clip-play"]');
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    play?.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(dialog);
    play?.focus();
    expect(press(' ').defaultPrevented).toBe(false);
    expect(video(element).paused).toBe(true);
    element.remove();
  });

  it('shows a tile on the whole screen on a double click', async () => {
    const element = await render();
    const player = video(element);
    const request = vi.fn(() => Promise.resolve());
    Object.defineProperty(player, 'requestFullscreen', { configurable: true, value: request });
    player.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(request).toHaveBeenCalledOnce();
  });

  it('plays the other tiles when one cannot be read, one cannot be played and one is in the cloud', async () => {
    const element = await render(
      ['laptop-2.solve.mp4', 'phone-rear.solve.frames.json'],
      {
        ...RIG,
        video: [...RIG.video, { ...clip('solve', -1000, null, 'phone-front'), local: false }],
      },
      { cameras: [...RIG_CAMERAS, camera('phone-front', null)] },
    );
    const tile = (label: string): string =>
      element
        .querySelector(`[data-testid="clip-tile"][data-camera="${label}"]`)
        ?.textContent.replace(/\s+/g, ' ')
        .trim() ?? '';
    expect(tile('laptop-2')).toMatch(
      /^The clip could not be read: A requested file was not found\./,
    );
    expect(tile('phone-front')).toMatch(/^In the cloud: .* phone-front · 1920×1080 · 25\.0 fps$/);
    // Without its frames file, no rate is said, and it plays by the record's.
    expect(tile('phone-rear')).toBe('phone-rear · moto g60 · 1920×1080');
    video(element, 'phone-rear').dispatchEvent(new Event('error'));
    await update();
    expect(tile('phone-rear')).toMatch(/^The clip could not be played: /);
    expect(revoked).toHaveLength(1);
    click(element, 'clip-play');
    await pass(element, 0);
    await pass(element, 300);
    expect(video(element).paused).toBe(false);
  });

  it('tilts the 3D cube as the gyro file says, relative to the clip’s first sample, the camera’s lag applied (T3.8)', async () => {
    const lagging: AttemptRecord = {
      ...WITH_GYRO,
      video: [clip('scramble', -2000), clip('solve', -1000, 50)],
    };
    const element = await render([], lagging, { gyro: TURNING });
    expect(reads.filter((name) => name.endsWith('gyro.json'))).toHaveLength(1);
    expect(orientationLine(element)).toBe('Orientation from the gyroscope, zeroed at 0.00 s.');
    expect(element.querySelector('[data-testid="clip-rezero"]')).not.toBeNull();
    expect(element.querySelector('[data-testid="clip-raw"]')).not.toBeNull();
    // The first frame shows the world 50 ms before −1000: before the file, so its first sample,
    // which is the reference: upright.
    expectOrientation(cube().quaternions.at(-1), [0, 0, 0, 1], 'at the first frame');
    const renders = cube().renders;

    // At 2.45 s the picture shows host time 1400: 240° since the reference, about the white axis,
    // which is cubing.js's Y.
    await seek(element, 2.45);
    expectOrientation(cube().quaternions.at(-1), fromAxisAngle(UP, 240), 'at 2.45 s');
    expect(cube().renders).toBe(renders + 1);

    // Half-way between two samples: the slerp; the same time again: no render.
    await seek(element, 2.5);
    expectOrientation(cube().quaternions.at(-1), fromAxisAngle(UP, 245), 'at 2.5 s');
    expect(cube().renders).toBe(renders + 2);
    await seek(element, 2.5);
    expect(cube().renders).toBe(renders + 2);

    // Re-zero: the orientation now is upright, and the line says where.
    element.querySelector<HTMLButtonElement>('[data-testid="clip-rezero"]')?.click();
    await update();
    expectOrientation(cube().quaternions.at(-1), [0, 0, 0, 1], 'after Re-zero');
    expect(orientationLine(element)).toBe('Orientation from the gyroscope, zeroed at 2.50 s.');
    await seek(element, 3.5);
    expectOrientation(cube().quaternions.at(-1), fromAxisAngle(UP, 100), 'at 3.5 s, re-zeroed');

    // Raw: the sample as recorded, in cubing.js's frame, its yaw included.
    const raw = element.querySelector<HTMLInputElement>('[data-testid="clip-raw"]');
    expect(raw?.checked).toBe(false);
    raw?.click();
    await update();
    expect(raw?.checked).toBe(true);
    expectOrientation(
      cube().quaternions.at(-1),
      toPlayerFrame(fromAxisAngle(WHITE, 50 + 345)),
      'raw at 3.5 s',
    );
    expect(orientationLine(element)).toBe(
      'Orientation from the gyroscope, as recorded (its yaw is arbitrary).',
    );
    expect(element.querySelector<HTMLButtonElement>('[data-testid="clip-rezero"]')?.disabled).toBe(
      true,
    );
    raw?.click();
    await update();
    expectOrientation(cube().quaternions.at(-1), fromAxisAngle(UP, 100), 'relative again');

    // The scramble clip: its own reference, the sample at its first frame (−2000, before the file:
    // the first sample).
    await choose(element, 'scramble');
    expect(orientationLine(element)).toBe('Orientation from the gyroscope, zeroed at 0.00 s.');
    expectOrientation(cube().quaternions.at(-1), [0, 0, 0, 1], 'the scramble clip');
    expect(reads.filter((name) => name.endsWith('gyro.json'))).toHaveLength(1);
  });

  it('knows nothing before a truncated file’s first sample, and says so', async () => {
    const truncated: AttemptRecord = {
      ...ATTEMPT,
      gyro: { ...GYRO_SUMMARY, truncatedStart: true },
    };
    const element = await render([], truncated, {
      gyro: gyroFile((hostMs) => (hostMs + 1000) / 10, true),
    });
    expect(orientationLine(element)).toBe(
      'Orientation from the gyroscope, zeroed at 0.00 s. Not recorded before 0.00 s.',
    );
    await seek(element, 1);
    expectOrientation(cube().quaternions.at(-1), fromAxisAngle(UP, 100), 'at 1 s');

    // Before the first sample (the clip begins 1 s before it, in the lagged file): upright.
    const earlier: AttemptRecord = {
      ...truncated,
      video: [clip('scramble', -2000), clip('solve', -2000)],
    };
    fixture.componentRef.setInput('attempt', earlier);
    await update();
    expect(orientationLine(element)).toBe(
      'Orientation from the gyroscope, zeroed at 0.00 s. Not recorded before 1.00 s.',
    );
    await load();
    await seek(element, 0.5);
    expectOrientation(cube().quaternions.at(-1), [0, 0, 0, 1], 'before the first sample');
    await seek(element, 2);
    expectOrientation(cube().quaternions.at(-1), fromAxisAngle(UP, 100), 'at 2 s');
  });

  it('says in one line when the gyro file cannot be read, and the cube still turns', async () => {
    const element = await render(['gyro.json'], WITH_GYRO);
    expect(orientationLine(element)).toBe(
      'The orientation could not be read: A requested file was not found.',
    );
    expect(
      element.querySelector('[data-testid="clip-orientation"]')?.classList.contains('error'),
    ).toBe(true);
    expect(element.querySelector('[data-testid="clip-rezero"]')).toBeNull();
    await seek(element, 2.5);
    expect(cube().alg).toBe("F'");
  });

  it('says in one line when the gyro file is not one', async () => {
    const element = await render([], WITH_GYRO, {
      gyro: { ...TURNING, q: TURNING.q.slice(0, 7) },
    });
    expect(orientationLine(element)).toMatch(/^The orientation could not be read: .*q.* 7/);
    expect(element.querySelector('[data-testid="clip-rezero"]')).toBeNull();
  });

  it('shows the moves list without the 3D cube when cubing.js cannot load', async () => {
    const element = await render([], ATTEMPT, { picture: false });
    expect(element.querySelector('[data-testid="clip-cube-player"]')).toBeNull();
    expect(element.querySelector('[data-testid="clip-cube-error"]')?.textContent.trim()).toBe(
      'No 3D cube: Failed to fetch dynamically imported module',
    );
    expect(element.querySelectorAll('[data-testid="clip-move"]')).toHaveLength(3);
  });

  it('shows the other segment when chosen, letting go of the first one’s URLs', async () => {
    const element = await render();
    await choose(element, 'scramble');

    expect(mp4s().at(-1)).toBe(`${SESSION_A}/3/laptop.scramble.mp4`);
    expect(revoked).toEqual(['blob:0:video/mp4']);
    expect(video(element).getAttribute('src')).toBe('blob:1:video/mp4');
    expect(current(element)).toEqual([]);
    expect(element.querySelectorAll('[data-testid="clip-move"]')).toHaveLength(3);

    fixture.destroy();
    expect(revoked).toEqual(['blob:0:video/mp4', 'blob:1:video/mp4']);
  });

  it('marks a clip that begins later than asked, its start older than the buffer', async () => {
    const element = await render([], {
      ...ATTEMPT,
      video: [{ ...clip('scramble', -2000), truncatedStart: true }, clip('solve', -1000)],
    });
    expect(captions(element)).toEqual(['laptop · 1920×1080 · 25.0 fps']);
    await choose(element, 'scramble');
    expect(captions(element)).toEqual(['laptop · 1920×1080 · 25.0 fps · late']);
    expect(element.querySelector('[data-testid="clip-facts"]')?.getAttribute('title')).toBe(
      'laptop.scramble.mp4: 150 frames, 1.2 MB, vp09.00.40.08, opus. It begins later ' +
        'than asked: its start was older than the 90 s kept in memory.',
    );
  });

  it('keeps two buttons for an attempt with a phone’s clips, and says how many clips Download gives (T4.4)', async () => {
    const phones = [
      clip('scramble', -2100, null, 'phone-rear'),
      clip('solve', -1100, null, 'phone-rear'),
    ];
    const element = await render([], { ...ATTEMPT, video: [...ATTEMPT.video, ...phones] });
    expect(element.querySelectorAll('[data-testid="clip-segment"]')).toHaveLength(2);
    await choose(element, 'scramble');
    expect(mp4s().slice(-2)).toEqual([
      `${SESSION_A}/3/laptop.scramble.mp4`,
      `${SESSION_A}/3/phone-rear.scramble.mp4`,
    ]);
    expect(element.querySelector('.actions .muted')?.textContent.trim()).toBe(
      'all 4 clips, their frame times and attempt.json',
    );
    fixture.componentRef.setInput('attempt', {
      ...ATTEMPT,
      video: [...ATTEMPT.video.map((c) => ({ ...c, local: false })), ...phones],
    });
    await update();
    expect(element.querySelector('.actions .muted')?.textContent.trim()).toBe(
      'the 2 clips on this device, the frame times and attempt.json',
    );
  });

  it('downloads both clips, their frame times and attempt.json, named after the attempt', async () => {
    const element = await render();
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });

    element.querySelector<HTMLButtonElement>('[data-testid="clip-download"]')?.click();
    await update();

    const prefix = `cubetrace-session-${SESSION_A}-attempt-0003-`;
    expect(names).toEqual([
      `${prefix}laptop.scramble.mp4`,
      `${prefix}laptop.scramble.frames.json`,
      `${prefix}laptop.solve.mp4`,
      `${prefix}laptop.solve.frames.json`,
      `${prefix}attempt.json`,
    ]);
    expect(element.querySelector('[data-testid="clip-download-error"]')).toBeNull();
  });

  it('downloads the gyro file with the rest when the attempt has one, and says so (T3.7)', async () => {
    const withGyro: AttemptRecord = {
      ...ATTEMPT,
      gyro: {
        file: 'gyro.json',
        samples: 240,
        fromHostMs: -2000,
        toHostMs: 2780,
        rateHz: 50,
        truncatedStart: false,
      },
    };
    const element = await render([], withGyro, { gyro: TURNING });
    expect(element.textContent).toContain(
      'both clips, their frame times, the gyroscope and attempt.json',
    );
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    element.querySelector<HTMLButtonElement>('[data-testid="clip-download"]')?.click();
    await update();
    const prefix = `cubetrace-session-${SESSION_A}-attempt-0003-`;
    expect(names).toEqual([
      `${prefix}laptop.scramble.mp4`,
      `${prefix}laptop.scramble.frames.json`,
      `${prefix}laptop.solve.mp4`,
      `${prefix}laptop.solve.frames.json`,
      `${prefix}gyro.json`,
      `${prefix}attempt.json`,
    ]);
    expect(reads.at(-1)).toBe(`${SESSION_A}/3/gyro.json`);
  });

  it('says a clip deleted once uploaded is in the cloud, in place of its video, and downloads what is here', async () => {
    const solveGone: AttemptRecord = {
      ...ATTEMPT,
      video: [clip('scramble', -2000), { ...clip('solve', -1000), local: false }],
    };
    const element = await render([], solveGone);
    expect(mp4s()).toEqual([]);
    expect(element.querySelector('video')).toBeNull();
    expect(element.querySelector('[data-testid="clip-cloud"]')?.textContent).toContain(
      'In the cloud: this clip was deleted from this device once its upload was confirmed',
    );
    // No 3D cube for a clip that is not here (T3.8).
    expect(element.querySelector('[data-testid="clip-cube"]')).toBeNull();
    expect(element.querySelector('[data-testid="clip-mirror"]')).toBeNull();
    expect(element.querySelector('[data-testid="clip-transport"]')).toBeNull();
    // Its moves are still listed, by their time into the clip.
    expect(element.querySelectorAll('[data-testid="clip-move"]')).toHaveLength(3);
    expect(element.querySelector('.actions .muted')?.textContent.trim()).toBe(
      'the clip on this device, the frame times and attempt.json',
    );

    // The scramble's clip is here: it plays, with its cube.
    await choose(element, 'scramble');
    expect(mp4s()).toEqual([`${SESSION_A}/3/laptop.scramble.mp4`]);
    expect(video(element).getAttribute('src')).toBe('blob:0:video/mp4');
    expect(element.querySelector('.player [data-testid="clip-cube"]')).not.toBeNull();
    expect(element.querySelector('[data-testid="clip-mirror"]')).not.toBeNull();

    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    element.querySelector<HTMLButtonElement>('[data-testid="clip-download"]')?.click();
    await update();
    const prefix = `cubetrace-session-${SESSION_A}-attempt-0003-`;
    expect(names).toEqual([
      `${prefix}laptop.scramble.mp4`,
      `${prefix}laptop.scramble.frames.json`,
      `${prefix}laptop.solve.frames.json`,
      `${prefix}attempt.json`,
    ]);

    fixture.componentRef.setInput('attempt', {
      ...solveGone,
      video: solveGone.video.map((c) => ({ ...c, local: false })),
    });
    await update();
    expect(element.querySelector('.actions .muted')?.textContent.trim()).toBe(
      'the frame times and attempt.json (the clips are in the cloud)',
    );
  });

  it('says so when a file cannot be read, and closes', async () => {
    const element = await render(['laptop.solve.mp4', 'laptop.scramble.frames.json']);
    expect(element.querySelector('[data-testid="clip-error"]')?.textContent.trim()).toBe(
      'The clip could not be read: A requested file was not found.',
    );
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    element.querySelector<HTMLButtonElement>('[data-testid="clip-download"]')?.click();
    await update();
    expect(element.querySelector('[data-testid="clip-download-error"]')?.textContent.trim()).toBe(
      'The files could not be downloaded: A requested file was not found.',
    );

    element.querySelector<HTMLButtonElement>('button[aria-label="Close"]')?.click();
    await update();
    expect(TestBed.inject(ClipViewing).index()).toBeNull();
  });
});
