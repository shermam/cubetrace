// The protocol's examples (docs/RTC.md §1): a message of every type and the frames a reader refuses,
// which protocol.test.ts holds this package to and `npm run fixtures` exports into
// packages/rtc/fixtures/, where the native camera's codec (android/, docs/PLAN.md N2b) is held to the
// same. Tests alone import this file, so it is not in the bundle.
import type { CameraControls } from '@cubetrace/capture';
import type { CameraInfo } from '@cubetrace/core';

import {
  MAX_CLIP_MOTION_FRAMES,
  MAX_CONTROLS_MESSAGE,
  PROTOCOL_VERSION,
  type Message,
} from './protocol';

/** The phone's rear camera as its own session.json would describe it. */
const CAMERA: CameraInfo = {
  label: 'phone-rear',
  local: true,
  facing: 'environment',
  deviceLabel: 'camera2 0, facing back',
  settings: { width: 1920, height: 1080, frameRate: 30 },
  capabilities: { width: { min: 1, max: 4000 } },
  constraints: { facingMode: { ideal: 'environment' } },
  crop: null,
  mode: 'full',
  microphone: null,
};

/** The ThinkPhone's rear camera's controls, as `controlsOf` reads its probe (docs/devices/). */
export const REAR_CONTROLS: CameraControls = {
  exposureModes: ['continuous', 'manual'],
  exposureTime: { min: 0.832, max: 2880, step: 0.1 },
  iso: { min: 100, max: 1594, step: 1 },
  focusModes: ['continuous', 'single-shot', 'manual'],
  focusDistance: { min: 0.10000000149011612, max: 8.156450271606445, step: 0.009999999776482582 },
  whiteBalanceModes: ['continuous', 'manual'],
  colorTemperature: { min: 2850, max: 7000, step: 50 },
  zoom: { min: 1, max: 8, step: 0.1 },
  torch: true,
};

/** The native camera's (android/): its Lock as a manual focus, and its two capture modes (N4). */
const NATIVE_CONTROLS: CameraControls = {
  exposureModes: ['continuous'],
  exposureTime: null,
  iso: null,
  focusModes: ['continuous', 'manual'],
  focusDistance: null,
  whiteBalanceModes: ['continuous'],
  colorTemperature: null,
  zoom: null,
  torch: false,
  modes: [
    { id: '1080p120', width: 1920, height: 1080, fps: 120 },
    { id: '720p240', width: 1280, height: 720, fps: 240 },
  ],
};

/** The MacBook's FaceTime camera: no control at all. */
const NO_CONTROLS: CameraControls = {
  exposureModes: [],
  exposureTime: null,
  iso: null,
  focusModes: [],
  focusDistance: null,
  whiteBalanceModes: [],
  colorTemperature: null,
  zoom: null,
  torch: false,
};

/** A `controls` message of the phone's rear camera, its focus gone manual by itself. */
const CONTROLS = JSON.stringify({
  type: 'controls',
  controls: REAR_CONTROLS,
  values: { focusMode: 'manual', focusDistance: 0.35, zoom: 1, torch: false },
  applied: { exposureMode: 'continuous', focusMode: 'continuous', whiteBalanceMode: 'continuous' },
  drift: [{ name: 'focusMode', expected: 'continuous', actual: 'manual' }],
  remoteMs: 1_790_000_003_000,
});

/** {@link CONTROLS} with `change` made to it (a field set, or removed when undefined). */
export function controlsWith(change: Record<string, unknown>): string {
  return JSON.stringify({ ...(JSON.parse(CONTROLS) as Record<string, unknown>), ...change });
}

