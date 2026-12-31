import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  CHECKLIST,
  Query,
  evaluate,
  failureMessage,
  isFailure,
  nativeDevices,
  readEvent,
  roundReport,
  utcDay,
  type ReportEvent,
} from './report.mts';
import { parseArgs } from './round-report.mts';

// The round report (docs/DIAGNOSTICS.md) over a fixture of events, without Firestore: the reader of
// the documents, the checklist's logic item by item, and the Markdown.

const NOW = Date.UTC(2026, 9, 2, 18, 0, 0);
const HOUR = 3_600_000;
const SESSION = '3f1c9a2e-5b7d-4c1e-9f3a-2b8d6e4c1a7f';
const DEMO = '9e8d7c6b-5a4f-4e3d-a2c1-b0a9f8e7d6c5';
const APP = { version: '0.4.0', commit: 'abc1234' };
const LAPTOP = { label: 'office-mbp', platform: 'macOS', installed: false };
const PHONE = { label: 'ThinkPhone', platform: 'Android', installed: true };

let counter = 0;

/** An event of `device` at `tsMs`, of the owner's account. */
function at(
  tsMs: number,
  kind: string,
  data: Record<string, unknown> = {},
  device = LAPTOP,
  scope: { session?: string; attempt?: number } = {},
  app = APP,
): ReportEvent {
  counter++;
  return {
    uid: 'owner-uid',
    id: `${String(Math.floor(tsMs)).padStart(13, '0')}-${counter.toString(16).padStart(8, '0')}`,
    tsMs,
    kind,
    app,
    device,
    session: scope.session ?? null,
    attempt: scope.attempt ?? null,
    data,
  };
}

/** A day of the owner on both devices: what the checklists ask for, as the events show it. */
function fixture(): ReportEvent[] {
  const t0 = NOW - 6 * HOUR;
  const events: ReportEvent[] = [
    // The laptop starts on a new build, signs in again, connects the 12 ui with the address read by
    // Chrome, records a session with the camera, uploads it.
    at(t0, 'app.start', {
      installed: false,
      online: true,
      persisted: 'persistent',
      previousVersion: '0.3.0',
      previousCommit: 'old1234',
      updated: true,
      firstStart: false,
    }),
    at(t0 + 100, 'page.viewed', { page: 'timer', demo: false }),
    at(t0 + 500, 'account.signin', { outcome: 'resumed', installed: false }),
    at(t0 + 600, 'cubes.synced', { count: 2, cloud: 2, unreadable: 0, fromServer: true }),
    at(t0 + 1000, 'camera.on', {
      label: 'FaceTime HD Camera',
      facing: 'unknown',
      width: 1920,
      height: 1080,
      fps: 30,
      asked: '1920×1080 at 60',
      notes: 0,
    }),
    at(t0 + 2000, 'cube.connected', {
      kind: 'gan',
      model: 'uiFp 138',
      hardware: '0.5',
      firmware: '8.62',
      gyro: true,
      productDate: null,
      mac: 'driver',
      ms: 2100,
      battery: 80,
    }),
    at(
      t0 + 2100,
      'session.started',
      {
        host: 'office-mbp',
        platform: 'macOS',
        isPhone: false,
        model: 'uiFp 138',
        hardware: '0.5',
        firmware: '8.62',
        gyro: true,
        audio: true,
        inspection15s: false,
        autoAdvance: true,
        battery: 80,
        storage: 'opfs',
      },
      LAPTOP,
      { session: SESSION },
    ),
    at(t0 + 2200, 'wake.lock', { status: 'active', wanted: false }, LAPTOP, { session: SESSION }),
    at(
      t0 + 3000,
      'recording.started',
      {
        camera: 'laptop',
        codec: 'avc1.640028',
        audioCodec: 'mp4a.40.2',
        bitrate: 4_000_000,
        quality: 'standard',
        audio: true,
        processing: 'raw',
        applied: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          voiceIsolation: null,
        },
        width: 1920,
        height: 1080,
        fps: 30,
      },
      LAPTOP,
      { session: SESSION },
    ),
    at(
      t0 + 5000,
      'sync.check',
      {
        outcome: 'ok',
        reason: null,
        message: null,
        camera: 'laptop',
        offsetMs: 33,
        spreadMs: 20,
        previousOffsetMs: null,
        matched: 9,
        of: 10,
        kept: 8,
        moves: 10,
        frames: 600,
        durationMs: 20_000,
        frameIntervalMs: 33.3,
        wide: false,
        costMs: 1.1,
        saved: true,
      },
      LAPTOP,
      { session: SESSION },
    ),
    at(
      t0 + 40_000,
      'sync.check',
      {
        outcome: 'ok',
        reason: null,
        message: null,
        camera: 'laptop',
        offsetMs: 41,
        spreadMs: 25,
        previousOffsetMs: 33,
        matched: 10,
        of: 10,
        kept: 8,
        moves: 10,
        frames: 600,
        durationMs: 20_000,
        frameIntervalMs: 33.3,
        wide: false,
        costMs: 1.0,
        saved: true,
      },
      LAPTOP,
      { session: SESSION },
    ),
  ];
  // Twenty-two attempts, each with two clips, uploaded within a minute; the third corrected; the
  // tenth a DNF with both clips; the eleventh deleted.
  for (let k = 1; k <= 22; k++) {
    const start = t0 + 60_000 + k * 90_000;
    const scope = { session: SESSION, attempt: k };
    const dnf = k === 10;
    for (const segment of ['scramble', 'solve']) {
      events.push(
        at(
          start + (segment === 'scramble' ? 15_000 : 32_000),
          'clip.saved',
          {
            segment,
            camera: 'laptop',
            bytes: segment === 'scramble' ? 8_000_000 : 11_000_000,
            frames: segment === 'scramble' ? 480 : 660,
            codec: 'avc1.640028',
            audioCodec: 'mp4a.40.2',
            audio: true,
            truncatedStart: false,
            lateMs: 0,
            bufferSeconds: 90,
            syncResidualMs: 41,
            audioRebasedMs: 0,
            kept: segment === 'scramble',
          },
          LAPTOP,
          scope,
        ),
      );
    }
    events.push(
      at(
        start + 33_000,
        'attempt.done',
        {
          status: dnf ? 'dnf' : 'solved',
          timeMs: dnf ? null : 14_000 + k * 100,
          inspectionMs: 2_500,
          movesQtm: 58,
          tps: 4.1,
          replayOk: true,
          scrambleCorrected: k === 3,
          scrambleExtraMoves: k === 3 ? 2 : 0,
          phases: dnf ? 3 : 8,
          pickup: true,
          clockResidualP95Ms: 12,
          clockSamples: 40,
          clockA: 1.007,
          gyroSamples: 2049,
          gyroRateHz: 49.8,
          gyroTruncated: false,
          resyncs: 0,
          clips: 2,
          clipsLate: 0,
          clipBytes: 19_000_000,
          syncResidualMs: 41,
          scrambleMs: 14_000,
          settledMs: 1300,
          settled: true,
        },
        LAPTOP,
        scope,
      ),
    );
    if (k === 11) {
      events.push(
        at(
          start + 34_000,
          'attempt.deleted',
          { status: 'solved', timeMs: 15_100, clips: 2 },
          LAPTOP,
          scope,
        ),
      );
      continue;
    }
    events.push(
      at(
        start + 35_000,
        'upload.state',
        {
          state: 'uploading',
          files: 6,
          bytes: 19_100_000,
          sent: 0,
          tries: 6,
          error: null,
          failedFile: null,
        },
        LAPTOP,
        scope,
      ),
    );
    events.push(
      at(
        start + 70_000,
        'upload.state',
        {
          state: 'done',
          files: 6,
          bytes: 19_100_000,
          sent: 19_100_000,
          tries: 6,
          error: null,
          failedFile: null,
        },
        LAPTOP,
        scope,
      ),
    );
  }
  const end = t0 + 60_000 + 23 * 90_000;
  events.push(
    at(
      end,
      'cube.disconnected',
      {
        kind: 'gan',
        requested: true,
        reason: 'Disconnected on request.',
        idleMs: 5000,
        visibilityState: 'visible',
        hiddenMs: null,
        connectedMs: end - (t0 + 2000),
        battery: 76,
        model: 'uiFp 138',
        moves: 2400,
      },
      LAPTOP,
      { session: SESSION },
    ),
    at(end + 500, 'wake.lock', { status: 'inactive', wanted: false }, LAPTOP, { session: SESSION }),
    at(
      end + 3000,
      'cube.connected',
      {
        kind: 'gan',
        model: 'uiFp 138',
        hardware: '0.5',
        firmware: '8.62',
        gyro: true,
        productDate: null,
        mac: 'driver',
        ms: 1800,
        battery: 76,
      },
      LAPTOP,
      { session: SESSION },
    ),
    at(end + 60_000, 'page.viewed', { page: 'sessions', demo: false }),
    at(
      end + 61_000,
      'files.downloaded',
      { what: 'export', files: 1, names: `cubetrace-session-${SESSION}.json`, attempts: 21 },
      LAPTOP,
      { session: SESSION },
    ),
    at(end + 62_000, 'page.viewed', { page: 'session', demo: false }, LAPTOP, { session: SESSION }),
    at(end + 63_000, 'clips.viewed', { clips: 2, local: 2, gyro: true }, LAPTOP, {
      session: SESSION,
      attempt: 5,
    }),
    at(
      end + 64_000,
      'files.downloaded',
      {
        what: 'clips',
        files: 6,
        names:
          'laptop.scramble.mp4, laptop.scramble.frames.json, laptop.solve.mp4, laptop.solve.frames.json, gyro.json, attempt.json',
      },
      LAPTOP,
      { session: SESSION, attempt: 5 },
    ),
    at(end + 65_000, 'page.viewed', { page: 'qa', demo: false }),
    at(end + 66_000, 'session.deleted', { current: false, attempts: null }, LAPTOP, {
      session: DEMO,
    }),
    // The phone: the installed app signs in with the popup, a demo signed in stays on the device,
    // a real session off Wi-Fi waits, then goes; a clip fails once.
    at(
      t0 + 2 * HOUR,
      'app.start',
      {
        installed: true,
        online: true,
        persisted: 'persistent',
        previousVersion: null,
        previousCommit: null,
        updated: false,
        firstStart: true,
      },
      PHONE,
    ),
    at(t0 + 2 * HOUR + 1000, 'account.signin', { outcome: 'ok', installed: true }, PHONE),
    at(
      t0 + 2 * HOUR + 1500,
      'cubes.synced',
      { count: 2, cloud: 2, unreadable: 0, fromServer: true },
      PHONE,
    ),
    at(t0 + 2 * HOUR + 2000, 'page.viewed', { page: 'qa', demo: false }, PHONE),
    at(t0 + 2 * HOUR + 3000, 'page.viewed', { page: 'sessions', demo: false }, PHONE),
    at(
      t0 + 2 * HOUR + 10_000,
      'session.started',
      {
        host: 'ThinkPhone',
        platform: 'Android',
        isPhone: true,
        model: 'Fake cube',
        hardware: 'simulated',
        firmware: 'simulated',
        gyro: false,
        audio: true,
        inspection15s: false,
        autoAdvance: true,
        battery: null,
        storage: 'opfs',
      },
      PHONE,
      { session: DEMO },
    ),
    at(
      t0 + 2 * HOUR + 30_000,
      'attempt.done',
      {
        status: 'solved',
        timeMs: 15_000,
        clips: 0,
        replayOk: true,
        phases: 8,
        resyncs: 0,
        clipsLate: 0,
        clipBytes: 0,
        settled: true,
      },
      PHONE,
      { session: DEMO, attempt: 1 },
    ),
    at(
      t0 + 3 * HOUR,
      'cube.connected',
      {
        kind: 'gan',
        model: 'uiFp 138',
        hardware: '0.5',
        firmware: '8.62',
        gyro: true,
        productDate: null,
        mac: 'stored',
        ms: 3500,
        battery: 76,
      },
      PHONE,
    ),
    at(
      t0 + 3 * HOUR + 1000,
      'camera.on',
      {
        label: 'camera2 1, facing front',
        facing: 'user',
        width: 1920,
        height: 1080,
        fps: 30,
        asked: '1920×1080 at 60',
        notes: 0,
      },
      PHONE,
    ),
    at(
      t0 + 3 * HOUR + 2000,
      'camera.switched',
      {
        label: 'camera2 0, facing back',
        facing: 'environment',
        width: 1920,
        height: 1080,
        fps: 30,
        asked: '1920×1080 at 60',
        notes: 0,
        from: 'camera2 1, facing front',
      },
      PHONE,
    ),
    at(t0 + 3 * HOUR + 60_000, 'upload.paused', { reason: 'wifi', untilMs: null, left: 1 }, PHONE),
    at(
      t0 + 3 * HOUR + 120_000,
      'clip.failed',
      { segment: 'solve', reason: 'the clip worker closed' },
      PHONE,
      { session: 'ph0ne5e5-5b7d-4c1e-9f3a-2b8d6e4c1a7f', attempt: 2 },
    ),
    at(t0 + 3 * HOUR + 600_000, 'upload.resumed', {}, PHONE),
    at(
      t0 + 3 * HOUR + 700_000,
      'storage.deleted',
      {
        files: 2,
        bytes: 19_000_000,
        usageBefore: 7_100_000_000,
        usageAfter: 6_000_000_000,
        percent: 59,
      },
      PHONE,
    ),
    at(
      t0 + 4 * HOUR,
      'cube.disconnected',
      {
        kind: 'gan',
        requested: false,
        reason: 'The Bluetooth connection was closed.',
        idleMs: 372_104,
        visibilityState: 'hidden',
        hiddenMs: 311_875,
        connectedMs: 905_233,
        battery: 75,
        model: 'uiFp 138',
        moves: 300,
      },
      PHONE,
    ),
  );
  return events;
}