/** One message of every type, as each side would send it. */
export const MESSAGES: readonly Message[] = [
  {
    type: 'hello',
    v: PROTOCOL_VERSION,
    role: 'camera',
    device: {
      label: 'moto g60',
      platform: 'Android',
      id: '6f1c2b3a-9d4e-4f5a-8b6c-7d8e9f0a1b2c',
      model: 'moto g60',
    },
    app: { version: '0.4.0', commit: 'abc1234' },
    camera: CAMERA,
  },
  {
    type: 'hello',
    v: PROTOCOL_VERSION,
    role: 'host',
    device: {
      label: 'office-mbp',
      platform: 'macOS',
      id: '0a1b2c3d-4e5f-4a6b-9c8d-7e6f5a4b3c2d',
      model: null,
    },
    app: { version: '0.4.0', commit: 'abc1234' },
    camera: null,
  },
  {
    type: 'hello',
    v: PROTOCOL_VERSION,
    role: 'camera',
    device: { label: 'Android phone', platform: 'Android', id: null, model: null },
    app: { version: '0.4.0', commit: 'abc1234' },
    camera: CAMERA,
  },
  {
    // The native camera (android/, N2b): its clock counts from the phone's boot, its session is 120 fps.
    type: 'hello',
    v: PROTOCOL_VERSION,
    role: 'camera',
    device: {
      label: 'moto g(60)',
      platform: 'android-native',
      id: '6f1c2b3a-9d4e-4f5a-8b6c-7d8e9f0a1b2c',
      model: 'motorola moto g(60)',
    },
    app: { version: '0.5.0', commit: 'abc1234' },
    camera: { ...CAMERA, settings: { width: 1920, height: 1080, frameRate: 120 } },
  },
  { type: 'ping', t1: 1_790_000_000_123.5 },
  { type: 'pong', t1: 1_790_000_000_123.5, t2: 1_790_000_003_000.25, t3: 1_790_000_003_001 },
  { type: 'clock', converged: true, offsetMs: -3127.4, rttMs: 9.6 },
  { type: 'clock', converged: false, offsetMs: 0, rttMs: 0 },
  {
    type: 'state',
    remoteMs: 1_790_000_003_000,
    recording: true,
    framing: { x: 100, y: 200, w: 800, h: 600 },
    frame: { width: 1920, height: 1080 },
    fps: 29.97,
    sharpness: 41.2,
    battery: { level: 0.83, charging: true },
    thermal: 'ok',
    batteryCelsius: null,
    pressure: 'fair',
    pressureSource: 'thermals',
    pendingClips: 2,
    latencyMs: 3.2,
  },
  {
    type: 'state',
    remoteMs: 1_790_000_003_000,
    recording: true,
    framing: null,
    frame: { width: 1080, height: 1920 },
    fps: 30,
    sharpness: 12.5,
    battery: { level: 0.09, charging: false },
    thermal: 'throttled',
    batteryCelsius: 54.8,
    pressure: 'critical',
    pressureSource: 'cpu',
    pendingClips: 0,
    latencyMs: 0,
  },
  {
    type: 'state',
    remoteMs: 1_790_000_003_000,
    recording: false,
    framing: null,
    frame: null,
    fps: null,
    sharpness: null,
    battery: null,
    thermal: null,
    batteryCelsius: null,
    pressure: null,
    pressureSource: null,
    pendingClips: 0,
    latencyMs: null,
  },
  {
    type: 'thumbnail',
    remoteMs: 1_790_000_003_000.75,
    width: 320,
    height: 180,
    jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]),
  },
  {
    type: 'cut',
    attempt: 17,
    scrambleShown: 1_790_000_002_500.5,
    segment: 'solve',
    fromRemoteMs: 1_790_000_010_000,
    toRemoteMs: 1_790_000_025_500.5,
    reason: 'ended',
    camera: 'phone-rear',
  },
  {
    type: 'cut-done',
    attempt: 17,
    scrambleShown: 1_790_000_002_500.5,
    segment: 'solve',
    files: [
      { name: 'phone-rear.solve.frames.json', bytes: 2_210, kind: 'frames' },
      { name: 'phone-rear.solve.mp4', bytes: 23_734_012, kind: 'mp4' },
    ],
    clip: {
      codec: 'avc1.640028',
      audio: 'mp4a.40.2',
      width: 1080,
      height: 1920,
      fpsNominal: 30,
      frames: 548,
      crop: { x: 120, y: 480, w: 840, h: 960 },
      truncatedStart: false,
      lateMs: 0,
      bufferSeconds: 90,
      audioMissing: null,
      captureLatencyMs: { p50: 4.1, p95: 9.8, basis: 'timestamp' },
      encodeLatencyMs: { p50: 21.5, p95: 30.2 },
      motion: { atMs: [33.3, 66.7, 100], changed: [0, 0.004123, 0.25] },
    },
  },
  {
    type: 'cut-done',
    attempt: 3,
    scrambleShown: 1_789_999_000_000,
    segment: 'scramble',
    files: [{ name: 'phone-2-rear.scramble.frames.json', bytes: 940, kind: 'frames' }],
    clip: {
      codec: 'vp09.00.40.08',
      audio: null,
      width: 640,
      height: 480,
      fpsNominal: 29.97,
      frames: 1,
      crop: null,
      truncatedStart: true,
      lateMs: 2100.5,
      bufferSeconds: 12.4,
      audioMissing: 'no audio data from the microphone',
      captureLatencyMs: null,
      encodeLatencyMs: null,
      motion: null,
    },
  },
  {
    type: 'cut-done',
    attempt: 18,
    scrambleShown: 1_790_000_002_500.5,
    segment: 'solve',
    files: [
      { name: 'phone-rear-2.solve.frames.json', bytes: 9_120, kind: 'frames' },
      { name: 'phone-rear-2.solve.mp4', bytes: 27_734_012, kind: 'mp4' },
    ],
    clip: {
      codec: 'hvc1.1.6.L153.90',
      audio: null,
      width: 1920,
      height: 1080,
      fpsNominal: 120,
      frames: 2210,
      crop: null,
      truncatedStart: false,
      lateMs: 0,
      bufferSeconds: 180.4,
      audioMissing: null,
      captureLatencyMs: { p50: 41.2, p95: 48.9, basis: 'capture-time' },
      encodeLatencyMs: { p50: 33.5, p95: 45.2 },
      motion: { atMs: [0, 33.3, 66.7], changed: [0, 0.004774, 0.25] },
    },
  },
  {
    type: 'clip-ack',
    attempt: 17,
    scrambleShown: 1_790_000_002_500.5,
    segment: 'solve',
    stored: true,
    reason: '',
  },
  {
    type: 'clip-ack',
    attempt: 3,
    scrambleShown: 1_789_999_000_000,
    segment: 'scramble',
    stored: false,
    reason: 'the attempt is gone',
  },
  { type: 'label', camera: 'phone-rear-2' },
  {
    type: 'cut-failed',
    attempt: 17,
    scrambleShown: 1_790_000_002_500.5,
    segment: 'scramble',
    reason: 'the window is older than the buffer',
  },
  {
    type: 'file-begin',
    id: 3,
    name: 'phone-rear.solve.mp4',
    bytes: 23_734_012,
    kind: 'mp4',
    attempt: 17,
    segment: 'solve',
  },
  {
    type: 'file-begin',
    id: 4,
    name: 'notes.txt',
    bytes: 0,
    kind: 'frames',
    attempt: null,
    segment: null,
  },
  { type: 'file-chunk', id: 3, offset: 5 * 2 ** 32 + 65_536, bytes: new Uint8Array([9, 8, 7]) },
  { type: 'file-chunk', id: 0xffffffff, offset: 0, bytes: new Uint8Array(0) },
  { type: 'file-ack', id: 3, offset: 1_048_576, done: false },
  { type: 'file-ack', id: 3, offset: 23_734_012, done: true },
  { type: 'file-done', id: 3, crc32: 0xcbf43926 },
  { type: 'file-resume', id: 3, offset: 12_582_912 },
  { type: 'file-abort', id: 3, reason: 'the checksum did not match 3 times' },
  { type: 'leave', reason: 'Leave pressed' },
  { type: 'sync-start', id: 3 },
  { type: 'sync-stop', id: 3 },
  {
    type: 'sync-motion',
    id: 3,
    frames: [
      {
        timestampUs: 5_305_665_091,
        arrivalMs: 1_790_000_003_000.25,
        receivedMs: 1_790_000_003_002.5,
        mean: 1.7,
        changed: 0.0071,
        costMs: 0.9,
      },
      {
        timestampUs: 5_305_698_424,
        arrivalMs: 1_790_000_003_033.5,
        receivedMs: 1_790_000_003_035,
        mean: 21.25,
        changed: 0.31,
        costMs: 1.1,
      },
    ],
  },
  { type: 'sync-motion', id: 4, frames: [] },
  {
    type: 'sync-meter',
    id: 3,
    meter: {
      format: 'NV12',
      path: 'copy',
      frameWidth: 1080,
      frameHeight: 1920,
      region: { x: 120, y: 480, w: 840, h: 960 },
      planeWidth: 160,
      planeHeight: 183,
      changeLevels: 12,
    },
  },
  {
    type: 'sync-meter',
    id: 4,
    meter: {
      format: null,
      path: 'draw',
      frameWidth: 640,
      frameHeight: 360,
      region: { x: 0, y: 0, w: 640, h: 360 },
      planeWidth: 320,
      planeHeight: 180,
      changeLevels: 12,
    },
  },
  { type: 'sync-error', id: 3, message: 'the phone is not recording' },
  { type: 'preview', on: true },
  { type: 'preview', on: false },
  {
    type: 'controls',
    controls: REAR_CONTROLS,
    values: {
      exposureMode: 'continuous',
      exposureTime: 48.77393,
      iso: 100,
      focusMode: 'manual',
      focusDistance: 0.35,
      whiteBalanceMode: 'continuous',
      colorTemperature: 0,
      zoom: 1,
      torch: false,
    },
    applied: {
      exposureMode: 'continuous',
      focusMode: 'continuous',
      whiteBalanceMode: 'continuous',
    },
    drift: [{ name: 'focusMode', expected: 'continuous', actual: 'manual' }],
    remoteMs: 1_790_000_003_000,
  },
  {
    type: 'controls',
    controls: { ...REAR_CONTROLS, exposureTime: { min: 1, max: 100 } },
    values: { zoom: 2.5, torch: true },
    applied: { focusMode: 'manual', focusDistance: 0.4, zoom: 2.5 },
    drift: [
      { name: 'zoom', expected: 2.5, actual: 1 },
      { name: 'torch', expected: true, actual: false },
    ],
    remoteMs: 0,
  },
  { type: 'controls', controls: NO_CONTROLS, values: {}, applied: {}, drift: [], remoteMs: 1 },
  { type: 'set-controls', values: { focusMode: 'manual', focusDistance: 0.35 } },
  { type: 'set-controls', values: { torch: true } },
  {
    type: 'controls',
    controls: NATIVE_CONTROLS,
    values: {
      exposureMode: 'continuous',
      focusMode: 'continuous',
      whiteBalanceMode: 'continuous',
      mode: '720p240',
    },
    applied: {
      exposureMode: 'continuous',
      focusMode: 'continuous',
      whiteBalanceMode: 'continuous',
    },
    drift: [],
    remoteMs: 2_153_004.5,
  },
  { type: 'set-controls', values: { mode: '720p240' } },
  { type: 'set-controls', reset: true },
  {
    type: 'controls-failed',
    message: 'The camera refused the change (OverconstrainedError: focusDistance).',
  },
];