describe('readEvent', () => {
  it('reads a document of users/{uid}/events, and tolerates one of another shape', () => {
    const read = readEvent('owner-uid', '1790000000000-a1b2c3d4', {
      schema: 1,
      tsMs: 1_790_000_000_000,
      kind: 'app.start',
      app: APP,
      device: LAPTOP,
      session: SESSION,
      attempt: 3,
      data: { installed: false },
    });
    expect(read).toEqual({
      uid: 'owner-uid',
      id: '1790000000000-a1b2c3d4',
      tsMs: 1_790_000_000_000,
      kind: 'app.start',
      app: APP,
      // A device of a build before T5.6: no installation, no model.
      device: { ...LAPTOP, installation: null, model: null },
      session: SESSION,
      attempt: 3,
      data: { installed: false },
    });
    // Since T5.6 a device says its installation and its model.
    expect(
      readEvent('owner-uid', '1790000000000-a1b2c3d5', {
        tsMs: 1,
        kind: 'app.start',
        device: { ...PHONE, label: 'moto g60', installation: '9a8b7c6d', model: 'moto g60' },
      })?.device,
    ).toEqual({
      label: 'moto g60',
      platform: 'Android',
      installed: true,
      installation: '9a8b7c6d',
      model: 'moto g60',
    });
    expect(readEvent('u', 'i', { tsMs: 1, kind: 'x.y' })).toMatchObject({
      app: { version: '?', commit: '?' },
      device: { label: '?', platform: '', installed: false },
      session: null,
      attempt: null,
      data: {},
    });
    expect(readEvent('u', 'i', { kind: 'x.y' })).toBeNull();
    expect(readEvent('u', 'i', 'app.start')).toBeNull();
    expect(readEvent('u', 'i', null)).toBeNull();
  });
});

describe('isFailure and failureMessage', () => {
  it('agree with the QA view', () => {
    expect(isFailure(at(1, 'error.app', { where: 'store', message: 'full' }))).toBe(true);
    expect(failureMessage(at(1, 'error.app', { where: 'store', message: 'full' }))).toBe(
      'store: full',
    );
    expect(isFailure(at(1, 'clip.failed', { segment: 'solve', reason: 'closed' }))).toBe(true);
    expect(isFailure(at(1, 'sync.check', { outcome: 'failed', reason: 'no-motion' }))).toBe(true);
    expect(isFailure(at(1, 'sync.check', { outcome: 'ok' }))).toBe(false);
    expect(isFailure(at(1, 'upload.state', { state: 'failed', error: '403' }))).toBe(true);
    expect(failureMessage(at(1, 'upload.state', { state: 'failed', error: '403' }))).toBe('403');
    expect(isFailure(at(1, 'upload.state', { state: 'done' }))).toBe(false);
    expect(isFailure(at(1, 'cube.failed', { reason: 'cancelled' }))).toBe(false);
    expect(isFailure(at(1, 'cube.failed', { reason: 'no-state' }))).toBe(true);
    expect(isFailure(at(1, 'attempt.done', { status: 'dnf' }))).toBe(false);
    const failed = at(1, 'remote.cut', {
      outcome: 'failed',
      camera: 'phone-rear',
      segment: 'solve',
      reason: 'the phone is not recording',
    });
    expect(isFailure(failed)).toBe(true);
    expect(failureMessage(failed)).toBe('phone-rear solve: the phone is not recording');
    expect(isFailure(at(1, 'remote.cut', { outcome: 'sent', camera: 'phone-rear' }))).toBe(false);
    const missing = at(1, 'remote.clip.missing', {
      camera: 'phone-rear',
      segment: 'scramble',
      reason: 'wait',
      message: "no clip within 120 s of the attempt's end",
    });
    expect(isFailure(missing)).toBe(true);
    expect(failureMessage(missing)).toBe(
      "phone-rear scramble: no clip within 120 s of the attempt's end",
    );
    expect(isFailure(at(1, 'remote.clip.late', { camera: 'phone-rear' }))).toBe(false);
  });
});

describe('Query', () => {
  it('finds the next and the previous event on the same device within a window, and the sessions', () => {
    const q = new Query(fixture(), NOW);
    const start = q.of('app.start')[0];
    expect(q.next(start, 'cube.connected', 10_000)?.data['mac']).toBe('driver');
    expect(q.next(start, 'cube.connected', 1000)).toBeNull();
    expect(q.onPhone('app.start')).toHaveLength(1);
    expect(q.onLaptop('app.start')).toHaveLength(1);
    const phoneStart = q.onPhone('app.start')[0];
    expect(q.next(phoneStart, 'cube.connected', 2 * HOUR)?.device.label).toBe('ThinkPhone');
    const done = q.of('upload.state').find((e) => e.data['state'] === 'done');
    expect(done).toBeDefined();
    expect(q.previous(done as ReportEvent, 'attempt.done', HOUR)?.attempt).toBe(1);
    expect([...q.sessions().keys()].sort()).toEqual(
      [SESSION, DEMO, 'ph0ne5e5-5b7d-4c1e-9f3a-2b8d6e4c1a7f'].sort(),
    );
    expect(q.realAttempts()).toHaveLength(22);
    expect(q.biggestSession()).toEqual({ session: SESSION, attempts: 22, device: 'office-mbp' });
  });
});