/** A `cut-done` of a solve clip whose `clip` has `changes`, as text. */
function cutDoneWith(changes: Record<string, unknown>): string {
  return JSON.stringify({
    type: 'cut-done',
    attempt: 1,
    scrambleShown: 5,
    segment: 'solve',
    files: [],
    clip: {
      codec: 'avc1.640028',
      audio: null,
      width: 1,
      height: 1,
      fpsNominal: 30,
      frames: 1,
      crop: null,
      truncatedStart: false,
      lateMs: 0,
      bufferSeconds: 90,
      audioMissing: null,
      ...changes,
    },
  });
}

const SIZE = { width: 1280, height: 720, fps: 240 };

/** Text frames that are no message of the protocol: what each is, the frame, and what the refusal says. */
export const REFUSED: readonly (readonly [what: string, frame: string, says: RegExp])[] = [
  ['text that is not JSON', 'hello there', /not JSON/],
  ['a JSON array', '[1, 2]', /not an object/],
  ['a message without a type', '{"t1": 1}', /unknown type/],
  ['a message of an unknown type', '{"type": "pause"}', /unknown type, "pause"/],
  ['a chunk as text', '{"type": "file-chunk"}', /binary frame/],
  ['a ping whose time is text', '{"type": "ping", "t1": "now"}', /t1 must be a number/],
  ['a pong without t3', '{"type": "pong", "t1": 1, "t2": 2}', /t3 must be a number/],
  [
    'a clock whose convergence is text',
    '{"type": "clock", "converged": "yes", "offsetMs": 1, "rttMs": 2}',
    /converged must be true or false/,
  ],
  [
    'a clock with a negative round trip',
    '{"type": "clock", "converged": true, "offsetMs": 1, "rttMs": -2}',
    /rttMs must be a number/,
  ],
  ['a hello of another version as text', '{"type": "hello", "v": "1"}', /v must be an integer/],
  [
    'a hello of another role',
    '{"type": "hello", "v": 1, "role": "viewer"}',
    /role must be one of host, camera/,
  ],
  [
    'a hello whose device is text',
    '{"type": "hello", "v": 1, "role": "host", "device": "x"}',
    /device must be an object/,
  ],
  [
    'a hello whose camera is not a camera',
    JSON.stringify({
      type: 'hello',
      v: 1,
      role: 'camera',
      device: { label: 'x', platform: 'y' },
      app: { version: '1', commit: 'c' },
      camera: { label: 'Phone' },
    }),
    /hello.camera is not a camera: camera.label must be a camera label/,
  ],
  ['a cut of attempt 0', '{"type": "cut", "attempt": 0}', /attempt must be an integer ≥ 1/],
  [
    "a cut without the attempt's scramble time",
    '{"type": "cut", "attempt": 1, "segment": "solve"}',
    /scrambleShown must be a number/,
  ],
  [
    'a cut of another segment',
    '{"type": "cut", "attempt": 1, "scrambleShown": 5, "segment": "inspection"}',
    /segment must be one of scramble, solve/,
  ],
  [
    'a cut without a window',
    '{"type": "cut", "attempt": 1, "scrambleShown": 5, "segment": "solve"}',
    /fromRemoteMs must be a number/,
  ],
  [
    'a cut whose camera is not a label',
    JSON.stringify({
      type: 'cut',
      attempt: 1,
      scrambleShown: 5,
      segment: 'solve',
      fromRemoteMs: 1,
      toRemoteMs: 2,
      reason: 'ended',
      camera: '../laptop',
    }),
    /camera must be a camera label/,
  ],
  [
    'a cut-done without what the capture said of its clip',
    '{"type": "cut-done", "attempt": 1, "scrambleShown": 5, "segment": "solve", "files": []}',
    /clip must be an object/,
  ],
  [
    'a cut-done whose clip has no frame rate',
    JSON.stringify({
      type: 'cut-done',
      attempt: 1,
      scrambleShown: 5,
      segment: 'solve',
      files: [],
      clip: {
        codec: 'avc1.640028',
        audio: null,
        width: 1,
        height: 1,
        fpsNominal: 0,
        frames: 1,
        crop: null,
        truncatedStart: false,
        lateMs: 0,
        bufferSeconds: 90,
        audioMissing: null,
      },
    }),
    /fpsNominal must be a number > 0/,
  ],
  [
    'a state whose capture latency is negative',
    JSON.stringify({
      type: 'state',
      remoteMs: 1,
      recording: true,
      pendingClips: 0,
      latencyMs: -3,
    }),
    /latencyMs must be a number ≥ 0/,
  ],
  [
    "a cut-done whose clip's capture latency has an unknown basis",
    cutDoneWith({ captureLatencyMs: { p50: 1, p95: 2, basis: 'arrival' } }),
    /basis must be one of capture-time, timestamp/,
  ],
  [
    "a cut-done whose clip's encode latency has no p95",
    cutDoneWith({ encodeLatencyMs: { p50: 1 } }),
    /p95 must be a number ≥ 0/,
  ],
  [
    "a cut-done whose clip's motion has more times than areas",
    cutDoneWith({ motion: { atMs: [1, 2], changed: [0.1] } }),
    /motion must have as many times as areas/,
  ],
  [
    "a cut-done whose clip's motion is too long",
    cutDoneWith({
      motion: {
        atMs: Array.from({ length: MAX_CLIP_MOTION_FRAMES + 1 }, (_, k) => k * 33.3),
        changed: Array.from({ length: MAX_CLIP_MOTION_FRAMES + 1 }, () => 0),
      },
    }),
    /motion must hold at most 3600 frames/,
  ],
  [
    "a cut-done whose clip's motion has an area over 1",
    cutDoneWith({ motion: { atMs: [1], changed: [1.5] } }),
    /motion.changed must hold numbers from 0 to 1/,
  ],
  [
    "a cut-done whose clip's motion has a time that is text",
    cutDoneWith({ motion: { atMs: ['1'], changed: [0.5] } }),
    /motion.atMs must hold numbers ≥ 0/,
  ],
  [
    'a hello whose installation id is too short',
    JSON.stringify({
      type: 'hello',
      v: 1,
      role: 'camera',
      device: { label: 'x', platform: 'y', id: 'abc' },
      app: { version: '1', commit: 'c' },
      camera: null,
    }),
    /id must be an installation id \(8 to 64 letters, digits and hyphens\), got "abc"/,
  ],
  [
    'a hello whose installation id is a path',
    JSON.stringify({
      type: 'hello',
      v: 1,
      role: 'camera',
      device: { label: 'x', platform: 'y', id: '../../12345678' },
      app: { version: '1', commit: 'c' },
      camera: null,
    }),
    /id must be an installation id/,
  ],
  [
    'a hello whose model is a number',
    JSON.stringify({
      type: 'hello',
      v: 1,
      role: 'camera',
      device: { label: 'x', platform: 'y', id: null, model: 60 },
      app: { version: '1', commit: 'c' },
      camera: null,
    }),
    /model must be a string of at most 100 characters/,
  ],
  [
    'a hello whose model is too long',
    JSON.stringify({
      type: 'hello',
      v: 1,
      role: 'camera',
      device: { label: 'x', platform: 'y', id: null, model: 'm'.repeat(101) },
      app: { version: '1', commit: 'c' },
      camera: null,
    }),
    /model must be a string of at most 100 characters/,
  ],
  ['a label without a camera', '{"type": "label"}', /camera must be a camera label/],
  [
    'a label that is not a camera label',
    '{"type": "label", "camera": "Phone Rear"}',
    /camera must be a camera label/,
  ],
  [
    'a clip-ack whose stored is text',
    '{"type": "clip-ack", "attempt": 1, "scrambleShown": 5, "segment": "solve", "stored": "yes", "reason": ""}',
    /stored must be true or false/,
  ],
  [
    'a cut-done whose files are an object',
    '{"type": "cut-done", "attempt": 1, "scrambleShown": 5, "segment": "solve", "files": {}}',
    /files must be an array/,
  ],
  [
    'a cut-done with a file that is text',
    '{"type": "cut-done", "attempt": 1, "scrambleShown": 5, "segment": "solve", "files": ["a.mp4"]}',
    /not an object/,
  ],
  [
    'a file-begin with a path',
    '{"type": "file-begin", "id": 1, "name": "../x.mp4"}',
    /name must be a file name without a path/,
  ],
  [
    'a file-begin with a hidden file',
    '{"type": "file-begin", "id": 1, "name": ".x"}',
    /name must be a file name/,
  ],
  [
    'a file-begin of negative size',
    '{"type": "file-begin", "id": 1, "name": "x.mp4", "bytes": -1}',
    /bytes must be an integer ≥ 0/,
  ],
  [
    'a file-begin of another kind',
    '{"type": "file-begin", "id": 1, "name": "x", "bytes": 1, "kind": "gyro"}',
    /kind must be one of mp4, frames/,
  ],
  [
    'a file-ack whose done is a number',
    '{"type": "file-ack", "id": 1, "offset": 0, "done": 1}',
    /done must be true or false/,
  ],
  [
    'a file-done whose checksum is too large',
    '{"type": "file-done", "id": 1, "crc32": 4294967296}',
    /crc32 must be an integer/,
  ],
  [
    'a file-resume with a fractional offset',
    '{"type": "file-resume", "id": 1, "offset": 1.5}',
    /offset must be an integer/,
  ],
  [
    'a leave whose reason is too long',
    JSON.stringify({ type: 'leave', reason: 'x'.repeat(1001) }),
    /reason must be a string of at most 1000/,
  ],
  [
    'a state whose battery level is over 1',
    JSON.stringify({
      type: 'state',
      remoteMs: 1,
      recording: true,
      pendingClips: 0,
      battery: { level: 1.5, charging: false },
    }),
    /level must be a number/,
  ],
  [
    'a state whose thermal hint is unknown',
    JSON.stringify({
      type: 'state',
      remoteMs: 1,
      recording: true,
      pendingClips: 0,
      thermal: 'melting',
    }),
    /thermal must be one of ok, throttled/,
  ],
  [
    'a state whose pressure is unknown',
    JSON.stringify({
      type: 'state',
      remoteMs: 1,
      recording: true,
      pendingClips: 0,
      pressure: 'hot',
      pressureSource: 'cpu',
    }),
    /pressure must be one of nominal, fair, serious, critical/,
  ],
  [
    'a state whose pressure comes from an unknown source',
    JSON.stringify({
      type: 'state',
      remoteMs: 1,
      recording: true,
      pendingClips: 0,
      pressure: 'fair',
      pressureSource: 'gpu',
    }),
    /pressureSource must be one of cpu, thermals/,
  ],
  [
    'a state whose framing has no height',
    JSON.stringify({
      type: 'state',
      remoteMs: 1,
      recording: true,
      pendingClips: 0,
      framing: { x: 0, y: 0, w: 1 },
    }),
    /h must be an integer ≥ 1/,
  ],
  ['a sync-start without an id', '{"type": "sync-start"}', /id must be an integer ≥ 0/],
  [
    'a state whose battery temperature is text',
    JSON.stringify({
      type: 'state',
      remoteMs: 1,
      recording: true,
      pendingClips: 0,
      batteryCelsius: 'hot',
    }),
    /batteryCelsius must be a number/,
  ],
  [
    'a sync-motion whose frames are not a list',
    '{"type": "sync-motion", "id": 1, "frames": {}}',
    /frames must be an array/,
  ],
  [
    'a sync-motion with a frame that is text',
    '{"type": "sync-motion", "id": 1, "frames": ["x"]}',
    /A frame of sync-motion that is not an object/,
  ],
  [
    'a sync-motion whose changed area is over the whole region',
    JSON.stringify({
      type: 'sync-motion',
      id: 1,
      frames: [{ timestampUs: 1, arrivalMs: 2, receivedMs: 3, mean: 4, changed: 1.5, costMs: 0 }],
    }),
    /changed must be a number/,
  ],
  [
    'a sync-motion of a frame without a time',
    JSON.stringify({
      type: 'sync-motion',
      id: 1,
      frames: [{ timestampUs: 1, receivedMs: 3, mean: 4, changed: 0.5, costMs: 0 }],
    }),
    /arrivalMs must be a number/,
  ],
  [
    'a sync-motion of too many frames',
    JSON.stringify({
      type: 'sync-motion',
      id: 1,
      frames: Array.from({ length: 241 }, () => ({
        timestampUs: 1,
        arrivalMs: 2,
        receivedMs: 3,
        mean: 0,
        changed: 0,
        costMs: 0,
      })),
    }),
    /frames must hold at most 240 frames, got 241/,
  ],
  [
    'a sync-meter of another path',
    JSON.stringify({
      type: 'sync-meter',
      id: 1,
      meter: {
        format: null,
        path: 'guess',
        frameWidth: 1,
        frameHeight: 1,
        region: { x: 0, y: 0, w: 1, h: 1 },
        planeWidth: 1,
        planeHeight: 1,
        changeLevels: 12,
      },
    }),
    /path must be one of copy, draw/,
  ],
  [
    'a sync-meter without a region',
    '{"type": "sync-meter", "id": 1, "meter": {"format": null, "path": "copy"}}',
    /region must be an object/,
  ],
  ['a preview whose on is text', '{"type": "preview", "on": "yes"}', /on must be true or false/],
  [
    'a controls without its controls',
    controlsWith({ controls: undefined }),
    /controls must be an object/,
  ],
  [
    'a controls whose modes are not the protocol’s',
    controlsWith({ controls: { ...REAR_CONTROLS, focusModes: ['auto', 'manual'] } }),
    /focusModes must list modes of continuous, single-shot, manual, none, each once/,
  ],
  [
    'a controls that lists a mode twice',
    controlsWith({ controls: { ...REAR_CONTROLS, exposureModes: ['manual', 'manual'] } }),
    /exposureModes must list modes/,
  ],
  [
    'a controls whose range is upside down',
    controlsWith({ controls: { ...REAR_CONTROLS, zoom: { min: 8, max: 1 } } }),
    /max must be a number ≥ 8/,
  ],
  [
    'a controls whose range holds one value',
    controlsWith({ controls: { ...REAR_CONTROLS, iso: { min: 100, max: 100 } } }),
    /iso.max must be above its min/,
  ],
  [
    'a controls whose range steps by nothing',
    controlsWith({ controls: { ...REAR_CONTROLS, zoom: { min: 1, max: 8, step: 0 } } }),
    /zoom.step must be above 0/,
  ],
  [
    'a controls whose range is not finite (JSON makes it null)',
    controlsWith({ controls: { ...REAR_CONTROLS, iso: { min: 100, max: Infinity } } }),
    /max must be a number/,
  ],
  [
    'a controls whose torch is text',
    controlsWith({ controls: { ...REAR_CONTROLS, torch: 'on' } }),
    /torch must be true or false/,
  ],
  [
    'a controls of too many capture modes',
    controlsWith({
      controls: {
        ...REAR_CONTROLS,
        modes: Array.from({ length: 9 }, (_, k) => ({ id: `m${String(k)}`, ...SIZE })),
      },
    }),
    /modes must hold at most 8 modes, got 9/,
  ],
  [
    'a controls whose capture mode has an id too long',
    controlsWith({ controls: { ...REAR_CONTROLS, modes: [{ id: 'm'.repeat(33), ...SIZE }] } }),
    /A mode's id must be a text of 1 to 32 characters/,
  ],
  [
    'a controls that lists a capture mode twice',
    controlsWith({
      controls: {
        ...REAR_CONTROLS,
        modes: [
          { id: '720p240', ...SIZE },
          { id: '720p240', ...SIZE },
        ],
      },
    }),
    /modes lists 720p240 twice/,
  ],
  [
    'a controls whose capture mode has no size',
    controlsWith({ controls: { ...REAR_CONTROLS, modes: [{ id: '720p240', fps: 240 }] } }),
    /width must be an integer ≥ 1/,
  ],
  [
    'a controls whose capture mode has no frame',
    controlsWith({ controls: { ...REAR_CONTROLS, modes: [{ id: 'x', ...SIZE, fps: 0 }] } }),
    /fps must be above 0/,
  ],
  [
    'a controls whose drift is of the capture mode',
    controlsWith({ drift: [{ name: 'mode', expected: '1080p120', actual: '720p240' }] }),
    /name must be one of exposureMode/,
  ],
  [
    'a set-controls whose capture mode is a number',
    '{"type": "set-controls", "values": {"mode": 240}}',
    /values.mode is not a value of mode, got 240/,
  ],
  [
    'a controls whose values hold a mode of no protocol',
    controlsWith({ values: { focusMode: 'auto' } }),
    /values.focusMode is not a value of focusMode, got "auto"/,
  ],
  [
    'a controls whose values hold a number that is not one',
    controlsWith({ values: { zoom: null } }),
    /values.zoom is not a value of zoom, got null/,
  ],
  [
    'a controls whose applied values are not an object',
    controlsWith({ applied: [] }),
    /applied must be an object/,
  ],
  ['a controls whose drift is not a list', controlsWith({ drift: {} }), /drift must be an array/],
  [
    'a controls whose drift names no control',
    controlsWith({ drift: [{ name: 'brightness', expected: 1, actual: 2 }] }),
    /name must be one of exposureMode, exposureTime, iso, focusMode/,
  ],
  [
    'a controls whose drift holds a value of another control',
    controlsWith({ drift: [{ name: 'focusMode', expected: 'continuous', actual: 0.35 }] }),
    /A drift of focusMode whose values are not values of it/,
  ],
  [
    'a controls whose drift names a control twice',
    controlsWith({
      drift: [
        { name: 'zoom', expected: 2, actual: 1 },
        { name: 'zoom', expected: 2, actual: 3 },
      ],
    }),
    /drift names zoom twice/,
  ],
  [
    'a controls whose drift is longer than the controls',
    controlsWith({
      drift: Array.from({ length: 10 }, () => ({ name: 'zoom', expected: 2, actual: 1 })),
    }),
    /drift must hold at most 9 controls, got 10/,
  ],
  [
    'a controls without its time',
    controlsWith({ remoteMs: undefined }),
    /remoteMs must be a number/,
  ],
  ['a set-controls of nothing', '{"type": "set-controls"}', /values must be an object/],
  [
    'a set-controls whose reset is not true',
    '{"type": "set-controls", "reset": false}',
    /values must be an object/,
  ],
  [
    'a set-controls of no control',
    '{"type": "set-controls", "values": {"brightness": 3}}',
    /values must hold one control or more, got none/,
  ],
  [
    'a set-controls of a value the control does not take',
    '{"type": "set-controls", "values": {"torch": "on"}}',
    /values.torch is not a value of torch/,
  ],
  [
    'a controls-failed of a message too long',
    JSON.stringify({ type: 'controls-failed', message: 'x'.repeat(MAX_CONTROLS_MESSAGE + 1) }),
    /message must be a string of at most 500 characters/,
  ],
];

/** Bytes as the fixtures have them, two hex digits each. */
export function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function unhex(text: string): Uint8Array {
  return Uint8Array.from(text.match(/../gu) ?? [], (pair) => parseInt(pair, 16));
}

/** A message as the fixtures have it: the bytes of a chunk and of a thumbnail as `{hex}`. */
export function messageJson(message: Message): unknown {
  return JSON.parse(
    JSON.stringify(message, (_, value: unknown) =>
      value instanceof Uint8Array ? { hex: hex(value) } : value,
    ),
  );
}