describe('the checklist', () => {
  it('names each item once, with a round, a section, a title and kinds, and the kinds it names are in docs/DIAGNOSTICS.md', () => {
    const ids = CHECKLIST.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    const doc = readFileSync(new URL('../../docs/DIAGNOSTICS.md', import.meta.url), 'utf8');
    // The kinds of the catalogue's table, each a dotted lowercase name of at most 64 characters, as
    // core's EVENT_KIND asks: a kind that is not one makes no event at all.
    const catalogue = doc.split('\n## The catalogue\n')[1]?.split('\n## ')[0] ?? '';
    const named = [...catalogue.matchAll(/^\| `([^`]+)` \|/gmu)].map((match) => match[1]);
    expect(named.length).toBeGreaterThan(30);
    for (const kind of named) {
      expect(kind).toMatch(/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/u);
      expect(kind.length).toBeLessThanOrEqual(64);
    }
    for (const item of CHECKLIST) {
      expect(item.title.length, item.id).toBeGreaterThan(10);
      expect(item.section, item.id).toMatch(/^(T\d\.\d+[a-z]? — .+|the cube's whole record)$/u);
      for (const kind of item.kinds) {
        expect(named, `${item.id} names ${kind}`).toContain(kind);
      }
      // The table of docs/DIAGNOSTICS.md has a row per item.
      expect(doc, item.id).toContain(`| ${item.id} |`);
    }
  });

  it('ticks what the fixture shows, leaves what it does not, and marks the failures', () => {
    const results = new Map(evaluate(fixture(), NOW).map((item) => [item.id, item.result]));
    const status = (id: string): string | undefined => results.get(id)?.status;
    const facts = (id: string): string => results.get(id)?.facts ?? '';

    expect(status('1.5.1')).toBe('ok');
    expect(facts('1.5.1')).toContain('uiFp 138 (2)');
    expect(status('1.5.2')).toBe('ok');
    expect(facts('1.5.2')).toContain('remembered: 1 connection on ThinkPhone');
    expect(status('1.5.3')).toBe('none');
    expect(status('1.5.4')).toBe('ok');
    expect(status('1.5.5')).toBe('none');
    expect(status('1.5.6')).toBe('none');
    expect(status('1.5.7')).toBe('ok');
    expect(facts('1.5.7')).toContain('22 of 22');
    expect(status('1.5.8')).toBe('ok');
    expect(status('1.5.9')).toBe('none');
    expect(status('1.5.10')).toBe('ok');
    expect(status('1.5.11')).toBe('none');
    expect(status('1.5.12')).toBe('none');
    expect(status('1.5.13')).toBe('ok');
    expect(facts('1.5.13')).toContain('hidden for 312 s');
    expect(status('1.6.2')).toBe('ok');
    expect(facts('1.6.2')).toContain('22 attempts in one session on office-mbp');
    expect(status('1.6.3')).toBe('ok');
    expect(status('1.6.5')).toBe('ok');
    expect(facts('1.6.5')).toBe('21 of 21 solved real attempts have all eight phases');
    expect(status('1.6.6')).toBe('ok');
    expect(status('1.6.7')).toBe('ok');
    expect(status('1.6.8')).toBe('none');
    expect(status('1.6.10')).toBe('none');
    expect(status('1.6.11')).toBe('ok');
    expect(status('1.6.12')).toBe('ok');
    expect(status('1.7.1')).toBe('ok');
    expect(status('1.7.4')).toBe('ok');
    expect(status('1.7.5')).toBe('ok');
    expect(facts('1.7.5')).toContain('office-mbp old1234 → abc1234');
    expect(status('1.7.6')).toBe('none');
    expect(status('2.1.1')).toBe('ok');
    expect(status('2.1.2')).toBe('ok');
    expect(status('2.1.9')).toBe('ok');
    expect(status('2.4.1')).toBe('ok');
    expect(facts('2.4.1')).toContain('avc1.640028 at 4 Mbps, mp4a.40.2');
    expect(status('2.4.2')).toBe('ok');
    expect(facts('2.4.2')).toContain('median 19 MB per attempt');
    expect(status('2.4.3')).toBe('ok');
    expect(status('2.4.5')).toBe('ok');
    expect(status('2.4.6')).toBe('none');
    expect(status('2.4.10')).toBe('none');
    expect(status('2.5.2')).toBe('ok');
    expect(status('2.5.3')).toBe('ok');
    expect(facts('2.5.3')).toContain('office-mbp/laptop: offsets 33, 41 ms');
    expect(status('2.5.4')).toBe('none');
    expect(status('2.5.6')).toBe('ok');
    expect(status('2.10.1')).toBe('ok');
    expect(status('2.12.1')).toBe('ok');
    expect(status('2.14.1')).toBe('none');
    expect(status('3.0.2')).toBe('none');
    expect(status('3.0.4')).toBe('ok');
    expect(status('3.1.1')).toBe('ok');
    expect(status('3.1.6')).toBe('ok');
    expect(status('3.3.2')).toBe('ok');
    expect(facts('3.3.2')).toContain(
      '21 attempts on office-mbp uploaded (6 files), median 37 s after the end',
    );
    expect(status('3.3.4')).toBe('ok');
    expect(status('3.3.5')).toBe('none');
    expect(status('3.3.7')).toBe('ok');
    expect(status('3.3.9')).toBe('ok');
    expect(status('3.3.11')).toBe('ok');
    expect(status('3.4.2')).toBe('ok');
    expect(status('3.4.3')).toBe('none');
    expect(status('3.7.1')).toBe('ok');
    expect(facts('3.7.1')).toContain('office-mbp 50 Hz');
    // Nothing failed in the fixture's checks but the phone's clip.
    const failedItems = [...results.entries()]
      .filter(([, r]) => r.status === 'failed')
      .map(([id]) => id);
    expect(failedItems).toEqual([]);
  });

  it('marks a failure where the events show one', () => {
    const events = fixture();
    events.push(
      at(
        NOW - HOUR,
        'upload.state',
        {
          state: 'failed',
          files: 6,
          bytes: 1,
          sent: 0,
          tries: 3,
          error: 'the bucket answered 403',
          failedFile: 'laptop.solve.mp4',
        },
        LAPTOP,
        { session: SESSION, attempt: 3 },
      ),
      at(
        NOW - HOUR + 1000,
        'sync.check',
        {
          outcome: 'ok',
          camera: 'laptop',
          offsetMs: 120,
          spreadMs: 90,
          matched: 8,
          of: 10,
          kept: 6,
          wide: false,
        },
        LAPTOP,
        { session: SESSION },
      ),
      at(
        NOW - HOUR + 2000,
        'cube.disconnected',
        {
          kind: 'gan',
          requested: false,
          reason: 'The Bluetooth connection was closed.',
          idleMs: 4000,
          visibilityState: 'visible',
          hiddenMs: null,
          connectedMs: 60_000,
          battery: 70,
          model: 'uiFp 138',
          moves: 3,
        },
        LAPTOP,
      ),
    );
    const results = new Map(evaluate(events, NOW).map((item) => [item.id, item.result]));
    expect(results.get('3.3.2')?.status).toBe('failed');
    expect(results.get('3.3.2')?.facts).toContain('the bucket answered 403');
    expect(results.get('2.5.3')?.status).toBe('failed');
    expect(results.get('1.5.8')?.status).toBe('failed');
    expect(results.get('1.5.8')?.facts).toContain('within a minute of a turn');
  });
});

describe('two phones of one name (T5.6)', () => {
  /** Two phones that both say "Android phone", told apart by their installations. */
  const THINK = {
    label: 'Android phone',
    platform: 'Android',
    installed: true,
    installation: '1f2e3d4c',
    model: 'ThinkPhone by motorola',
  };
  const MOTO = {
    label: 'Android phone',
    platform: 'Android',
    installed: true,
    installation: '9a8b7c6d',
    model: 'moto g60',
  };
  /** The MacBook, of T5.6 too. */
  const MAC = { ...LAPTOP, installation: '0a1b2c3d' };
  const RIG_SESSION = '7c6b5a4f-3e2d-4c1b-9a0f-8e7d6c5b4a3f';

  /** A session of the rig with the two phones: what the items after T5.6 read. */
  function rig(): ReportEvent[] {
    const t0 = NOW - 2 * HOUR;
    const scope = (attempt?: number): { session: string; attempt?: number } =>
      attempt === undefined ? { session: RIG_SESSION } : { session: RIG_SESSION, attempt };
    const events: ReportEvent[] = [
      at(t0, 'app.start', { installed: false }, MAC),
      at(t0 + 100, 'app.start', { installed: true }, THINK),
      at(t0 + 200, 'app.start', { installed: true }, MOTO),
      at(t0 + 300, 'page.viewed', { page: 'camera' }, THINK),
      at(t0 + 400, 'page.viewed', { page: 'camera' }, MOTO),
      at(
        t0 + 1000,
        'rtc.paired',
        {
          peer: 'Android phone',
          platform: 'Android',
          peerInstallation: '1f2e3d4c',
          peerModel: 'ThinkPhone by motorola',
          camera: 'phone-rear',
        },
        MAC,
        scope(),
      ),
      at(
        t0 + 2000,
        'rtc.paired',
        {
          peer: 'Android phone',
          platform: 'Android',
          peerInstallation: '9a8b7c6d',
          peerModel: 'moto g60',
          camera: 'phone-rear-2',
        },
        MAC,
        scope(),
      ),
    ];
    for (const attempt of [1, 2]) {
      const t = t0 + attempt * 60_000;
      for (const camera of ['phone-rear', 'phone-rear-2']) {
        for (const segment of ['scramble', 'solve']) {
          events.push(
            at(
              t + 2000,
              'remote.clip',
              { camera, peer: 'Android phone', segment },
              MAC,
              scope(attempt),
            ),
          );
        }
      }
      events.push(
        at(t + 5000, 'attempt.done', { status: 'solved', clips: 6 }, MAC, scope(attempt)),
      );
    }
    events.push(
      at(t0 + 200_000, 'clips.viewed', { clips: 6, local: 6, gyro: false }, MAC, scope(2)),
    );
    return events;
  }

  it('gives each phone a section of the Events table, with its installation and its model, and names them apart in the facts', () => {
    const report = roundReport(rig(), { days: 7, nowMs: NOW });
    expect(report).toMatch(/\d+ events of 1 account and 3 devices/u);
    expect(report).toContain(
      '### Android phone (Android, installed; installation 1f2e3d4c; model ThinkPhone by motorola; account owner-…)',
    );
    expect(report).toContain(
      '### Android phone (Android, installed; installation 9a8b7c6d; model moto g60; account owner-…)',
    );
    expect(report).toContain('### office-mbp (macOS; installation 0a1b2c3d; account owner-…)');
    // The same device: an event after another of the same installation, not of the other phone.
    const q = new Query(rig(), NOW);
    const motoStart = q.onPhone('app.start').find((e) => e.device.installation === '9a8b7c6d');
    expect(q.next(motoStart as ReportEvent, 'page.viewed', HOUR)?.device.installation).toBe(
      '9a8b7c6d',
    );
    const thinkStart = q.onPhone('app.start').find((e) => e.device.installation === '1f2e3d4c');
    expect(q.next(thinkStart as ReportEvent, 'page.viewed', HOUR)?.device.installation).toBe(
      '1f2e3d4c',
    );
  });

  it('ticks the two phones at once, each under its label, their four clips per attempt, the six buttons and the report', () => {
    const results = new Map(evaluate(rig(), NOW).map((item) => [item.id, item.result]));
    expect(results.get('5.6.1')).toEqual({
      status: 'ok',
      facts:
        '1 session with two phones or more: Android phone · ThinkPhone by motorola (1f2e3d4c) as phone-rear, Android phone · moto g60 (9a8b7c6d) as phone-rear-2',
    });
    expect(results.get('5.6.2')?.status).toBe('ok');
    expect(results.get('5.6.2')?.facts).toMatch(
      /^2 attempts with both clips of two phones; 2 real attempts on office-mbp with six clips or more; /u,
    );
    expect(results.get('5.6.3')).toEqual({ status: 'ok', facts: '1 view on office-mbp' });
    expect(results.get('5.6.4')).toEqual({
      status: 'ok',
      facts:
        '2 phones by installation: Android phone (installation 1f2e3d4c, model ThinkPhone by motorola), Android phone (installation 9a8b7c6d, model moto g60); of one name: Android phone',
    });
    // The counts name two devices of one label with their installations.
    const views = rig().filter((e) => e.kind === 'app.start');
    expect(roundReport(views, { days: 7, nowMs: NOW })).toMatch(/3 devices/u);
  });

  it('marks two phones under one label in a session, the failure T5.6 fixes, and leaves a build before T5.6', () => {
    const merged = rig().map((event) =>
      event.kind === 'rtc.paired'
        ? { ...event, data: { ...event.data, camera: 'phone-rear' } }
        : event,
    );
    expect(evaluate(merged, NOW).find((item) => item.id === '5.6.1')?.result.status).toBe('failed');
    // Before T5.6: no installation said, nothing to read.
    const before = rig().map((event) => ({
      ...event,
      device: {
        label: event.device.label,
        platform: event.device.platform,
        installed: event.device.installed,
      },
      data: { ...event.data, peerInstallation: undefined },
    }));
    const results = new Map(evaluate(before, NOW).map((item) => [item.id, item.result]));
    expect(results.get('5.6.1')?.status).toBe('none');
    expect(results.get('5.6.4')).toEqual({
      status: 'none',
      facts: 'no phone with an installation (a build before T5.6)',
    });
  });
});

describe('the checklist after T4.2', () => {
  /** A day of three solves with the phone paired, as the host's events tell it. */
  function remoteDay(): ReportEvent[] {
    const t0 = NOW - 3 * HOUR;
    const scope = (attempt: number) => ({ session: SESSION, attempt });
    const events: ReportEvent[] = [];
    for (let k = 1; k <= 3; k++) {
      const end = t0 + k * 60_000;
      for (const segment of ['scramble', 'solve']) {
        events.push(
          at(
            end - (segment === 'scramble' ? 20_000 : 0),
            'remote.cut',
            {
              outcome: 'sent',
              camera: 'phone-rear',
              peer: 'ThinkPhone',
              segment,
              reason: segment === 'scramble' ? 'armed' : 'ended',
              windowMs: 15_000,
              marginMs: k === 1 ? 640 : 500,
              waitedMs: 0,
              offsetMs: -2500.4,
              rttMs: 120,
              samples: 8,
              converged: k > 1,
            },
            LAPTOP,
            scope(k),
          ),
          at(
            end + 4000 - (segment === 'scramble' ? 18_000 : 0),
            'remote.clip',
            {
              camera: 'phone-rear',
              peer: 'ThinkPhone',
              segment,
              bytes: 3_000_000,
              mp4Bytes: 2_998_000,
              transferMs: 1500,
              bytesPerSecond: 2_000_000,
              resumedBytes: 0,
              late: false,
              kept: false,
              converged: k > 1,
              offsetMs: -2500.4,
              truncatedStart: false,
            },
            LAPTOP,
            scope(k),
          ),
        );
      }
      events.push(
        at(
          end + 4100,
          'attempt.done',
          { status: 'solved', timeMs: 12_000, clips: 4, settledMs: 4100, settled: true },
          LAPTOP,
          scope(k),
        ),
        at(
          end + 40_000,
          'upload.state',
          { state: 'done', files: 9, bytes: 12_000_000, sent: 12_000_000, tries: 9 },
          LAPTOP,
          scope(k),
        ),
      );
    }
    events.push(
      at(t0 + 4 * 60_000, 'clips.viewed', { clips: 4, local: 4, gyro: true }, LAPTOP),
      // The phone walked away during the fourth attempt's clip, and came back.
      at(t0 + 5 * 60_000, 'rtc.connected', { peer: 'ThinkPhone', reconnection: true }, LAPTOP),
      at(
        t0 + 5 * 60_000 + 3000,
        'remote.clip',
        {
          camera: 'phone-rear',
          segment: 'solve',
          bytes: 3_000_000,
          transferMs: 900,
          bytesPerSecond: 3_333_333,
          resumedBytes: 1_310_720,
          late: false,
        },
        LAPTOP,
        scope(4),
      ),
      // The fifth's given up, then attached late.
      at(
        t0 + 8 * 60_000,
        'remote.clip.missing',
        {
          camera: 'phone-rear',
          segment: 'solve',
          reason: 'wait',
          message: "no clip within 120 s of the attempt's end",
          afterEndMs: 120_000,
        },
        LAPTOP,
        scope(5),
      ),
      at(
        t0 + 9 * 60_000,
        'remote.clip.late',
        { camera: 'phone-rear', segment: 'solve', afterEndMs: 180_000, afterMissedMs: 60_000 },
        LAPTOP,
        scope(5),
      ),
      // Record remote cameras off, then on again before an attempt.
      at(t0 + 10 * 60_000, 'settings.changed', { key: 'recordRemoteCameras', value: false }),
      at(t0 + 11 * 60_000, 'settings.changed', { key: 'recordRemoteCameras', value: true }),
      at(
        t0 + 12 * 60_000,
        'remote.cut',
        { outcome: 'sent', camera: 'phone-rear', segment: 'scramble', marginMs: 500 },
        LAPTOP,
        scope(6),
      ),
    );
    return events;
  }

  it('ticks the remote clips from the host’s events: the cuts, the clips, the four clips, the nine files, the resumed transfer, the late clip, the switch', () => {
    const results = new Map(evaluate(remoteDay(), NOW).map((item) => [item.id, item.result]));
    const status = (id: string): string | undefined => results.get(id)?.status;
    const facts = (id: string): string => results.get(id)?.facts ?? '';

    expect(status('4.2.1')).toBe('ok');
    expect(facts('4.2.1')).toBe(
      '7 remote clips on office-mbp (phone-rear); 7 cuts sent, 2 before the clock sync converged, margin 500 ms; transfer 1.5 s at 2 MB/s (medians)',
    );
    expect(status('4.2.2')).toBe('ok');
    expect(facts('4.2.2')).toBe(
      '3 real attempts on office-mbp with four clips or more (3 with nothing left to come, 4.1 s after the end, median); 1 viewing on office-mbp of four clips or more',
    );
    expect(status('4.2.3')).toBe('ok');
    expect(facts('4.2.3')).toBe('3 uploads on office-mbp of nine files or more');
    expect(status('4.2.4')).toBe('ok');
    expect(facts('4.2.4')).toContain(
      '1 clip on office-mbp resumed in the middle of a file (1310720 bytes held, median)',
    );
    expect(status('4.2.5')).toBe('ok');
    expect(facts('4.2.5')).toBe(
      "1 clip on office-mbp given up (wait), 1 late clip on office-mbp attached 180 s after the attempt's end (median)",
    );
    expect(status('4.2.6')).toBe('ok');
    expect(facts('4.2.6')).toBe(
      '1 switch on office-mbp off, 1 switch on office-mbp on followed by a cut within the hour',
    );

    // None of it without the events; the failures mark 4.2.1.
    const empty = new Map(evaluate([], NOW).map((item) => [item.id, item.result.status]));
    for (const id of ['4.2.1', '4.2.2', '4.2.3', '4.2.4', '4.2.5', '4.2.6']) {
      expect(empty.get(id), id).toBe('none');
    }
    const withFailure = [
      ...remoteDay(),
      at(
        NOW - HOUR,
        'remote.cut',
        {
          outcome: 'failed',
          camera: 'phone-rear',
          segment: 'solve',
          reason: 'the phone is not recording',
        },
        LAPTOP,
        { session: SESSION, attempt: 7 },
      ),
    ];
    const failedResult = evaluate(withFailure, NOW).find((item) => item.id === '4.2.1')?.result;
    expect(failedResult?.status).toBe('failed');
    expect(failedResult?.facts).toContain(
      '1 failure on office-mbp: phone-rear solve: the phone is not recording',
    );
  });
});

describe('the checklist after T4.3', () => {
  /**
   * A day with the phone paired and its live preview on, as both devices' events tell it: a sync
   * check of the phone's camera failed then passed, the clips after it with its lag, the preview off
   * and on, and the clock sync converged for 25 minutes after a withdrawal.
   */
  function syncDay(): ReportEvent[] {
    const t0 = NOW - 4 * HOUR;
    const scope = (attempt: number) => ({ session: SESSION, attempt });
    const check = (offsetMs: number, outcome: string, extra: Record<string, unknown> = {}) => ({
      outcome,
      reason: outcome === 'ok' ? null : 'no-motion',
      message: outcome === 'ok' ? null : 'the camera saw no motion inside the rectangle',
      camera: 'phone-rear',
      offsetMs,
      spreadMs: 9.5,
      remote: true,
      peer: 'ThinkPhone',
      clockConverged: true,
      clockOffsetMs: -241.3,
      clockRttMs: 6.1,
      clockSamples: 12,
      ...extra,
    });
    const preview = (kind: string, tsMs: number, data: Record<string, unknown>) =>
      at(tsMs, kind, data, PHONE, { session: SESSION });
    const events: ReportEvent[] = [
      at(t0, 'sync.check', { outcome: 'ok', camera: 'laptop', offsetMs: 41.2, spreadMs: 7 }),
      at(t0 + 60_000, 'sync.check', check(0, 'failed')),
      at(t0 + 120_000, 'sync.check', check(112.4, 'ok')),
      preview('preview.started', t0 - 60_000, {
        width: 1920,
        height: 1080,
        scale: 5,
        maxKbps: 300,
        maxFps: 15,
        recordingSeconds: 0,
      }),
      // Off for five minutes, then on again: a span with the preview, then one without.
      at(t0 + 10 * 60_000, 'settings.changed', { key: 'livePreviewFromPhones', value: false }),
      preview('preview.stopped', t0 + 10 * 60_000 + 200, {
        why: 'off',
        seconds: 660,
        frames: 9800,
        fps: 14.8,
        kbps: 210,
        encodeMsPerFrame: 3.2,
        encoder: 'ExternalEncoder',
        cpuLimitedShare: 0.02,
        recordingSeconds: 660,
        recordingFps: 28.9,
        recordingFpsMin: 26,
        recordingDropped: 4,
      }),
      at(t0 + 15 * 60_000, 'settings.changed', { key: 'livePreviewFromPhones', value: true }),
      preview('preview.started', t0 + 15 * 60_000 + 200, {
        width: 1920,
        height: 1080,
        scale: 5,
        maxKbps: 300,
        maxFps: 15,
        recordingSeconds: 300,
        recordingFps: 29.9,
        recordingFpsMin: 29,
        recordingDropped: 0,
      }),
    ];
    // The phone's clips of the three solves after the check: its lag.
    for (let k = 1; k <= 3; k++) {
      for (const segment of ['scramble', 'solve']) {
        events.push(
          at(
            t0 + (3 + k) * 60_000,
            'remote.clip',
            { camera: 'phone-rear', segment, late: false, syncResidualMs: 112.4 },
            LAPTOP,
            scope(k),
          ),
        );
      }
    }
    // One clip before the check: none.
    events.push(
      at(
        t0 + 30_000,
        'remote.clip',
        { camera: 'phone-rear', segment: 'solve', late: false, syncResidualMs: null },
        LAPTOP,
        scope(0),
      ),
    );
    // The clock sync: withdrawn once, then converged for 25 minutes of minute records.
    const clock = (tsMs: number, why: string, converged: boolean) =>
      at(tsMs, 'rtc.clock', { camera: 'phone-rear', peer: 'ThinkPhone', why, converged });
    events.push(
      clock(t0 + 20 * 60_000, 'converged', true),
      clock(t0 + 22 * 60_000, 'withdrawn', false),
      clock(t0 + 23 * 60_000, 'syncing', false),
      clock(t0 + 24 * 60_000, 'converged', true),
    );
    for (let m = 1; m <= 25; m++) {
      events.push(clock(t0 + (24 + m) * 60_000, 'minute', true));
    }
    return events;
  }

  it('ticks the remote sync check, the lag its clips take, the preview and what it cost, and twenty minutes converged', () => {
    const results = new Map(evaluate(syncDay(), NOW).map((item) => [item.id, item.result]));
    const status = (id: string): string | undefined => results.get(id)?.status;
    const facts = (id: string): string => results.get(id)?.facts ?? '';

    expect(status('4.3.1')).toBe('ok');
    expect(facts('4.3.1')).toBe(
      "1 check on office-mbp of a phone's camera passed (phone-rear): lag 112.4 ms, spread 9.5 ms, 1 with the clock sync converged, its round trip 6.1 ms (medians); the MacBook's own camera 41.2 ms; 1 failed check on office-mbp: the camera saw no motion inside the rectangle",
    );
    expect(status('4.3.2')).toBe('ok');
    expect(facts('4.3.2')).toBe(
      '6 remote clips on office-mbp of 7 with the lag of a check (112 ms)',
    );
    expect(status('4.3.3')).toBe('ok');
    expect(facts('4.3.3')).toBe(
      '2 previews on ThinkPhone sent (1920×1080 / 5; at most 300 kbps and 15 fps)',
    );
    expect(status('4.3.4')).toBe('ok');
    expect(facts('4.3.4')).toBe(
      'the recording at 28.9 fps with the preview (least 26, 4 frames dropped), 29.9 fps without (least 29, 0 dropped), over 1 and 1 spans; the preview 14.8 fps at 210 kbps, 3.2 ms a frame (ExternalEncoder), the CPU holding it back 0.02 of the time (medians)',
    );
    expect(status('4.3.5')).toBe('ok');
    expect(facts('4.3.5')).toBe(
      'the clock sync converged for 25 minutes at the longest, 1 withdrawal; 7 remote clips on office-mbp',
    );

    // None of it without the events; a phone's check that only failed marks 4.3.1; less than twenty
    // minutes converged leaves 4.3.5.
    const empty = new Map(evaluate([], NOW).map((item) => [item.id, item.result.status]));
    for (const id of ['4.3.1', '4.3.2', '4.3.3', '4.3.4', '4.3.5']) {
      expect(empty.get(id), id).toBe('none');
    }
    const onlyFailed = syncDay().filter(
      (e) => !(e.kind === 'sync.check' && e.data['remote'] === true && e.data['outcome'] === 'ok'),
    );
    expect(evaluate(onlyFailed, NOW).find((item) => item.id === '4.3.1')?.result.status).toBe(
      'failed',
    );
    const short = syncDay().filter(
      (e) => !(e.kind === 'rtc.clock' && e.tsMs > NOW - 4 * HOUR + 40 * 60_000),
    );
    const shortResult = evaluate(short, NOW).find((item) => item.id === '4.3.5')?.result;
    expect(shortResult?.status).toBe('none');
    expect(shortResult?.facts).toContain('converged for 16 minutes at the longest');
  });
});

describe('the checklist after T4', () => {
  const NEXT = 'e1f2a3b4-5c6d-4e7f-8a9b-0c1d2e3f4a5b';
  const MOTO = { label: 'Moto g60', platform: 'Android', installed: false };

  /**
   * A day on the desk rig, as both devices' events tell it: the ThinkPhone paired and synced, both
   * sync checks, twenty attempts with four clips while the clock sync stays converged for 25
   * minutes, the viewer and its download, the preview off and on, a walk out of reach, the Wi-Fi off
   * for three minutes, New session right after a solve with the phone held for its last clip, and a
   * second phone in the next session.
   */
  function rigDay(): ReportEvent[] {
    const t0 = NOW - 5 * HOUR;
    const MIN = 60_000;
    const scope = (attempt: number, session = SESSION) => ({ session, attempt });
    const clip = (tsMs: number, attempt: number, segment: string, extra = {}) =>
      at(
        tsMs,
        'remote.clip',
        { camera: 'phone-rear', peer: 'ThinkPhone', segment, late: false, ...extra },
        LAPTOP,
        scope(attempt),
      );
    const done = (tsMs: number, attempt: number, clips: number, session = SESSION) =>
      at(
        tsMs,
        'attempt.done',
        { status: 'solved', clips, settled: true, settledMs: 4200, gyroSamples: 250 },
        LAPTOP,
        scope(attempt, session),
      );
    const events: ReportEvent[] = [
      // Paired, its live picture over the preview, synced 12 s later.
      at(t0, 'rtc.paired', { peer: 'ThinkPhone', camera: 'phone-rear', ms: 1800 }, LAPTOP, {
        session: SESSION,
      }),
      at(t0 + 200, 'rtc.paired', { host: 'office-mbp', ms: 1900 }, PHONE),
      at(t0 + 3000, 'preview.started', { width: 1920, height: 1080, scale: 5 }, PHONE),
      at(
        t0 + 12_000,
        'rtc.clock',
        { camera: 'phone-rear', why: 'converged', converged: true, rttMs: 6.2 },
        LAPTOP,
      ),
      // Both checks.
      at(
        t0 + MIN,
        'sync.check',
        { outcome: 'ok', camera: 'laptop', offsetMs: 38.3, spreadMs: 51.2 },
        LAPTOP,
        { session: SESSION },
      ),
      at(
        t0 + 2 * MIN,
        'sync.check',
        { outcome: 'ok', camera: 'phone-rear', offsetMs: 112.4, spreadMs: 9.5, remote: true },
        LAPTOP,
        { session: SESSION },
      ),
    ];
    // Twenty attempts, a minute apart, each with the phone's two clips (its lag) and ten files up.
    for (let k = 1; k <= 20; k++) {
      const end = t0 + (2 + k) * MIN;
      events.push(
        clip(end + 3000, k, 'scramble', { syncResidualMs: 112.4 }),
        clip(end + 4000, k, 'solve', { syncResidualMs: 112.4 }),
        done(end + 4200, k, 4),
        at(end + 40_000, 'upload.state', { state: 'done', files: 10 }, LAPTOP, scope(k)),
      );
    }
    // The clock sync's minute records: converged for 25 minutes.
    for (let m = 1; m <= 25; m++) {
      events.push(
        at(
          t0 + 12_000 + m * MIN,
          'rtc.clock',
          { camera: 'phone-rear', why: 'minute', converged: true },
          LAPTOP,
        ),
      );
    }
    events.push(
      // The viewer, and Download: four clips, their frame times, gyro.json and attempt.json.
      at(t0 + 26 * MIN, 'clips.viewed', { clips: 4, local: 4, gyro: true }, LAPTOP),
      at(t0 + 26 * MIN + 5000, 'files.downloaded', { what: 'clips', files: 10 }, LAPTOP),
      // The live preview off for a minute, then on.
      at(t0 + 27 * MIN, 'settings.changed', { key: 'livePreviewFromPhones', value: false }),
      at(t0 + 27 * MIN + 300, 'preview.stopped', { why: 'off', seconds: 1600 }, PHONE),
      at(t0 + 28 * MIN, 'settings.changed', { key: 'livePreviewFromPhones', value: true }),
      at(t0 + 28 * MIN + 300, 'preview.started', { width: 1920, height: 1080, scale: 5 }, PHONE),
      // A walk out of reach right after attempt 21: back 40 s later, its clip resumed.
      done(t0 + 30 * MIN - 10_000, 21, 2),
      at(t0 + 30 * MIN, 'rtc.disconnected', { reason: 'the connection failed' }, LAPTOP),
      at(t0 + 30 * MIN + 40_000, 'rtc.connected', { reconnection: true }, LAPTOP),
      clip(t0 + 30 * MIN + 43_000, 21, 'solve', { resumedBytes: 1_310_720 }),
      // The Wi-Fi off for three minutes after attempt 22: given up, back, late.
      at(
        t0 + 33 * MIN,
        'remote.clip.missing',
        { camera: 'phone-rear', segment: 'solve', reason: 'wait', afterEndMs: 120_000 },
        LAPTOP,
        scope(22),
      ),
      at(t0 + 33 * MIN + 30_000, 'rtc.disconnected', { reason: 'the connection failed' }, LAPTOP),
      at(t0 + 34 * MIN, 'rtc.connected', { reconnection: true }, LAPTOP),
      clip(t0 + 34 * MIN + 5000, 22, 'solve', { late: true }),
      at(
        t0 + 34 * MIN + 5000,
        'remote.clip.late',
        { camera: 'phone-rear', segment: 'solve', afterEndMs: 185_000, afterMissedMs: 65_000 },
        LAPTOP,
        scope(22),
      ),
      // New session 1.5 s after attempt 30's end: its solve clip comes 3 s after, then the phone
      // is let go, and paired again to the new session.
      at(t0 + 40 * MIN + 1500, 'session.started', { hardware: '0.5' }, LAPTOP, {
        session: NEXT,
      }),
      clip(t0 + 40 * MIN + 4500, 30, 'solve'),
      done(t0 + 40 * MIN + 4700, 30, 4),
      at(t0 + 40 * MIN + 4800, 'rtc.disconnected', { reason: 'the session ended' }, LAPTOP),
      at(t0 + 42 * MIN, 'rtc.paired', { peer: 'ThinkPhone', camera: 'phone-rear' }, LAPTOP, {
        session: NEXT,
      }),
      // The second phone, in the new session: six clips an attempt, fourteen files.
      at(t0 + 43 * MIN, 'rtc.paired', { peer: 'Moto g60', camera: 'phone-rear-2' }, LAPTOP, {
        session: NEXT,
      }),
      at(t0 + 43 * MIN + 200, 'rtc.paired', { host: 'office-mbp' }, MOTO),
      done(t0 + 45 * MIN, 1, 6, NEXT),
      at(
        t0 + 45 * MIN + 40_000,
        'upload.state',
        { state: 'done', files: 14 },
        LAPTOP,
        scope(1, NEXT),
      ),
    );
    return events;
  }

  it('ticks the desk rig from both devices’ events: paired, both checks, three solves, the viewer, the preview, twenty minutes, a walk, the Wi-Fi off, New session, a second phone', () => {
    const results = new Map(evaluate(rigDay(), NOW).map((item) => [item.id, item.result]));
    const status = (id: string): string | undefined => results.get(id)?.status;
    const facts = (id: string): string => results.get(id)?.facts ?? '';

    expect(status('4.4.1')).toBe('ok');
    expect(facts('4.4.1')).toBe(
      '3 pairings on office-mbp, 1 synced within five minutes, 12 s after the pairing, round trip 6.2 ms (medians); 2 live previews on ThinkPhone sent',
    );
    expect(status('4.4.2')).toBe('ok');
    expect(facts('4.4.2')).toBe(
      "both passed in 1 session: the MacBook's camera lags 38.3 ms (±51.2), the phone's 112.4 ms (±9.5) (medians)",
    );
    expect(status('4.4.3')).toBe('ok');
    expect(facts('4.4.3')).toBe(
      "21 attempts in one session with four clips or more and nothing left to come (4.2 s after the end, median); 40 remote clips on office-mbp with the phone's lag; 21 uploads on office-mbp with every file",
    );
    expect(status('4.4.4')).toBe('ok');
    expect(facts('4.4.4')).toBe(
      '1 viewing on office-mbp of four clips or more; 1 download on office-mbp of nine files or more (10)',
    );
    expect(status('4.4.5')).toBe('ok');
    expect(facts('4.4.5')).toBe(
      '1 switch on office-mbp off, 1 preview on ThinkPhone stopped by it, 1 preview on ThinkPhone started again after one',
    );
    expect(status('4.4.6')).toBe('ok');
    expect(facts('4.4.6')).toBe(
      'the clock sync converged for 25 minutes at the longest, 0 withdrawals; 20 of the 20 attempts in that stretch with four clips or more',
    );
    expect(status('4.4.7')).toBe('ok');
    expect(facts('4.4.7')).toBe(
      '2 reconnections on office-mbp, 35 s after the drop (median), 2 followed by a clip within two minutes; 1 clip on office-mbp resumed in the middle of a file',
    );
    expect(status('4.4.8')).toBe('ok');
    expect(facts('4.4.8')).toBe(
      "1 clip on office-mbp given up after the two minutes, 1 late clip on office-mbp attached 185 s after the attempt's end (median), 1 once the phone was back",
    );
    expect(status('4.4.9')).toBe('ok');
    expect(facts('4.4.9')).toBe(
      "1 clip of an ended session stored after New session, 3 s after it (median); 1 camera let go once the session's clips were in, 0 after the 15 s; 1 paired again within half an hour",
    );
    expect(status('4.4.10')).toBe('ok');
    expect(facts('4.4.10')).toBe(
      '1 second camera on office-mbp paired (phone-rear-2); 1 real attempt on office-mbp with six clips or more; 1 upload on office-mbp with every file',
    );

    // None of it without the events.
    const empty = new Map(evaluate([], NOW).map((item) => [item.id, item.result.status]));
    for (const id of CHECKLIST.map((item) => item.id).filter((id) => id.startsWith('4.4.'))) {
      expect(empty.get(id), id).toBe('none');
    }
  });

  it('marks a phone check that only failed, and a phone let go before its last clips; leaves short stretches, too few solves and a download of the laptop’s clips alone', () => {
    const resultOf = (events: ReportEvent[], id: string) =>
      evaluate(events, NOW).find((item) => item.id === id)?.result;

    // The phone's check failed, never passed: ❗.
    const checkFailed = rigDay().map((e) =>
      e.kind === 'sync.check' && e.data['remote'] === true
        ? {
            ...e,
            data: {
              ...e.data,
              outcome: 'failed',
              reason: 'no-motion',
              message: 'the camera saw no motion inside the rectangle',
            },
          }
        : e,
    );
    expect(resultOf(checkFailed, '4.4.2')).toEqual({
      status: 'failed',
      facts:
        "both passed in 0 sessions: the MacBook's camera lags ? ms (±?), the phone's ? ms (±?) (medians); 1 failed check on office-mbp of a phone's camera: the camera saw no motion inside the rectangle",
    });

    // New session let the phone go after the 15 s, its last clip given up: ❗.
    const lost = rigDay()
      .filter((e) => !(e.kind === 'remote.clip' && e.attempt === 30))
      .map((e) =>
        e.kind === 'rtc.disconnected' && e.data['reason'] === 'the session ended'
          ? {
              ...e,
              data: { reason: 'the session ended; its last clips did not come within 15 s' },
            }
          : e,
      );
    expect(resultOf(lost, '4.4.9')?.status).toBe('failed');
    expect(resultOf(lost, '4.4.9')?.facts).toContain('0 clips of an ended session');

    // Ten minutes converged, two solves, a download of five files: not yet.
    const short = rigDay().filter(
      (e) => !(e.kind === 'rtc.clock' && e.tsMs > NOW - 5 * HOUR + 11 * 60_000),
    );
    expect(resultOf(short, '4.4.6')).toEqual({
      status: 'none',
      facts:
        'the clock sync converged for 10 minutes at the longest, 0 withdrawals; 8 of the 8 attempts in that stretch with four clips or more',
    });
    const twoSolves = rigDay().filter(
      (e) => !(e.kind === 'attempt.done' && e.session === SESSION && (e.attempt ?? 0) > 2),
    );
    expect(resultOf(twoSolves, '4.4.3')?.status).toBe('none');
    const laptopOnly = rigDay().map((e) =>
      e.kind === 'files.downloaded' ? { ...e, data: { what: 'clips', files: 6 } } : e,
    );
    expect(resultOf(laptopOnly, '4.4.4')).toEqual({
      status: 'none',
      facts: 'viewed, but no download of nine files or more',
    });
  });
});

describe('the checklist after T5.1', () => {
  /**
   * A day on the rig after T5.1, as the host's minute records of its phones tell it: the ThinkPhone
   * for 25 minutes, its focus soft for two of them then good again, its pressure from nominal to fair
   * from its thermals, the frame rate dropped once; the Moto g60 for 5 minutes, unplugged from 18% to
   * 9%, without the pressure API; and the pictures switched to tiles and back.
   */
  function healthDay(): ReportEvent[] {
    const t0 = NOW - 3 * HOUR;
    const MIN = 60_000;
    const minute = (tsMs: number, peer: string, report: Record<string, unknown> | null) =>
      at(tsMs, 'rtc.clock', {
        camera: peer === 'ThinkPhone' ? 'phone-rear' : 'phone-rear-2',
        peer,
        why: 'minute',
        converged: true,
        report,
      });
    const events: ReportEvent[] = [
      // A host of 0.4.0 recorded no report: not evidence.
      minute(t0 - 10 * MIN, 'ThinkPhone', null),
    ];
    for (let m = 0; m <= 25; m++) {
      events.push(
        minute(t0 + m * MIN, 'ThinkPhone', {
          fps: m === 20 ? 22.1 : 29.9,
          sharpness: m === 5 || m === 6 ? 9.5 : 41.2,
          soft: m === 5 || m === 6,
          recording: true,
          batteryLevel: 0.83,
          batteryCharging: true,
          thermal: m === 20 ? 'throttled' : 'ok',
          pressure: m < 15 ? 'nominal' : 'fair',
          pressureSource: 'thermals',
          ageMs: 1200,
        }),
      );
    }
    for (let m = 0; m <= 5; m++) {
      events.push(
        minute(t0 + (30 + m) * MIN, 'Moto g60', {
          fps: 30,
          sharpness: 55,
          soft: false,
          recording: true,
          batteryLevel: Math.round((0.18 - m * 0.018) * 1000) / 1000,
          batteryCharging: false,
          thermal: 'ok',
          pressure: null,
          pressureSource: null,
          ageMs: 900,
        }),
      );
    }
    events.push(
      at(t0 + 40 * MIN, 'settings.changed', { key: 'remotePictures', value: 'tiles' }),
      at(t0 + 42 * MIN, 'settings.changed', { key: 'remotePictures', value: 'equal' }),
    );
    return events;
  }

  it("ticks the phones' pictures and their health from the host's minute records, and the switch to tiles and back", () => {
    const results = new Map(evaluate(healthDay(), NOW).map((item) => [item.id, item.result]));
    const status = (id: string): string | undefined => results.get(id)?.status;
    const facts = (id: string): string => results.get(id)?.facts ?? '';

    expect(status('5.1.1')).toBe('ok');
    expect(facts('5.1.1')).toBe(
      'ThinkPhone: 26 reports, 29.9 fps, sharpness 41.2, battery 83% (medians); Moto g60: 6 reports, 30 fps, sharpness 55, battery 14% (medians)',
    );
    expect(status('5.1.2')).toBe('ok');
    expect(facts('5.1.2')).toBe(
      'ThinkPhone: soft in 2 of 26 reports (sharpness 9.5 at the least), good again after',
    );
    expect(status('5.1.3')).toBe('ok');
    expect(facts('5.1.3')).toBe('Moto g60: 6 reports unplugged under 20%, 9% at the least');
    expect(status('5.1.4')).toBe('ok');
    expect(facts('5.1.4')).toBe(
      'ThinkPhone: 25 minutes of reports, pressure nominal (15), fair (11) from thermals, the frame rate dropped in 1; Moto g60: 5 minutes of reports, no pressure (the API absent or refused), the frame rate dropped in 0',
    );
    expect(status('5.1.5')).toBe('ok');
    expect(facts('5.1.5')).toBe('1 switch on office-mbp to tiles, 1 back to the same size');

    // Nothing of it without the events, nor from a host of 0.4.0 (no report in its records).
    const empty = new Map(evaluate([], NOW).map((item) => [item.id, item.result.status]));
    const old = new Map(
      evaluate(
        healthDay().map((e) =>
          e.kind === 'rtc.clock' ? { ...e, data: { ...e.data, report: null } } : e,
        ),
        NOW,
      ).map((item) => [item.id, item.result]),
    );
    for (const id of ['5.1.1', '5.1.2', '5.1.3', '5.1.4']) {
      expect(empty.get(id), id).toBe('none');
      expect(old.get(id)?.status, id).toBe('none');
    }
    expect(old.get('5.1.1')?.facts).toBe("no phone's report in an rtc.clock event");
    expect(empty.get('5.1.5')).toBe('none');

    // One phone only, its focus never good again, the switch never back: not yet.
    const resultOf = (events: ReportEvent[], id: string) =>
      evaluate(events, NOW).find((item) => item.id === id)?.result;
    const thinkPhone = healthDay().filter((e) => e.data['peer'] !== 'Moto g60');
    expect(resultOf(thinkPhone, '5.1.1')?.status).toBe('none');
    expect(resultOf(thinkPhone, '5.1.3')?.facts).toBe('no phone reported under 20% unplugged');
    const stillSoft = healthDay().filter(
      (e) =>
        !(
          e.kind === 'rtc.clock' &&
          e.data['peer'] === 'ThinkPhone' &&
          e.tsMs > NOW - 3 * HOUR + 6 * 60_000
        ),
    );
    expect(resultOf(stillSoft, '5.1.2')).toEqual({
      status: 'none',
      facts:
        'ThinkPhone: soft in 2 of 7 reports (sharpness 9.5 at the least), not good again after',
    });
    const stuck = healthDay().filter(
      (e) => !(e.kind === 'settings.changed' && e.data['value'] === 'equal'),
    );
    expect(resultOf(stuck, '5.1.5')).toEqual({
      status: 'none',
      facts: 'switched to tiles, never back',
    });
  });
});

describe('the checklist after T5.2', () => {
  const MOTO = { label: 'Moto g60', platform: 'Android', installed: false };

  /**
   * An evening of the remote controls after T5.2: the MacBook sets the Moto g60's focus, a distance,
   * Reset to auto, the zoom and the torch (one change unanswered on the way); the Moto's focus drifts
   * twice, set back, then left with Keep the camera's modes off and reset from the MacBook; the
   * ThinkPhone's controls set and a drift of its own; the ThinkPhone as a host, its own camera's
   * drift set back.
   */
  function controlsEvening(): ReportEvent[] {
    const t0 = NOW - 2 * HOUR;
    const MIN = 60_000;
    const change = (tsMs: number, peer: string, set: string, outcome = 'ok') =>
      at(tsMs, 'remote.controls', {
        camera: peer === 'Moto g60' ? 'phone-rear' : 'phone-rear-2',
        peer,
        set,
        outcome,
        message: outcome === 'ok' ? null : 'The phone did not answer.',
        ms: 40,
      });
    const drift = (
      tsMs: number,
      device: typeof PHONE,
      reapplied: boolean,
      role = 'camera-device',
    ) =>
      at(
        tsMs,
        'controls.drift',
        {
          camera: 'phone-rear',
          role,
          deviceLabel: 'camera 0, facing back',
          drift: { focusMode: 'continuous → manual' },
          controls: 'focusMode',
          reapplied,
          gaveUp: false,
          keep: reapplied,
        },
        device,
      );
    return [
      change(t0, 'Moto g60', 'focusMode'),
      change(t0 + 10_000, 'Moto g60', 'focusDistance'),
      change(t0 + 20_000, 'Moto g60', 'zoom', 'no-answer'),
      change(t0 + 30_000, 'Moto g60', 'reset'),
      change(t0 + 40_000, 'Moto g60', 'zoom'),
      change(t0 + 50_000, 'Moto g60', 'torch'),
      drift(t0 + 2 * MIN, MOTO, true),
      at(t0 + 3 * MIN, 'settings.changed', { key: 'keepCameraModes', value: false }, MOTO),
      drift(t0 + 4 * MIN, MOTO, false),
      change(t0 + 4 * MIN + 5000, 'Moto g60', 'focusMode'),
      change(t0 + 10 * MIN, 'ThinkPhone', 'focusMode'),
      drift(t0 + 11 * MIN, PHONE, true),
      drift(t0 + 20 * MIN, PHONE, true, 'host'),
    ];
  }

  it('ticks the controls set from the MacBook, the drifts set back and left, the second phone and a host’s own camera', () => {
    const results = new Map(evaluate(controlsEvening(), NOW).map((item) => [item.id, item.result]));
    const status = (id: string): string | undefined => results.get(id)?.status;
    const facts = (id: string): string => results.get(id)?.facts ?? '';

    expect(status('5.2.1')).toBe('ok');
    expect(facts('5.2.1')).toBe(
      'Moto g60: focusDistance, focusMode, reset, torch, zoom answered; zoom no-answer; ThinkPhone: focusMode answered, not Reset to auto, the zoom, the torch',
    );
    expect(status('5.2.2')).toBe('ok');
    expect(facts('5.2.2')).toBe('2 drifts on Moto g60, ThinkPhone set back (focusMode)');
    expect(status('5.2.3')).toBe('ok');
    expect(facts('5.2.3')).toBe(
      '1 switch on Moto g60 off, 1 drift on Moto g60 left, 1 reset from the MacBook after',
    );
    expect(status('5.2.4')).toBe('ok');
    expect(facts('5.2.4')).toBe(
      'controls set on Moto g60, ThinkPhone; drifts on Moto g60, ThinkPhone',
    );
    expect(status('5.2.5')).toBe('ok');
    expect(facts('5.2.5')).toBe('1 drift on ThinkPhone, 1 set back');

    // Nothing of it without the events.
    const empty = new Map(evaluate([], NOW).map((item) => [item.id, item.result]));
    for (const id of ['5.2.1', '5.2.2', '5.2.3', '5.2.4', '5.2.5']) {
      expect(empty.get(id)?.status, id).toBe('none');
    }
    expect(empty.get('5.2.1')?.facts).toBe('no change of a phone’s controls from the MacBook');

    // Only unanswered changes: a failure; the drift left but never reset: not yet; one phone: not yet.
    const resultOf = (events: ReportEvent[], id: string) =>
      evaluate(events, NOW).find((item) => item.id === id)?.result;
    const unanswered = controlsEvening().filter(
      (e) => !(e.kind === 'remote.controls' && e.data['outcome'] === 'ok'),
    );
    expect(resultOf(unanswered, '5.2.1')).toEqual({
      status: 'failed',
      facts:
        'Moto g60: nothing answered, not the focus, Reset to auto, the zoom, the torch; zoom no-answer',
    });
    const notReset = controlsEvening().filter(
      (e) => !(e.kind === 'remote.controls' && e.tsMs > NOW - 2 * HOUR + 4 * 60_000),
    );
    expect(resultOf(notReset, '5.2.3')?.status).toBe('none');
    const motoOnly = controlsEvening().filter((e) => e.device.label !== 'ThinkPhone');
    expect(resultOf(motoOnly, '5.2.4')?.status).toBe('none');
  });
});

describe('the checklist after T5.2a', () => {
  const MOTO = { label: 'Moto g60', platform: 'Android', installed: false };
  const MIN = 60_000;
  const t0 = NOW - 2 * HOUR;

  /** A change of the Moto g60's controls from the MacBook, answered. */
  const change = (tsMs: number, set: string) =>
    at(tsMs, 'remote.controls', {
      camera: 'phone-rear',
      peer: 'Moto g60',
      set,
      outcome: 'ok',
      message: null,
      ms: 40,
    });
  /** The Moto g60's watchdog's drift, with its baseline (none from a build before T5.2a). */
  const drift = (
    tsMs: number,
    changes: Record<string, string>,
    outcome: { reapplied?: boolean; gaveUp?: boolean } = {},
    baseline: string | null = 'reading',
  ) =>
    at(
      tsMs,
      'controls.drift',
      {
        camera: 'phone-rear',
        role: 'camera-device',
        deviceLabel: 'camera 0, facing back',
        drift: changes,
        controls: Object.keys(changes).join(', '),
        reapplied: outcome.reapplied ?? true,
        gaveUp: outcome.gaveUp ?? false,
        keep: true,
        ...(baseline === null ? {} : { baseline }),
      },
      MOTO,
    );

  /**
   * An evening after T5.2a: the MacBook sets the Moto g60's focus and a distance, held; its exposure
   * and a time, held; the torch on and off, the focus set back once by the watchdog; Reset to auto;
   * the focus provoked to manual from the console, set back. The MacBook's minute records of the
   * phone throughout.
   */
  function readingsEvening(): ReportEvent[] {
    const events: ReportEvent[] = [];
    for (let m = 0; m <= 10; m++) {
      events.push(
        at(t0 + m * MIN, 'rtc.clock', {
          camera: 'phone-rear',
          peer: 'Moto g60',
          why: 'minute',
          converged: true,
        }),
      );
    }
    events.push(
      change(t0, 'focusMode'),
      change(t0 + 10_000, 'focusDistance'),
      change(t0 + 3 * MIN, 'exposureMode'),
      change(t0 + 3 * MIN + 10_000, 'exposureTime'),
      change(t0 + 6 * MIN, 'torch'),
      drift(t0 + 6 * MIN + 5000, {
        focusMode: 'manual → continuous',
        focusDistance: '8.333333333333334 → 0.5',
      }),
      change(t0 + 7 * MIN, 'torch'),
      change(t0 + 8 * MIN, 'reset'),
      drift(t0 + 9 * MIN, { focusMode: 'continuous → manual' }, {}, 'applied'),
    );
    return events;
  }

  it('ticks a focus and an exposure held two minutes, the torch with the focus kept, and a real drift caught', () => {
    const results = new Map(evaluate(readingsEvening(), NOW).map((item) => [item.id, item.result]));
    expect(results.get('5.2a.1')).toEqual({
      status: 'ok',
      facts: 'Moto g60: 1 set, 1 held two minutes without a drift',
    });
    expect(results.get('5.2a.2')).toEqual({
      status: 'ok',
      facts: 'Moto g60: 2 set, 1 held two minutes without a drift',
    });
    expect(results.get('5.2a.3')).toEqual({
      status: 'ok',
      facts:
        '2 torch changes on office-mbp with the focus set (Moto g60): the focus set back after 1 (focusMode, focusDistance), given up after 0',
    });
    expect(results.get('5.2a.4')).toEqual({
      status: 'ok',
      facts: '1 drift on Moto g60, 1 set back: focusMode continuous → manual (applied)',
    });

    // Nothing of it without the events.
    const empty = new Map(evaluate([], NOW).map((item) => [item.id, item.result]));
    for (const id of ['5.2a.1', '5.2a.2', '5.2a.3', '5.2a.4']) {
      expect(empty.get(id)?.status, id).toBe('none');
    }
    expect(empty.get('5.2a.1')?.facts).toBe('no focus distance set on a phone from the MacBook');
    expect(empty.get('5.2a.4')?.facts).toBe(
      'no drift of an automatic mode on a phone of a build after T5.2a',
    );
  });

  it('marks the false drifts of a build after T5.2a, and leaves those of a build before it', () => {
    const resultOf = (events: ReportEvent[], id: string) =>
      evaluate(events, NOW).find((item) => item.id === id)?.result;
    // The distance called a drift four seconds after it was set, as the Moto g60 did on 2026-10-10.
    const falseDrift = (baseline: string | null) => [
      ...readingsEvening(),
      drift(t0 + 14_000, { focusDistance: '0.12 → 8.333333333333334' }, {}, baseline),
    ];
    expect(resultOf(falseDrift('reading'), '5.2a.1')).toEqual({
      status: 'failed',
      facts:
        'Moto g60: 1 set, 0 held two minutes without a drift; a drift within them after 1: focusDistance 0.12 → 8.333333333333334 (reading)',
    });
    expect(resultOf(falseDrift(null), '5.2a.1')).toEqual({
      status: 'none',
      facts:
        'Moto g60: 1 set, 0 held two minutes without a drift; a drift within them after 1: focusDistance 0.12 → 8.333333333333334 (a build before T5.2a)',
    });
    // The phone gone before the two minutes were up: not held.
    const gone = readingsEvening().filter(
      (e) => !(e.kind === 'rtc.clock' && e.tsMs > t0 + MIN && e.tsMs <= t0 + 5 * MIN),
    );
    expect(resultOf(gone, '5.2a.1')?.status).toBe('none');
    // The focus given up after the torch: a failure.
    const givenUp = [
      ...readingsEvening(),
      drift(
        t0 + 7 * MIN + 30_000,
        { focusMode: 'manual → continuous' },
        { reapplied: false, gaveUp: true },
      ),
    ];
    expect(resultOf(givenUp, '5.2a.3')?.status).toBe('failed');
    // The provoked drift from a build before T5.2a: not the evidence.
    const before = readingsEvening().map((e) =>
      e.kind === 'controls.drift'
        ? {
            ...e,
            data: Object.fromEntries(Object.entries(e.data).filter(([key]) => key !== 'baseline')),
          }
        : e,
    );
    expect(resultOf(before, '5.2a.4')?.status).toBe('none');
  });
});

describe('the checklist after T5.3', () => {
  const MIN = 60_000;
  const t0 = NOW - 4 * HOUR;
  /** Attempt `i`'s solve clip, saved a minute after the last. */
  const clipAt = (i: number): number => t0 + i * MIN;

  /**
   * An evening on the rig after T5.3, as the MacBook's events tell it: both checks with their
   * anchors (and an earlier check of the phone's without a clear peak); forty-two solves, the
   * laptop's motion lag 5 ms over its check's, the phone's 1.8; the laptop's capture latency drifts by
   * 74.6 ms before attempt 38, the recording restarts after attempt 39 and recovers, so that the
   * solve clips of 38 and 39 lag 80 ms more; the phone's latency in each minute's record, and one
   * drift of its own.
   */
  function latencyEvening(): ReportEvent[] {
    const scope = (attempt?: number) => ({ session: SESSION, attempt });
    const check = (tsMs: number, data: Record<string, unknown>) =>
      at(
        tsMs,
        'sync.check',
        { outcome: 'ok', spreadMs: 40, matched: 9, of: 10, kept: 7, wide: false, ...data },
        LAPTOP,
        scope(),
      );
    const events: ReportEvent[] = [
      check(t0 - 3 * MIN, {
        camera: 'laptop',
        offsetMs: 58.4,
        motionPeakMs: 63.1,
        motionSpreadMs: 30,
        captureLatencyMs: 9.2,
      }),
      check(t0 - 2 * MIN, {
        camera: 'phone-rear',
        remote: true,
        peer: 'Moto g60',
        offsetMs: 28,
        motionPeakMs: null,
        motionSpreadMs: null,
        captureLatencyMs: 25,
      }),
      check(t0 - MIN, {
        camera: 'phone-rear',
        remote: true,
        peer: 'Moto g60',
        offsetMs: 30.2,
        motionPeakMs: 41.5,
        motionSpreadMs: 35,
        captureLatencyMs: 25,
      }),
    ];
    for (let i = 1; i <= 42; i++) {
      const late = i === 38 || i === 39;
      events.push(
        // A scramble clip has no motion lag: not a solve's.
        at(
          clipAt(i) - 20_000,
          'clip.saved',
          {
            segment: 'scramble',
            camera: 'laptop',
            syncResidualMs: 58.4,
            captureLatencyMs: { p50: 9.2, p95: 12, basis: 'timestamp' },
            motionLagMs: null,
          },
          LAPTOP,
          scope(i),
        ),
        at(
          clipAt(i),
          'clip.saved',
          {
            segment: 'solve',
            camera: 'laptop',
            syncResidualMs: 58.4,
            captureLatencyMs: { p50: late ? 84 : 9.2, p95: late ? 96 : 12, basis: 'timestamp' },
            encodeLatencyMs: { p50: 3, p95: 5 },
            frameIntervalMs: late ? 34.1 : 33.3,
            motionPeakMs: late ? 143.1 : 68.1,
            motionSpreadMs: 30,
            motionLagMs: late ? 138.4 : 63.4,
          },
          LAPTOP,
          scope(i),
        ),
        at(
          clipAt(i) + 2000,
          'remote.clip',
          {
            segment: 'solve',
            camera: 'phone-rear',
            peer: 'Moto g60',
            syncResidualMs: 30.2,
            captureLatencyMs: { p50: 24 + (i % 3), p95: 31, basis: 'capture-time' },
            motionLagMs: 32,
          },
          LAPTOP,
          scope(i),
        ),
      );
    }
    for (let m = 0; m < 10; m++) {
      events.push(
        at(t0 + m * 4 * MIN, 'rtc.clock', {
          camera: 'phone-rear',
          peer: 'Moto g60',
          why: 'minute',
          converged: true,
          report: { fps: 30, sharpness: 50, soft: false, latencyMs: 24.5 + (m % 2) },
        }),
      );
    }
    events.push(
      // A phone's build before T5.3: no latency in its report.
      at(t0 - 10 * MIN, 'rtc.clock', {
        camera: 'phone-rear',
        peer: 'Moto g60',
        why: 'minute',
        converged: true,
        report: { fps: 30, sharpness: 50, soft: false, latencyMs: null },
      }),
      at(clipAt(37) + 30_000, 'recording.latency', {
        camera: 'laptop',
        why: 'drift',
        baselineMs: 9.2,
        p50Ms: 83.8,
        p95Ms: 96.1,
        deltaMs: 74.6,
        basis: 'timestamp',
        encodeP50Ms: 3.1,
        waiting: 29,
        fps: 29,
        queueMax: 2,
        pending: 1,
        frameIntervalMs: 34.1,
        restartOn: true,
      }),
      at(clipAt(20), 'recording.latency', {
        camera: 'phone-rear',
        peer: 'Moto g60',
        remote: true,
        why: 'drift',
        baselineMs: 25,
        p50Ms: 61,
        p95Ms: null,
        deltaMs: 36,
      }),
      at(
        clipAt(39) + 10_000,
        'recording.restarted',
        {
          why: 'latency',
          camera: 'laptop',
          deltaMs: 74.6,
          baselineMs: 9.2,
          p50Ms: 83.8,
          p95Ms: 96.1,
        },
        LAPTOP,
        scope(39),
      ),
      at(clipAt(39) + 12_000, 'recording.started', { camera: 'laptop', codec: 'avc1.640028' }),
      at(clipAt(39) + 30_000, 'recording.latency', {
        camera: 'laptop',
        why: 'recovered',
        baselineMs: 9.2,
        p50Ms: 10.4,
        p95Ms: 13,
        deltaMs: 1.2,
        basis: 'timestamp',
      }),
    );
    return events;
  }

  it('ticks the checks’ anchors, forty solves with their motion lag, the drift, the restart and the phone’s latency', () => {
    const results = new Map(evaluate(latencyEvening(), NOW).map((item) => [item.id, item.result]));
    const status = (id: string): string | undefined => results.get(id)?.status;
    const facts = (id: string): string => results.get(id)?.facts ?? '';

    expect(status('5.3.1')).toBe('ok');
    expect(facts('5.3.1')).toBe(
      'laptop on office-mbp: lag 58.4 ms, motion peak 63.1 ms, capture latency 9.2 ms; phone-rear (Moto g60): lag 30.2 ms, motion peak 41.5 ms, capture latency 25 ms; 1 check on office-mbp without a motion peak',
    );
    expect(status('5.3.2')).toBe('ok');
    expect(facts('5.3.2')).toBe(
      "laptop: 42 solve clips, 42 with a motion lag, +5 ms from the check's at the median, 40 within 30 ms; capture latency 9.2 ms at the median (timestamp), 9.2 to 84; phone-rear (Moto g60): 42 solve clips, 42 with a motion lag, +1.8 ms from the check's at the median, 42 within 30 ms; capture latency 25 ms at the median (capture-time), 24 to 26",
    );
    expect(status('5.3.3')).toBe('ok');
    expect(facts('5.3.3')).toBe(
      "1 drift on office-mbp, 1 recovered; 2026-10-02 14:37:30 office-mbp: laptop +74.6 ms from 9.2 (p95 96.1, timestamp); 29 of 29 frames waiting, the encoder's queue 2 at most, 1 held, frames 34.1 ms apart; 2 of 42 solve clips of the host's own cameras with a motion lag more than 30 ms from their check's",
    );
    expect(status('5.3.4')).toBe('ok');
    expect(facts('5.3.4')).toBe(
      '1 restart on office-mbp: 2026-10-02 14:39:10 office-mbp: laptop +74.6 ms, started again in 2 s, recovered 20 s after',
    );
    expect(status('5.3.5')).toBe('ok');
    expect(facts('5.3.5')).toBe(
      'Moto g60: 10 of 11 reports with a latency, 25 ms at the median (24.5 to 25.5), 1 drift',
    );

    // Nothing of it without the events.
    const empty = new Map(evaluate([], NOW).map((item) => [item.id, item.result]));
    for (const id of ['5.3.1', '5.3.2', '5.3.3', '5.3.4', '5.3.5']) {
      expect(empty.get(id)?.status, id).toBe('none');
    }
    expect(empty.get('5.3.2')?.facts).toBe(
      'no solve clip with a motion lag recorded (a build before T5.3)',
    );
    expect(empty.get('5.3.3')?.facts).toBe(
      "no drift of a host's own camera; 0 of 0 solve clips of the host's own cameras with a motion lag more than 30 ms from their check's",
    );

    // Nor from builds before T5.3, whose events have none of its facts.
    const T53_FACTS = new Set([
      'motionPeakMs',
      'motionSpreadMs',
      'captureLatencyMs',
      'encodeLatencyMs',
      'frameIntervalMs',
      'motionLagMs',
    ]);
    const before = latencyEvening()
      .filter((e) => !['recording.latency', 'recording.restarted'].includes(e.kind))
      .map((e) => {
        const data = Object.fromEntries(
          Object.entries(e.data).filter(([key]) => !T53_FACTS.has(key)),
        );
        const report = e.data['report'];
        if (typeof report === 'object' && report !== null) {
          data['report'] = Object.fromEntries(
            Object.entries(report).filter(([key]) => key !== 'latencyMs'),
          );
        }
        return { ...e, data };
      });
    const old = new Map(evaluate(before, NOW).map((item) => [item.id, item.result]));
    for (const id of ['5.3.1', '5.3.2', '5.3.3', '5.3.4', '5.3.5']) {
      expect(old.get(id)?.status, id).toBe('none');
    }
    expect(old.get('5.3.1')?.facts).toBe('no sync check with a motion peak');

    // The laptop's check alone, thirty solves, no drift (the latency held, the lags with it).
    const resultOf = (events: ReportEvent[], id: string) =>
      evaluate(events, NOW).find((item) => item.id === id)?.result;
    const laptopOnly = latencyEvening().filter(
      (e) => !(e.kind === 'sync.check' && e.data['remote'] === true),
    );
    expect(resultOf(laptopOnly, '5.3.1')).toEqual({
      status: 'none',
      facts: 'laptop on office-mbp: lag 58.4 ms, motion peak 63.1 ms, capture latency 9.2 ms',
    });
    const thirty = latencyEvening().filter((e) => e.attempt === null || e.attempt <= 30);
    expect(resultOf(thirty, '5.3.2')?.status).toBe('none');
    expect(resultOf(thirty, '5.3.2')?.facts).toContain('laptop: 30 solve clips');
    const held = latencyEvening().filter(
      (e) => !(e.kind === 'recording.latency' && e.data['remote'] !== true),
    );
    expect(resultOf(held, '5.3.3')).toEqual({
      status: 'none',
      facts:
        "no drift of a host's own camera; 2 of 42 solve clips of the host's own cameras with a motion lag more than 30 ms from their check's",
    });
  });
});

describe('the checklist after T5.5', () => {
  const RIG_SESSION = '5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a';
  const LOAD =
    'laptop-2 records 21 of its 30 frames a second. Two cameras may be more than this laptop encodes: turn one off or lower its resolution.';

  /**
   * A session of the MacBook with its two cameras: 24 attempts a minute apart, the webcam (laptop-2)
   * turned off before the 10th and on again before the 13th, a load notice, the uploads.
   */
  function rig(): ReportEvent[] {
    const t0 = NOW - 3 * HOUR;
    const scope = (attempt?: number): { session: string; attempt?: number } =>
      attempt === undefined ? { session: RIG_SESSION } : { session: RIG_SESSION, attempt };
    const events: ReportEvent[] = [
      at(t0, 'settings.changed', { key: 'camerasOn', value: 2 }),
      at(
        t0 + 1000,
        'recording.started',
        { camera: 'laptop', audio: true, width: 1920, height: 1080, fps: 30 },
        LAPTOP,
        scope(),
      ),
      at(
        t0 + 1500,
        'recording.started',
        { camera: 'laptop-2', audio: false, width: 1280, height: 720, fps: 30 },
        LAPTOP,
        scope(),
      ),
      at(
        t0 + 5000,
        'sync.check',
        { outcome: 'ok', camera: 'laptop', offsetMs: 41.2 },
        LAPTOP,
        scope(),
      ),
      at(
        t0 + 9000,
        'sync.check',
        { outcome: 'ok', camera: 'laptop-2', offsetMs: 176.8 },
        LAPTOP,
        scope(),
      ),
    ];
    for (let attempt = 1; attempt <= 24; attempt++) {
      const t = t0 + attempt * 60_000;
      const webcam = attempt < 10 || attempt > 12;
      if (attempt === 10) {
        events.push(
          at(
            t - 30_000,
            'recording.stopped',
            { camera: 'laptop-2', why: 'camera-off' },
            LAPTOP,
            scope(),
          ),
        );
      }
      if (attempt === 13) {
        events.push(
          at(
            t - 30_000,
            'recording.started',
            { camera: 'laptop-2', audio: false, width: 1280, height: 720, fps: 30 },
            LAPTOP,
            scope(),
          ),
        );
      }
      for (const camera of webcam ? ['laptop', 'laptop-2'] : ['laptop']) {
        for (const [k, segment] of ['scramble', 'solve'].entries()) {
          events.push(
            at(
              t + 2000 + k * 20_000,
              'clip.saved',
              {
                camera,
                segment,
                audio: camera === 'laptop',
                frameIntervalMs: camera === 'laptop' ? 33.3 : 33.4,
              },
              LAPTOP,
              scope(attempt),
            ),
          );
        }
      }
      events.push(
        at(
          t + 25_000,
          'attempt.done',
          { status: 'solved', clips: webcam ? 8 : 6, gyroSamples: 400 },
          LAPTOP,
          scope(attempt),
        ),
        at(
          t + 40_000,
          'upload.state',
          { state: 'done', files: webcam ? 18 : 14, bytes: webcam ? 85_000_000 : 64_000_000 },
          LAPTOP,
          scope(attempt),
        ),
      );
    }
    events.push(
      at(
        t0 + 15 * 60_000,
        'recording.notice',
        { message: LOAD, camera: 'laptop-2' },
        LAPTOP,
        scope(),
      ),
    );
    return events;
  }

  it('ticks the two cameras recording, a check each, twenty attempts with both, twenty minutes, the webcam off and on again, and the uploads', () => {
    const results = new Map(evaluate(rig(), NOW).map((item) => [item.id, item.result]));
    expect(results.get('5.5.1')).toEqual({
      status: 'ok',
      facts:
        "1 session with two of the host's cameras or more: laptop (with sound, 1920×1080), laptop-2 (no sound, 1280×720); camerasOn up to 2 in Settings",
    });
    expect(results.get('5.5.2')).toEqual({
      status: 'ok',
      facts:
        "1 session with a check of two of the host's cameras or more: laptop 41 ms, laptop-2 177 ms",
    });
    expect(results.get('5.5.3')).toEqual({
      status: 'ok',
      facts:
        "21 attempts with both clips of two of the host's cameras or more; 21 real attempts on office-mbp with eight clips or more; clips with sound: laptop 42 of 42, laptop-2 0 of 42",
    });
    expect(results.get('5.5.4')?.status).toBe('ok');
    expect(results.get('5.5.4')?.facts).toMatch(
      /^23\.\d min with two cameras \(21 attempts\): laptop 30 fps, laptop-2 29\.9 fps by their clips' cadence; 1 load notice on office-mbp: \S+ \S+ laptop-2 records 21 of its 30 frames a second$/u,
    );
    expect(results.get('5.5.5')?.status).toBe('ok');
    expect(results.get('5.5.5')?.facts).toMatch(
      /laptop-2 off, 3 attempts without its clips, on again 3 min later$/u,
    );
    expect(results.get('5.5.6')).toEqual({
      status: 'ok',
      facts: '21 uploads on office-mbp of eight clips or more with every file: 378 files, 1.79 GB',
    });
  });

  it('leaves one camera, too few attempts and a camera never on again; marks a pause for the quota', () => {
    // One camera only: nothing of T5.5.
    const one = rig().filter((e) => e.data['camera'] !== 'laptop-2');
    const single = new Map(evaluate(one, NOW).map((item) => [item.id, item.result]));
    expect(single.get('5.5.1')?.status).toBe('none');
    expect(single.get('5.5.2')).toEqual({
      status: 'none',
      facts: "no session with a passed check of two of the host's cameras",
    });
    expect(single.get('5.5.3')?.status).toBe('none');
    expect(single.get('5.5.4')?.facts).toBe(
      "no attempt with two of the host's cameras; no load notice",
    );
    expect(single.get('5.5.5')?.status).toBe('none');
    // Ten attempts, the webcam never on again.
    const short = rig().filter(
      (e) =>
        (e.attempt === null || e.attempt < 13) &&
        !(e.kind === 'recording.started' && e.tsMs > NOW - 3 * HOUR + 60_000),
    );
    const few = new Map(evaluate(short, NOW).map((item) => [item.id, item.result]));
    expect(few.get('5.5.3')?.status).toBe('none');
    expect(few.get('5.5.4')?.status).toBe('none');
    expect(few.get('5.5.5')).toEqual({
      status: 'none',
      facts: expect.stringMatching(
        /laptop-2 off, 3 attempts without its clips, not on again$/u,
      ) as string,
    });
    // The day's quota reached.
    const paused = [
      ...rig(),
      at(NOW - HOUR, 'upload.paused', { reason: 'quota', untilMs: NOW + HOUR, left: 3 }),
    ];
    expect(evaluate(paused, NOW).find((item) => item.id === '5.5.6')?.result.status).toBe('failed');
  });
});

describe('the checklist after T5', () => {
  const MAC = { ...LAPTOP, installation: '0a1b2c3d' };
  /** The two phones of the rig, each named by its model (T5.6's default), told apart by installation. */
  const THINK = {
    label: 'ThinkPhone by motorola',
    platform: 'Android',
    installed: true,
    installation: '1f2e3d4c',
    model: 'ThinkPhone by motorola',
  };
  const MOTO = {
    label: 'moto g60',
    platform: 'Android',
    installed: true,
    installation: '9a8b7c6d',
    model: 'moto g60',
  };
  const APP5 = { version: '0.5.0', commit: 'def5678' };
  const RIG = '4e3d2c1b-0a9f-4e8d-b7c6-5a4f3e2d1c0b';
  const MIN = 60_000;
  const t0 = NOW - 5 * HOUR;
  const PHONES = [
    { device: THINK, camera: 'phone-rear', lag: 31.2, latency: 24 },
    { device: MOTO, camera: 'phone-rear-2', lag: 34.5, latency: 30 },
  ];
  /** An event of the MacBook in the rig's session. */
  const host = (tsMs: number, kind: string, data: Record<string, unknown>, attempt?: number) =>
    at(tsMs, kind, data, MAC, { session: RIG, attempt }, APP5);
  /** A drift of a phone's camera, as its watchdog says it. */
  const drift = (
    tsMs: number,
    phone: typeof THINK,
    changes: Record<string, string>,
    baseline: string,
  ) =>
    at(
      tsMs,
      'controls.drift',
      {
        camera: 'phone-rear',
        role: 'camera-device',
        deviceLabel: 'camera 0, facing back',
        drift: changes,
        controls: Object.keys(changes).join(', '),
        reapplied: true,
        gaveUp: false,
        keep: true,
        baseline,
      },
      phone,
      {},
      APP5,
    );

  /**
   * The whole rig once, after 0.5.0, as the MacBook's and the phones' events tell it: the MacBook's
   * two cameras recording and both phones paired in one session, the four checks, each phone's
   * controls from the MacBook (the focus and a distance held two minutes, the zoom, the torch on and
   * off, Reset to auto; the Moto g60's torch resetting its focus, set back), the drift provoked on the
   * Moto and set back, forty-two solves with eight clips each and their uploads, the MacBook's capture
   * latency drifting at attempt 38 and the restart, the phones' minute records for an hour (the
   * ThinkPhone's pressure fair from its thermals, the Moto without the API and its frame rate dropped
   * once), and the clip viewer of one attempt.
   */
  function wholeRig(): ReportEvent[] {
    const events: ReportEvent[] = [
      at(t0 - 5 * MIN, 'app.start', { installed: false }, MAC, {}, APP5),
      at(t0 - 4 * MIN, 'app.start', { installed: true }, THINK, {}, APP5),
      at(t0 - 4 * MIN, 'app.start', { installed: true }, MOTO, {}, APP5),
      host(t0, 'recording.started', { camera: 'laptop', audio: true, width: 1920, height: 1080 }),
      host(t0 + 500, 'recording.started', {
        camera: 'laptop-2',
        audio: false,
        width: 1280,
        height: 720,
      }),
      host(t0 + MIN, 'sync.check', {
        outcome: 'ok',
        camera: 'laptop',
        offsetMs: 38.3,
        spreadMs: 40.1,
        motionPeakMs: 44,
        captureLatencyMs: 9.2,
      }),
      host(t0 + 2 * MIN, 'sync.check', {
        outcome: 'ok',
        camera: 'laptop-2',
        offsetMs: 177.4,
        spreadMs: 11.6,
        motionPeakMs: 180.2,
        captureLatencyMs: 40,
      }),
    ];
    for (const [k, phone] of PHONES.entries()) {
      events.push(
        host(t0 + (k + 1) * 10_000, 'rtc.paired', {
          peer: phone.device.label,
          platform: 'Android',
          peerInstallation: phone.device.installation,
          peerModel: phone.device.model,
          camera: phone.camera,
          version: '0.5.0',
          commit: 'def5678',
          ms: 1800,
        }),
        host(t0 + (3 + k) * MIN, 'sync.check', {
          outcome: 'ok',
          camera: phone.camera,
          remote: true,
          peer: phone.device.label,
          offsetMs: phone.lag,
          spreadMs: 46,
          motionPeakMs: 40,
          captureLatencyMs: phone.latency,
        }),
      );
      // Its controls from the MacBook: the focus and a distance left two minutes, then the zoom,
      // the torch on and off, and Reset to auto.
      const t = t0 + (5 + 5 * k) * MIN;
      const change = (tsMs: number, set: string) =>
        host(tsMs, 'remote.controls', {
          camera: phone.camera,
          peer: phone.device.label,
          peerInstallation: phone.device.installation,
          set,
          outcome: 'ok',
          message: null,
          ms: 40,
        });
      events.push(
        change(t, 'focusMode'),
        change(t + 10_000, 'focusDistance'),
        change(t + 3 * MIN, 'zoom'),
        change(t + 3 * MIN + 20_000, 'torch'),
        change(t + 3 * MIN + 40_000, 'torch'),
        change(t + 4 * MIN, 'reset'),
      );
      // Its minute records on the MacBook, for an hour.
      for (let m = 0; m <= 60; m++) {
        events.push(
          host(t0 + m * MIN + 30_000, 'rtc.clock', {
            camera: phone.camera,
            peer: phone.device.label,
            peerInstallation: phone.device.installation,
            why: 'minute',
            converged: true,
            report: {
              fps: phone.device === MOTO && m === 40 ? 22.5 : 29.9,
              sharpness: 41,
              soft: false,
              recording: true,
              batteryLevel: phone.device === MOTO ? 0.95 - m * 0.005 : 1,
              batteryCharging: phone.device !== MOTO,
              thermal: phone.device === MOTO && m === 40 ? 'throttled' : 'ok',
              pressure: phone.device === MOTO ? null : m < 30 ? 'nominal' : 'fair',
              pressureSource: phone.device === MOTO ? null : 'thermals',
              latencyMs: phone.latency,
              ageMs: 1500,
            },
          }),
        );
      }
    }
    events.push(
      // The Moto's torch reset its focus (after the two minutes), set back; then the drift provoked.
      drift(t0 + 13 * MIN + 25_000, MOTO, { focusMode: 'manual → continuous' }, 'reading'),
      drift(t0 + 15 * MIN, MOTO, { focusMode: 'continuous → manual' }, 'applied'),
    );
    for (let i = 1; i <= 42; i++) {
      const t = t0 + (15 + i) * MIN;
      const late = i === 38 || i === 39;
      for (const [camera, check, latency] of [
        ['laptop', 38.3, 9.2],
        ['laptop-2', 177.4, 40],
      ] as const) {
        events.push(
          host(t, 'clip.saved', { camera, segment: 'scramble', audio: camera === 'laptop' }, i),
          host(
            t + 20_000,
            'clip.saved',
            {
              camera,
              segment: 'solve',
              audio: camera === 'laptop',
              syncResidualMs: check,
              captureLatencyMs: {
                p50: late && camera === 'laptop' ? 84 : latency,
                p95: latency + 3,
                basis: 'timestamp',
              },
              motionLagMs: (late && camera === 'laptop' ? 80 : 0) + check + 3,
            },
            i,
          ),
        );
      }
      for (const phone of PHONES) {
        events.push(
          host(t + 22_000, 'remote.clip', { camera: phone.camera, segment: 'scramble' }, i),
          host(
            t + 23_000,
            'remote.clip',
            {
              camera: phone.camera,
              peer: phone.device.label,
              segment: 'solve',
              syncResidualMs: phone.lag,
              captureLatencyMs: {
                p50: phone.latency,
                p95: phone.latency + 5,
                basis: 'capture-time',
              },
              motionLagMs: phone.lag - 2,
            },
            i,
          ),
        );
      }
      events.push(
        host(
          t + 24_000,
          'attempt.done',
          { status: 'solved', clips: 8, settled: true, gyroSamples: 400 },
          i,
        ),
        host(t + 50_000, 'upload.state', { state: 'done', files: 18, bytes: 85_000_000 }, i),
      );
    }
    events.push(
      host(t0 + 53 * MIN, 'recording.latency', {
        camera: 'laptop',
        why: 'drift',
        baselineMs: 9.2,
        p50Ms: 83.8,
        deltaMs: 74.6,
      }),
      host(t0 + 55 * MIN, 'recording.restarted', {
        why: 'latency',
        camera: 'laptop',
        deltaMs: 74.6,
      }),
      host(t0 + 55 * MIN + 30_000, 'recording.latency', {
        camera: 'laptop',
        why: 'recovered',
        baselineMs: 9.2,
        p50Ms: 10,
        deltaMs: 0.8,
      }),
      host(t0 + 60 * MIN, 'clips.viewed', { clips: 8, local: 8, gyro: true }, 42),
    );
    return events;
  }

  const ITEMS = ['5.4.1', '5.4.2', '5.4.3', '5.4.4', '5.4.5', '5.4.6', '5.4.7', '5.4.8'];

  it('ticks the whole rig from its events: paired, four checks, the controls, a drift set back, forty solves of eight clips, an hour of health, the latency and the uploads', () => {
    const results = new Map(evaluate(wholeRig(), NOW).map((item) => [item.id, item.result]));
    expect(results.get('5.4.1')).toEqual({
      status: 'ok',
      facts:
        '1 session of the whole rig: laptop, laptop-2 with ThinkPhone by motorola (1f2e3d4c) as phone-rear, moto g60 (9a8b7c6d) as phone-rear-2 (builds: office-mbp 0.5.0 · def5678, ThinkPhone by motorola 0.5.0 · def5678, moto g60 0.5.0 · def5678)',
    });
    expect(results.get('5.4.2')).toEqual({
      status: 'ok',
      facts:
        '4 cameras with a check passed in one session: laptop 38.3 ms (±40.1), laptop-2 177.4 ms (±11.6), phone-rear 31.2 ms (±46, ThinkPhone by motorola), phone-rear-2 34.5 ms (±46, moto g60)',
    });
    expect(results.get('5.4.3')).toEqual({
      status: 'ok',
      facts:
        'ThinkPhone by motorola: the focus, Reset to auto, the zoom and the torch answered; 1 of 1 distance held two minutes without a drift; moto g60: the focus, Reset to auto, the zoom and the torch answered; 1 of 1 distance held two minutes without a drift',
    });
    // The torch's reset of the Moto's focus, set back by its watchdog, is no drift of the distance's
    // two minutes, and no provoked drift either: the focus went back to automatic.
    expect(results.get('5.4.4')).toEqual({
      status: 'ok',
      facts: '1 drift on moto g60 set back: focusMode continuous → manual (applied)',
    });
    expect(results.get('5.4.5')).toEqual({
      status: 'ok',
      facts:
        "42 of the 42 attempts of one session with eight clips or more; 0 phones' clips missing in it; 1 viewing on office-mbp of eight clips or more",
    });
    expect(results.get('5.4.6')).toEqual({
      status: 'ok',
      facts:
        'ThinkPhone by motorola: 60 minutes of reports, 29.9 fps at the median, battery 100%, charging, pressure nominal (30), fair (31) from thermals, the frame rate dropped in 0; moto g60: 60 minutes of reports, 29.9 fps at the median, battery 65% to 95%, unplugged, no pressure (the API absent or refused), the frame rate dropped in 1',
    });
    expect(results.get('5.4.7')).toEqual({
      status: 'ok',
      facts:
        "laptop: 42 solve clips, 42 with a motion lag, +3 ms from the check's at the median, 40 within 30 ms; capture latency 9.2 ms at the median (timestamp), 9.2 to 84; laptop-2: 42 solve clips, 42 with a motion lag, +3 ms from the check's at the median, 42 within 30 ms; capture latency 40 ms at the median (timestamp), 40 to 40; phone-rear (ThinkPhone by motorola): 42 solve clips, 42 with a motion lag, -2 ms from the check's at the median, 42 within 30 ms; capture latency 24 ms at the median (capture-time), 24 to 24; phone-rear-2 (moto g60): 42 solve clips, 42 with a motion lag, -2 ms from the check's at the median, 42 within 30 ms; capture latency 30 ms at the median (capture-time), 30 to 30; 1 drift of a capture latency (1 of the host's own cameras, 0 of the phones'), 1 restart",
    });
    expect(results.get('5.4.8')).toEqual({
      status: 'ok',
      facts:
        "2026-10-02: 42 uploads of eight clips or more with every file; the day's uploads 756 files (9% of 8,000) and 3.6 GB (9% of 40 GB)",
    });

    // None of it without the events.
    const empty = new Map(evaluate([], NOW).map((item) => [item.id, item.result]));
    for (const id of ITEMS) {
      expect(empty.get(id)?.status, id).toBe('none');
    }
  });

  it('marks a phone check that only failed, a false drift after a distance set from the MacBook and a pause for the quota; leaves a rig without the webcam and thirty solves', () => {
    const resultOf = (events: ReportEvent[], id: string) =>
      evaluate(events, NOW).find((item) => item.id === id)?.result;

    // The webcam never on: no session of the whole rig.
    const noWebcam = wholeRig().filter(
      (e) => !(e.kind === 'recording.started' && e.data['camera'] === 'laptop-2'),
    );
    expect(resultOf(noWebcam, '5.4.1')).toEqual({
      status: 'none',
      facts:
        "no session with two of the host's cameras recording and two phones paired (0 with two of the host's cameras, 1 with two phones)",
    });
    expect(resultOf(noWebcam, '5.4.2')).toEqual({
      status: 'none',
      facts: 'no session of the whole rig',
    });
    expect(resultOf(noWebcam, '5.4.6')?.facts).toBe('no session of the whole rig');

    // The Moto's check only failed: ❗, with its words.
    const checkFailed = wholeRig().map((e) =>
      e.kind === 'sync.check' && e.data['camera'] === 'phone-rear-2'
        ? {
            ...e,
            data: {
              ...e.data,
              outcome: 'failed',
              reason: 'spread',
              message: 'the lags spread over 83 ms',
            },
          }
        : e,
    );
    expect(resultOf(checkFailed, '5.4.2')?.status).toBe('failed');
    expect(resultOf(checkFailed, '5.4.2')?.facts).toMatch(
      /^3 cameras with a check passed in one session: .*; only failed: phone-rear-2: the lags spread over 83 ms$/u,
    );

    // A drift right after the Moto's distance was set from the MacBook, from a build after T5.2a:
    // the false drift of 2026-10-10 back, ❗; a build before T5.2a (no baseline) proves nothing.
    const falseDrift = [
      ...wholeRig(),
      drift(t0 + 10 * MIN + 20_000, MOTO, { focusDistance: '0.12 → 8.33' }, 'reading'),
    ];
    expect(resultOf(falseDrift, '5.4.3')).toEqual({
      status: 'failed',
      facts:
        'ThinkPhone by motorola: the focus, Reset to auto, the zoom and the torch answered; 1 of 1 distance held two minutes without a drift; moto g60: the focus, Reset to auto, the zoom and the torch answered; 0 of 1 distance held two minutes without a drift (a drift after 1: focusDistance 0.12 → 8.33 (reading))',
    });
    const before = falseDrift.map((e) =>
      e.kind === 'controls.drift'
        ? {
            ...e,
            data: Object.fromEntries(Object.entries(e.data).filter(([k]) => k !== 'baseline')),
          }
        : e,
    );
    expect(resultOf(before, '5.4.3')?.status).toBe('none');
    expect(resultOf(before, '5.4.4')).toEqual({
      status: 'none',
      facts: 'no drift of an automatic mode set back on a phone of a build after T5.2a',
    });

    // Thirty solves: not yet forty.
    const thirty = wholeRig().filter((e) => e.attempt === null || e.attempt <= 30);
    expect(resultOf(thirty, '5.4.5')).toEqual({
      status: 'none',
      facts:
        "30 of the 30 attempts of one session with eight clips or more; 0 phones' clips missing in it; 0 viewings of eight clips or more",
    });
    expect(resultOf(thirty, '5.4.7')?.status).toBe('none');
    expect(resultOf(thirty, '5.4.7')?.facts).toContain('laptop: 30 solve clips');

    // The day's quota reached: ❗.
    const paused = [
      ...wholeRig(),
      at(t0 + 59 * MIN, 'upload.paused', { reason: 'quota', untilMs: NOW + HOUR, left: 2 }, MAC),
    ];
    expect(resultOf(paused, '5.4.8')?.status).toBe('failed');
    expect(resultOf(paused, '5.4.8')?.facts).toMatch(/; 1 pause on office-mbp for the quota$/u);
  });
});

describe('roundReport', () => {
  it('prints the events per device and day, the checklists and the failures, as Markdown', () => {
    const report = roundReport(fixture(), { days: 7, nowMs: NOW });
    expect(report).toContain(
      '# cubetrace round report: the last 7 days, to 2026-10-02 18:00:00 UTC',
    );
    expect(report).toMatch(/\d+ events of 1 account and 2 devices/u);
    expect(report).toContain('### ThinkPhone (Android, installed; account owner-…)');
    expect(report).toContain("### After T3.7 — the cube's whole record");
    expect(report).toContain('### office-mbp (macOS; account owner-…)');
    expect(report).toContain('Last start 2026-10-02 12:00:00 UTC on build 0.4.0 · abc1234');
    expect(report).toContain(
      '| Day (UTC) | Events | Attempts | Clips | Uploads done | Failures | Kinds |',
    );
    expect(report).toMatch(/\| 2026-10-02 \| \d+ \| 22 \| 44 \| 21 \| 0 \| [^|]*attempt\.done×22/u);
    expect(report).toContain('### Round 1 (v0.1.0) — T1.5 — cube connection');
    expect(report).toContain('| 1.5.1 | GAN 12 ui on a laptop with the flag on');
    expect(report).toContain('| ✅ |');
    expect(report).toContain('| ⬜ |');
    expect(report).toMatch(/\*\*\d+ items: \d+ ✅, \d+ ⬜, 0 ❗\.\*\*/u);
    expect(report).toContain('## Last 20 failures');
    expect(report).toContain('| `clip.failed` | ph0ne5e5… / 2 | solve: the clip worker closed |');
    // Every item of the checklist is a row.
    for (const item of CHECKLIST) {
      expect(report).toContain(`| ${item.id} |`);
    }
    // Nothing of an account but the first characters of its uid.
    expect(report).not.toContain('owner-uid');
  });

  it('says so without events', () => {
    const report = roundReport([], { days: 3, nowMs: NOW });
    expect(report).toContain('0 events of 0 accounts and 0 devices');
    expect(report).toContain('No event.');
    expect(report).toContain('None.');
    expect(report).toMatch(/\*\*\d+ items: 1 ✅, \d+ ⬜, 0 ❗\.\*\*/u);
  });

  it('keeps the day in UTC', () => {
    expect(utcDay(Date.UTC(2026, 9, 2, 23, 59, 59))).toBe('2026-10-02');
    expect(utcDay(Date.UTC(2026, 9, 3, 0, 0, 0))).toBe('2026-10-03');
  });
});

describe('the native camera app (N2a)', () => {
  const G60 = {
    label: 'moto g60',
    platform: 'Android',
    installed: true,
    installation: '0a1b2c3d',
    model: 'motorola moto g60',
  };
  const t0 = NOW - HOUR;
  const folder = 'soak-20261002-140000';
  const soak = (): ReportEvent[] => [
    at(t0, 'app.start', { firstStart: true, updated: false, sdk: 33 }, G60),
    at(t0 + 1000, 'account.signin', { outcome: 'ok', code: null }, G60),
    at(t0 + 2000, 'camera.on', { mode: '1080p120', fps: 120, batch: 4 }, G60),
    at(t0 + 3000, 'recording.started', { camera: 'phone-rear', segment: 'soak', folder }, G60),
    at(t0 + 63_000, 'recording.minute', { minute: 1, fps: 120, dropped: 0 }, G60),
    at(
      t0 + 64_000,
      'recording.stopped',
      {
        why: 'person',
        seconds: 61,
        frames: 7320,
        dropped: 0,
        verdict: 'CHECK',
        checks: 'recording PASS, duration CHECK',
        folder,
      },
      G60,
    ),
  ];

  it('is a device of its own, its kinds counted and its last recordings with their verdicts', () => {
    const chrome = at(t0, 'app.start', { firstStart: false }, { ...PHONE, label: 'moto g60' });
    const events = [
      ...soak(),
      at(t0 + 90_000, 'diagnostics.sent', { folder, files: 4, bytes: 60_000, tries: 1 }, G60),
      chrome,
    ];
    expect([...nativeDevices(events)]).toEqual(['owner-uid\u0000moto g60\u00000a1b2c3d']);
    const report = roundReport(events, { days: 7, nowMs: NOW });
    expect(report).toContain(
      '### moto g60 (Android, installed; installation 0a1b2c3d; model motorola moto g60; account owner-…)',
    );
    expect(report).toContain('recording.minute×1');
    expect(report).toContain('The native camera app: 1 recording, the last 1:');
    expect(report).toContain(
      `| ${folder} | 61 | 7320 | 0 | person | CHECK | recording PASS, duration CHECK | in the bucket |`,
    );
    // Chrome's app on the same phone is not it.
    expect(report.match(/The native camera app/gu)).toHaveLength(1);
  });

  it('says when a recording’s files have not come, and the sending’s failure', () => {
    const failed = at(
      t0 + 90_000,
      'diagnostics.failed',
      { folder, reason: 'HTTP 403', files: 4, tries: 3 },
      G60,
    );
    expect(isFailure(failed)).toBe(true);
    expect(failureMessage(failed)).toBe(`${folder}: HTTP 403`);
    expect(roundReport([...soak(), failed], { days: 7, nowMs: NOW })).toContain('| not sent yet |');
  });

  it('is known by any one of the events only it writes, and Chrome’s are not taken for it', () => {
    const own = ['app.start', 'camera.on', 'recording.started', 'recording.minute'];
    for (const event of soak().filter((e) => [...own, 'recording.stopped'].includes(e.kind))) {
      expect(nativeDevices([event]).size, event.kind).toBe(1);
    }
    const web = [
      at(t0, 'app.start', { firstStart: false }, G60),
      at(t0, 'camera.on', { label: 'camera2 0, facing back', fps: 30 }, G60),
      at(t0, 'recording.started', { camera: 'phone-rear', codec: 'avc1.640028' }, G60),
      at(t0, 'recording.stopped', { camera: 'phone-rear', why: 'left', dropped: 0 }, G60),
      at(t0, 'error.app', { where: 'recording', message: 'x' }, G60),
    ];
    expect(nativeDevices(web).size).toBe(0);
  });

  it('is no evidence of the web app’s checklists', () => {
    const facts = (events: ReportEvent[]) =>
      evaluate(events, NOW).map(({ id, result }) => [id, result]);
    expect(facts(soak())).toEqual(facts([]));
  });
});

describe('parseArgs', () => {
  it('reads --days, --limit and --uid, with their defaults, and refuses the rest', () => {
    expect(parseArgs([])).toEqual({ days: 7, limit: 20_000, uid: null });
    expect(parseArgs(['--days', '30', '--limit', '500', '--uid', 'abc'])).toEqual({
      days: 30,
      limit: 500,
      uid: 'abc',
    });
    expect(() => parseArgs(['--days'])).toThrow('--days needs a value.');
    expect(() => parseArgs(['--days', '0'])).toThrow('positive');
    expect(() => parseArgs(['--since', '1'])).toThrow('Unknown option --since');
  });
});
