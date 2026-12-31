import type { Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  MemorySessionStore,
  SOLVED,
  applyMoves,
  parseGyro,
  parseMoves,
  type CameraClock,
  type CameraInfo,
  type MicrophoneInfo,
  type VideoClip,
} from '@cubetrace/core';
import { FakeCube, type CubeConnection, type CubeEvent } from '@cubetrace/gan';
import { FakeDirectoryHandle, OpfsSessionStore } from '@cubetrace/storage';
import { Subject } from 'rxjs';

import { APP_BUILD } from '../../environments/version';
import { DEMO_FILE, asGanCube } from '../cube/cube-testing';
import { parseDemoSolves } from '../cube/demo';
import { FakeLocalStorage, settle } from '../device/fake-browser';
import { ATTEMPT_FILES } from './attempt-files';
import { ClipsInFlight } from './clips-in-flight';
import { connect, inverse, ready, scripted, setup, turn, type Setup } from './session-harness';
import {
  CURRENT_SESSION_KEY,
  HARDWARE_WAIT_MS,
  SYNC_GRACE_MS,
  SYNC_SETTLE_MS,
  UNKNOWN_CUBE,
  withCameraLag,
  type AttemptMilestone,
} from './session-service';
import { SessionChanges } from './session-changes';
import { SESSION_A, testAttempt, testSession } from './session-testing';

describe('SessionService', () => {
  let visibility: DocumentVisibilityState;

  beforeEach(() => {
    visibility = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(document, 'visibilityState');
    vi.useRealTimers();
  });

  it('waits for a cube, showing the next scramble', async () => {
    const s = setup();
    await s.service.whenReady();
    s.service.prepare();
    await settle();

    expect(s.service.phase()).toBe('no-cube');
    expect(s.service.scramble()).toBe('R U F');
    expect(s.service.attempt()).toBeNull();
    expect(s.service.index()).toBe(1);
    expect(s.service.session()).toBeNull();
    expect(s.service.display()).toEqual({ text: '0.00', kind: 'idle', overtime: false });
  });

  it('runs one attempt from the scramble to solved, and saves it with the session', async () => {
    const s = setup();
    const fake = await ready(s);

    // Connected and solved: attempt 1 of a new session, with the scramble on screen.
    const session = s.service.session();
    expect(session).not.toBeNull();
    expect(session?.cube).toEqual({
      model: 'Fake cube',
      hardware: 'simulated',
      firmware: 'simulated',
      gyro: false,
      productDate: null,
    });
    expect(session?.host).toMatchObject({ platform: 'macOS', isPhone: false });
    expect(s.localStorage.getItem(CURRENT_SESSION_KEY)).toBe(session?.id);
    expect(s.service.attempt()).toMatchObject({ index: 1, scramble: 'R U F', state: 'scrambling' });
    expect(s.service.phase()).toBe('scrambling');

    turn(s, fake, 'R U');
    expect(s.service.attempt()?.progress).toMatchObject({ matched: 2, total: 3 });
    turn(s, fake, 'F');
    expect(s.service.phase()).toBe('armed');
    expect(s.service.display()).toEqual({ text: '0.00', kind: 'ready', overtime: false });

    // The first turn starts the solve; the timer runs frame by frame.
    turn(s, fake, "F'", 2000);
    const solveStart = s.perf.hostMs;
    expect(s.service.phase()).toBe('solving');
    s.perf.advance(1234);
    s.frames.frame();
    expect(s.service.display()).toEqual({ text: '1.23', kind: 'running', overtime: false });

    turn(s, fake, "U' R'", 400);
    expect(s.perf.hostMs - solveStart).toBe(2034);
    expect(s.service.display()).toEqual({ text: '2.03', kind: 'solved', overtime: false });
    expect(s.frames.waiting).toBe(0);
    expect(s.service.attempts().map((a) => a.index)).toEqual([1]);
    expect(s.service.lastResult()?.result).toMatchObject({
      status: 'solved',
      timeMs: 2034,
      movesQtm: 3,
      replayOk: true,
      scrambleCorrected: false,
    });

    // Saved: the attempt, and the session with its summary and the cube clock fit.
    await s.service.whenSaved();
    const exported = await s.store.exportSession(session?.id ?? '');
    expect(exported.attempts).toEqual(s.service.attempts());
    expect(exported.attempts[0].phases.map((p) => p.name)).toHaveLength(8);
    expect(exported.session.summary).toEqual({ attempts: 1, solved: 1, dnf: 0 });
    expect(exported.session.clock.cube.samples).toBe(6);
    expect(exported.session.clock.cube.a).toBeCloseTo(1, 9);
    // The attempt keeps the fit of its own moves (schema version 2).
    expect(exported.attempts[0]).toMatchObject({ schema: 2, clock: { samples: 6 }, video: [] });
    expect(exported.attempts[0].clock?.a).toBeCloseTo(1, 9);
    expect(s.service.saving()).toBe(false);

    // Auto-advance: the next attempt begins with the scramble made during the solve.
    await settle();
    expect(s.made).toEqual(['R U F', "L2 D B'"]);
    expect(s.service.attempt()).toMatchObject({
      index: 2,
      scramble: "L2 D B'",
      state: 'scrambling',
    });
    expect(s.service.display().text).toBe('2.03');
  });

  it("fits the attempt's cube clock on the moves that ended their Bluetooth packet only", async () => {
    const s = setup();
    await s.service.whenReady();
    s.service.prepare();
    await settle();
    const fake = new FakeCube({ now: () => s.perf.hostMs });
    const { connection, emit } = scripted(fake);
    await connect(s, connection);
    expect(s.service.phase()).toBe('scrambling');

    // The cube's clock 0.7% slow; U and F' arrive in the packets of F and U', with their times.
    const host = (cubeMs: number): number => 1_790_000_000_000 + 1.007 * cubeMs;
    const moves: [string, number, number][] = [
      ['R', 1000, 1000],
      ['U', 1100, 1300],
      ['F', 1300, 1300],
      ["F'", 3000, 3150],
      ["U'", 3150, 3150],
      ["R'", 3400, 3400],
    ];
    for (const [m, cubeMs, arrivalCubeMs] of moves) {
      emit({
        type: 'move',
        m: parseMoves(m)[0],
        cubeMs,
        hostMs: host(arrivalCubeMs),
        packetLast: cubeMs === arrivalCubeMs,
      });
    }
    await s.service.whenSaved();
    const [record] = await s.store.loadAttempts(s.service.session()?.id ?? '');
    expect(record.result).toMatchObject({ status: 'solved', replayOk: true });
    expect(record.moves).toHaveLength(6);
    expect(record.clock?.samples).toBe(4);
    expect(record.clock?.a).toBeCloseTo(1.007, 6);
    expect(record.clock?.residualP95Ms).toBeLessThan(0.01);
  });

  it('waits for Next after a solve when auto-advance is off', async () => {
    const s = setup();
    s.settings.setAutoAdvance(false);
    const fake = await ready(s);
    turn(s, fake, 'R U F');
    turn(s, fake, inverse('R U F'));
    await settle();

    expect(s.service.phase()).toBe('next');
    expect(s.service.attempt()?.state).toBe('solved');
    expect(s.service.index()).toBe(2);
    expect(s.service.scramble()).toBe("L2 D B'");
    s.service.advance();
    expect(s.service.attempt()).toMatchObject({
      index: 2,
      scramble: "L2 D B'",
      state: 'scrambling',
    });
  });

  it('asks to solve the cube first, and begins the attempt when it is solved', async () => {
    const s = setup();
    const fake = await ready(s, applyMoves(SOLVED, parseMoves('D')));

    expect(s.service.phase()).toBe('solve-first');
    expect(s.service.attempt()).toBeNull();
    turn(s, fake, "D'");
    expect(s.service.phase()).toBe('scrambling');
    expect(s.service.attempt()).toMatchObject({ index: 1, scramble: 'R U F' });
  });

  it('marks a DNF: saved, and the next attempt waits until the cube is solved again', async () => {
    const s = setup();
    const fake = await ready(s);
    expect(s.service.canDnf()).toBe(false);
    turn(s, fake, 'R U F');
    turn(s, fake, "F'", 500);
    expect(s.service.canDnf()).toBe(true);

    s.perf.advance(700);
    s.service.dnf();
    await settle();
    expect(s.service.lastResult()?.result).toMatchObject({ status: 'dnf', timeMs: null });
    expect(s.service.display()).toEqual({ text: 'DNF', kind: 'dnf', overtime: false });
    expect(s.service.phase()).toBe('solve-first');

    turn(s, fake, "U' R'");
    expect(s.service.attempt()).toMatchObject({ index: 2, state: 'scrambling' });
    await s.service.whenSaved();
    const session = s.service.session();
    expect((await s.store.loadAttempts(session?.id ?? '')).map((a) => a.result.status)).toEqual([
      'dnf',
    ]);
    expect(session?.summary).toEqual({ attempts: 1, solved: 0, dnf: 1 });
  });

  it('deletes the last attempt; the attempt on screen takes its number, with its scramble', async () => {
    const s = setup();
    const fake = await ready(s);
    turn(s, fake, 'R U F');
    turn(s, fake, inverse('R U F'));
    await settle();
    expect(s.service.attempt()).toMatchObject({ index: 2, scramble: "L2 D B'" });

    s.service.deleteLast();
    expect(s.service.attempts()).toEqual([]);
    expect(s.service.attempt()).toMatchObject({
      index: 1,
      scramble: "L2 D B'",
      state: 'scrambling',
    });
    expect(s.service.display().text).toBe('0.00');
    await s.service.whenSaved();
    const session = s.service.session();
    expect(await s.store.loadAttempts(session?.id ?? '')).toEqual([]);
    expect((await s.store.exportSession(session?.id ?? '')).session.summary.attempts).toBe(0);
    expect(s.service.canDeleteLast()).toBe(false);
  });

  it('does not skip, delete or start a session during a solve', async () => {
    const s = setup();
    const fake = await ready(s);
    turn(s, fake, 'R U F');
    turn(s, fake, inverse('R U F'));
    await settle();
    turn(s, fake, "L2 D B'");
    expect(s.service.phase()).toBe('armed');

    expect(s.service.canSkip()).toBe(false);
    expect(s.service.canDeleteLast()).toBe(false);
    s.service.deleteLast();
    s.service.skip();
    s.service.newSession();
    expect(s.service.attempts()).toHaveLength(1);
    expect(s.service.attempt()?.state).toBe('armed');
  });

  it('skips a scramble: nothing is recorded, and the next one waits for a solved cube', async () => {
    const s = setup();
    const fake = await ready(s);
    turn(s, fake, 'R');

    s.service.skip();
    await settle();
    expect(s.service.attempt()).toBeNull();
    expect(s.service.phase()).toBe('solve-first');
    expect(s.service.scramble()).toBe("L2 D B'");
    turn(s, fake, "R'");
    expect(s.service.attempt()).toMatchObject({
      index: 1,
      scramble: "L2 D B'",
      state: 'scrambling',
    });

    // With no move made, Skip takes the next scramble at once.
    s.service.skip();
    await settle();
    expect(s.service.attempt()).toMatchObject({ index: 1, scramble: "U' R2 F" });
    await s.service.whenSaved();
    expect(await s.store.loadAttempts(s.service.session()?.id ?? '')).toEqual([]);
  });

  it('resumes the session stored under the current id: its attempts, and the next index', async () => {
    const store = new MemorySessionStore();
    await store.createSession(testSession());
    await store.saveAttempt(testAttempt(1, 12_000));
    await store.saveAttempt(testAttempt(2, null));
    const localStorage = new FakeLocalStorage();
    localStorage.setItem(CURRENT_SESSION_KEY, SESSION_A);
    const s = setup({ store, localStorage });

    expect(s.service.phase()).toBe('loading');
    await ready(s);
    expect(s.service.session()?.id).toBe(SESSION_A);
    expect(s.service.attempts().map((a) => a.index)).toEqual([1, 2]);
    // The fake cube is the session's cube: the session goes on with attempt 3.
    expect(s.service.attempt()).toMatchObject({ index: 3, state: 'scrambling' });
  });

  it('starts over when the stored session is gone, and says so', async () => {
    const localStorage = new FakeLocalStorage();
    localStorage.setItem(CURRENT_SESSION_KEY, SESSION_A);
    const s = setup({ localStorage });
    await s.service.whenReady();

    expect(s.service.session()).toBeNull();
    expect(s.service.notice()).toContain('could not be resumed');
    expect(localStorage.getItem(CURRENT_SESSION_KEY)).toBeNull();
  });

  it('starts a new session when the current one’s session.json cannot be read, naming the file', async () => {
    // A write cut short by a page load left it empty (issue #12).
    const root = new FakeDirectoryHandle();
    await root.plant(`sessions/${SESSION_A}/session.json`, '');
    const store = new OpfsSessionStore(root);
    const localStorage = new FakeLocalStorage();
    localStorage.setItem(CURRENT_SESSION_KEY, SESSION_A);
    const s = setup({ store, localStorage });
    await ready(s);

    expect(s.service.notice()).toBe(
      `The last session could not be resumed (sessions/${SESSION_A}/session.json is empty.); ` +
        'the next attempt starts a new one.',
    );
    const fresh = s.service.session()?.id;
    expect(fresh).toBeDefined();
    expect(fresh).not.toBe(SESSION_A);
    expect(localStorage.getItem(CURRENT_SESSION_KEY)).toBe(fresh);
    expect(s.service.attempt()).toMatchObject({ index: 1, state: 'scrambling' });
    // The Sessions page lists the new session, and the unreadable one apart.
    expect(await s.service.listSessions()).toMatchObject({
      sessions: [{ session: { id: fresh }, attempts: 0, current: true, unreadable: [] }],
      unreadable: [
        {
          sessionId: SESSION_A,
          kind: 'session',
          path: `sessions/${SESSION_A}/session.json`,
          reason: 'empty',
        },
      ],
    });
  });

  it('resumes a session without its unreadable attempt.json, which the next attempt replaces', async () => {
    const root = new FakeDirectoryHandle();
    const store = new OpfsSessionStore(root);
    await store.createSession(testSession());
    await store.saveAttempt(testAttempt(1, 12_000));
    await root.plant(`sessions/${SESSION_A}/attempts/0002/attempt.json`, '');
    const localStorage = new FakeLocalStorage();
    localStorage.setItem(CURRENT_SESSION_KEY, SESSION_A);
    const s = setup({ store, localStorage });
    const fake = await ready(s);

    expect(s.service.notice()).toBeNull();
    expect(s.service.session()?.id).toBe(SESSION_A);
    expect(s.service.attempts().map((a) => a.index)).toEqual([1]);
    expect(await s.service.listSessions()).toMatchObject({
      sessions: [
        {
          attempts: 1,
          unreadable: [
            { path: `sessions/${SESSION_A}/attempts/0002/attempt.json`, reason: 'empty' },
          ],
        },
      ],
      unreadable: [],
    });

    expect(s.service.attempt()).toMatchObject({ index: 2, state: 'scrambling' });
    turn(s, fake, 'R U F');
    turn(s, fake, inverse('R U F'));
    await s.service.whenSaved();
    expect((await store.loadAttempts(SESSION_A)).map((a) => a.index)).toEqual([1, 2]);
    expect(await store.listProblems()).toEqual([]);
  });

  it('starts a new session for another cube, and on New session', async () => {
    const store = new MemorySessionStore();
    await store.createSession({
      ...testSession(),
      cube: { model: 'GAN 356 i3', hardware: '1', firmware: '2', gyro: false, productDate: null },
    });
    const localStorage = new FakeLocalStorage();
    localStorage.setItem(CURRENT_SESSION_KEY, SESSION_A);
    const s = setup({ store, localStorage });
    const fake = await ready(s);

    const first = s.service.session()?.id;
    expect(first).not.toBe(SESSION_A);
    turn(s, fake, 'R U F');
    turn(s, fake, inverse('R U F'));
    await settle();

    s.service.newSession();
    const second = s.service.session()?.id;
    expect(second).not.toBe(first);
    expect(s.service.attempts()).toEqual([]);
    expect(s.service.attempt()).toMatchObject({ index: 1, scramble: "L2 D B'" });
    expect(s.localStorage.getItem(CURRENT_SESSION_KEY)).toBe(second);
    await s.service.whenSaved();
    expect((await s.store.listSessions()).map((x) => x.id).sort()).toEqual(
      [SESSION_A, first, second].sort(),
    );
    // Persistent storage was asked for once, with the first session.
    expect(s.storage.persistCalls).toBe(1);
  });

  it('adopts the state the cube reports when moves went unseen (a resync)', async () => {
    const s = setup();
    await s.service.whenReady();
    s.service.prepare();
    await settle();
    const fake = new FakeCube({ now: () => s.perf.hostMs });
    const { connection, emit } = scripted(fake);
    await connect(s, connection);

    turn(s, fake, 'R');
    // The cube says it is at the scramble's end: the U and F turns were not seen.
    s.perf.advance(300);
    emit({
      type: 'facelets',
      facelets: applyMoves(SOLVED, parseMoves('R U F')),
      hostMs: s.perf.hostMs,
    });
    expect(s.service.attempt()).toMatchObject({ state: 'armed' });
    expect(s.service.attempt()?.events.scrambleDone).toBe(s.perf.hostMs);
  });

  describe('Mark as solved', () => {
    it('during the scramble: the attempt begins again with its scramble and number, and nothing is recorded', async () => {
      const s = setup();
      const fake = await ready(s);
      turn(s, fake, 'R U');
      expect(s.service.attempt()?.progress).toMatchObject({ matched: 2, total: 3 });

      s.perf.advance(1000);
      await s.cube.resetToSolved();
      const restarted = s.perf.hostMs;
      expect(s.service.phase()).toBe('scrambling');
      expect(s.service.attempt()).toMatchObject({
        index: 1,
        scramble: 'R U F',
        state: 'scrambling',
        progress: { matched: 0, total: 3 },
        events: { scrambleShown: restarted, scrambleStart: null },
      });
      expect(s.service.scramble()).toBe('R U F');
      expect(s.service.attempts()).toEqual([]);

      // It goes on from the solved cube, and only its own moves are recorded.
      turn(s, fake, 'R U F');
      expect(s.service.phase()).toBe('armed');
      turn(s, fake, inverse('R U F'));
      await s.service.whenSaved();
      const [record] = await s.store.loadAttempts(s.service.session()?.id ?? '');
      expect(record).toMatchObject({
        index: 1,
        scramble: 'R U F',
        events: { scrambleShown: restarted },
        result: { status: 'solved', replayOk: true, scrambleCorrected: false },
      });
      expect(record.moves.map((m) => m.m)).toEqual(['R', 'U', 'F', "F'", "U'", "R'"]);
    });

    it('during a solve: no record, the time goes back to 0, and the attempt begins again', async () => {
      const s = setup();
      const fake = await ready(s);
      turn(s, fake, 'R U F');
      turn(s, fake, "F'", 1000);
      s.perf.advance(700);
      s.frames.frame();
      expect(s.service.phase()).toBe('solving');
      expect(s.service.display().text).toBe('0.70');

      await s.cube.resetToSolved();
      expect(s.service.attempt()).toMatchObject({
        index: 1,
        scramble: 'R U F',
        state: 'scrambling',
      });
      expect(s.service.display().text).toBe('0.00');
      expect(s.frames.waiting).toBe(0);
      expect(s.service.lastResult()).toBeNull();
      expect(s.service.attempts()).toEqual([]);

      turn(s, fake, 'R U F');
      turn(s, fake, inverse('R U F'), 500);
      expect(s.service.attempts()).toHaveLength(1);
      expect(s.service.lastResult()?.result).toMatchObject({ status: 'solved', timeMs: 1000 });
    });

    it('leaves an attempt that has ended alone', async () => {
      const s = setup();
      s.settings.setAutoAdvance(false);
      const fake = await ready(s);
      turn(s, fake, 'R U F');
      turn(s, fake, inverse('R U F'));
      await settle();
      const last = s.service.lastResult();
      expect(s.service.phase()).toBe('next');

      await s.cube.resetToSolved();
      expect(s.service.phase()).toBe('next');
      expect(s.service.attempt()).toMatchObject({ index: 1, state: 'solved' });
      expect(s.service.lastResult()).toBe(last);
      expect(s.service.attempts()).toHaveLength(1);
    });

    it('begins the attempt that waited for a solved cube', async () => {
      const s = setup();
      await ready(s, applyMoves(SOLVED, parseMoves('B')));
      expect(s.service.phase()).toBe('solve-first');

      await s.cube.resetToSolved();
      expect(s.service.attempt()).toMatchObject({
        index: 1,
        scramble: 'R U F',
        state: 'scrambling',
      });
    });
  });

  it('asks the cube for its state when the tab is back, and catches up with turns it missed', async () => {
    const s = setup();
    await s.service.whenReady();
    s.service.prepare();
    await settle();
    const fake = new FakeCube({ now: () => s.perf.hostMs });
    const { connection, emit } = scripted(fake);
    // The cube's answer: the scramble's end, while the app saw R only.
    const turned = applyMoves(SOLVED, parseMoves('R U F'));
    const asked: CubeConnection = {
      kind: 'gan',
      events$: connection.events$,
      get facelets() {
        return connection.facelets;
      },
      requestFacelets: () => {
        emit({ type: 'facelets', facelets: turned, hostMs: s.perf.hostMs });
        return Promise.resolve();
      },
      requestBattery: () => connection.requestBattery(),
      resetToSolved: () => connection.resetToSolved(),
      disconnect: () => connection.disconnect(),
    };
    await connect(s, asked);
    turn(s, fake, 'R');

    s.page.setVisibility('hidden');
    s.perf.advance(20_000);
    expect(s.service.attempt()?.state).toBe('scrambling');
    s.page.setVisibility('visible');
    expect(s.cube.facelets()).toBe(turned);
    expect(s.service.attempt()).toMatchObject({ state: 'armed' });
    expect(s.service.attempt()?.events.scrambleDone).toBe(s.perf.hostMs);
  });

  it('pauses the time when the cube disconnects, and goes on when it is back', async () => {
    const s = setup();
    const fake = await ready(s);
    turn(s, fake, 'R U F');
    turn(s, fake, "F'", 1000);
    s.perf.advance(500);
    await fake.disconnect('Out of range.');

    expect(s.service.phase()).toBe('paused');
    expect(s.service.display()).toEqual({ text: '0.50', kind: 'paused', overtime: false });
    s.perf.advance(5000);
    s.frames.frame();
    expect(s.service.display().text).toBe('0.50');

    // The same cube again (its state: one solve move in); the attempt goes on.
    const again = new FakeCube({
      start: applyMoves(SOLVED, parseMoves("R U F F'")),
      now: () => s.perf.hostMs,
    });
    await connect(s, asGanCube(again));
    expect(s.service.phase()).toBe('solving');
    turn(s, again, "U' R'", 100);
    expect(s.service.lastResult()?.result).toMatchObject({ status: 'solved', timeMs: 5700 });
  });

  it('marks the pickup when the cube turns more than 15° after the attempt is armed', async () => {
    const s = setup();
    await s.service.whenReady();
    s.service.prepare();
    await settle();
    const fake = new FakeCube({ now: () => s.perf.hostMs });
    const { connection, emit } = scripted(fake);
    await connect(s, connection);
    const gyro = (q: [number, number, number, number]): void => {
      s.perf.advance(50);
      emit({ type: 'gyro', q, hostMs: s.perf.hostMs });
    };

    gyro([0, 0, 0, 1]);
    turn(s, fake, 'R U F');
    gyro([0, 0, Math.sin(Math.PI / 36), Math.cos(Math.PI / 36)]); // 10° from the reference
    expect(s.service.attempt()?.events.pickup).toBeNull();
    gyro([0, 0, Math.sin(Math.PI / 12), Math.cos(Math.PI / 12)]); // 30°
    const pickup = s.perf.hostMs;
    expect(s.service.attempt()?.events.pickup).toBe(pickup);
    gyro([0, 0, 0, 1]);
    expect(s.service.attempt()?.events.pickup).toBe(pickup);
  });

  describe("the cube's whole record (T3.7)", () => {
    /** A fake of the attempts' files: what was written, by path; `failWith` set, every write refuses. */
    function fakeFiles(): {
      provider: Provider;
      written: Map<string, string>;
      failWith: string | null;
    } {
      const written = new Map<string, string>();
      const fake = {
        provider: {} as Provider,
        written,
        failWith: null as string | null,
      };
      fake.provider = {
        provide: ATTEMPT_FILES,
        useValue: {
          read: () => Promise.reject(new Error('not read here')),
          write: (sessionId: string, index: number, name: string, text: string) => {
            if (fake.failWith !== null) {
              return Promise.reject(new Error(fake.failWith));
            }
            written.set(`${sessionId}/${String(index)}/${name}`, text);
            return Promise.resolve();
          },
        },
      };
      return fake;
    }

    /** A fake cube with a gyroscope (its hardware says so), connected as a GAN cube, scripted. */
    async function gyroCube(s: Setup): Promise<{
      fake: FakeCube;
      emit: (event: CubeEvent) => void;
      gyro: (q: [number, number, number, number], v?: readonly [number, number, number]) => void;
    }> {
      await s.service.whenReady();
      s.service.prepare();
      await settle();
      const fake = new FakeCube({ now: () => s.perf.hostMs, gyro: true });
      const { connection, emit } = scripted(fake);
      await connect(s, connection);
      return {
        fake,
        emit,
        gyro: (q, v) => {
          emit(
            v === undefined
              ? { type: 'gyro', q, hostMs: s.perf.hostMs }
              : { type: 'gyro', q, v, hostMs: s.perf.hostMs },
          );
        },
      };
    }

    it("writes the attempt's gyro.json a second after its end, from 2 s before its first turn, and puts its summary in the record", async () => {
      const files = fakeFiles();
      const s = setup({ providers: [files.provider] });
      const inFlight = TestBed.inject(ClipsInFlight);
      const { fake, gyro } = await gyroCube(s);
      expect(s.service.session()?.cube.gyro).toBe(true);
      // Samples every 20 ms from 3 s before the first turn: the window begins 2 s before it.
      for (let k = 0; k < 150; k++) {
        s.perf.advance(20);
        gyro([0, 0, 0, 1], [0, 0, 0]);
      }
      const scrambleStart = s.perf.hostMs + 100;
      turn(s, fake, 'R U F');
      for (let k = 0; k < 10; k++) {
        s.perf.advance(20);
        gyro([0, 0, Math.sin(0.2), Math.cos(0.2)], [0, 0, 2]);
      }
      turn(s, fake, inverse('R U F'), 200);
      const solveEnd = s.perf.hostMs;
      const record = s.service.attempts()[0];
      expect(record.result.status).toBe('solved');
      expect(record.gyro).toBeNull();
      // Its record is saved, its gyro file still to come: the upload waits.
      expect(inFlight.has(record.session, 1)).toBe(true);
      // The second after the end: more samples, and some after the window, which stay out.
      for (let k = 0; k < 60; k++) {
        s.perf.advance(20);
        gyro([0, 0, 0, 1], [0, 0, 0]);
      }
      expect(s.perf.hostMs).toBe(solveEnd + 1200);
      expect(files.written.size).toBe(0);
      s.timers.advance(50);
      await settle();
      await s.service.whenSaved();

      const text = files.written.get(`${record.session}/1/gyro.json`);
      expect(text?.endsWith('\n')).toBe(true);
      const file = parseGyro(JSON.parse(text ?? '{}'));
      expect(file).toMatchObject({
        schema: 1,
        session: record.session,
        index: 1,
        app: APP_BUILD,
        truncatedStart: false,
      });
      // From the first sample at or after 2 s before the first turn, to the last one within a
      // second after the end.
      expect(file.t0HostMs).toBe(scrambleStart - 2000);
      const last = file.t0HostMs + file.dtMs.reduce((sum, dt) => sum + dt, 0);
      expect(last).toBeLessThanOrEqual(solveEnd + 1000);
      expect(last).toBeGreaterThan(solveEnd + 980);
      expect(file.dtMs[0]).toBe(0);
      expect(file.dtMs[1]).toBe(20);
      expect(file.q.length).toBe(file.dtMs.length * 4);
      expect(file.v?.length).toBe(file.dtMs.length * 3);
      expect(file.v?.slice(0, 3)).toEqual([0, 0, 0]);
      expect(file.v).toContain(2);
      // The record names the file, and the attempt is final for the upload. (The rate is below
      // 50 Hz: the turns advanced the clock without a sample.)
      const saved = s.service.attempts()[0];
      expect(saved.gyro).toEqual({
        file: 'gyro.json',
        samples: file.dtMs.length,
        fromHostMs: file.t0HostMs,
        toHostMs: last,
        rateHz: Math.round(((file.dtMs.length - 1) / (last - file.t0HostMs)) * 10_000) / 10,
        truncatedStart: false,
      });
      expect(saved.gyro?.rateHz).toBeGreaterThan(35);
      expect(s.service.lastResult()?.gyro).toEqual(saved.gyro);
      const stored = (await s.store.exportSession(record.session)).attempts[0];
      expect(stored.gyro).toEqual(saved.gyro);
      expect(stored.app).toEqual(APP_BUILD);
      expect(inFlight.has(record.session, 1)).toBe(false);
      expect(s.service.session()?.notes).toBe('');
    });

    it('says truncatedStart when the samples do not reach back 2 s before the first turn, and writes nothing without a sample or a gyroscope', async () => {
      const files = fakeFiles();
      const s = setup({ providers: [files.provider] });
      const { fake, gyro } = await gyroCube(s);
      // The first sample comes with the first turn.
      s.perf.advance(1000);
      gyro([0, 0, 0, 1]);
      turn(s, fake, 'R U F');
      turn(s, fake, inverse('R U F'), 200);
      const [record] = s.service.attempts();
      s.timers.advance(2000);
      await settle();
      await s.service.whenSaved();
      const file = parseGyro(
        JSON.parse(files.written.get(`${record.session}/1/gyro.json`) ?? '{}'),
      );
      expect(file.truncatedStart).toBe(true);
      expect(file.v).toBeNull();
      expect(file.dtMs).toEqual([0]);
      expect(s.service.attempts()[0].gyro).toMatchObject({
        samples: 1,
        rateHz: 0,
        truncatedStart: true,
      });

      // The next attempt, 15 s later with no sample in its window: no file, nothing in the record.
      await settle();
      s.perf.advance(15_000);
      turn(s, fake, "L2 D B'");
      turn(s, fake, inverse("L2 D B'"), 200);
      s.timers.advance(2000);
      await settle();
      await s.service.whenSaved();
      expect(files.written.size).toBe(1);
      expect(s.service.attempts()[1].gyro).toBeNull();
      expect(TestBed.inject(ClipsInFlight).has(record.session, 2)).toBe(false);
    });

    it('plans no gyro file for a cube without a gyroscope', async () => {
      const files = fakeFiles();
      const s = setup({ providers: [files.provider] });
      const cube = await ready(s);
      expect(s.service.session()?.cube.gyro).toBe(false);
      turn(s, cube, 'R U F');
      turn(s, cube, inverse('R U F'), 200);
      expect(s.service.attempts()[0].result.status).toBe('solved');
      expect(TestBed.inject(ClipsInFlight).has(s.service.session()?.id ?? '', 1)).toBe(false);
      s.timers.advance(5000);
      await settle();
      await s.service.whenSaved();
      expect(files.written.size).toBe(0);
      expect(s.service.attempts()[0].gyro).toBeNull();
    });

    it('notes a gyro file that could not be written in the session, and leaves the record without one', async () => {
      const files = fakeFiles();
      files.failWith = 'the disk is full';
      const s = setup({ providers: [files.provider] });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { fake, gyro } = await gyroCube(s);
      gyro([0, 0, 0, 1]);
      turn(s, fake, 'R U F');
      turn(s, fake, inverse('R U F'), 200);
      const [record] = s.service.attempts();
      s.timers.advance(2000);
      await settle();
      await s.service.whenSaved();
      expect(s.service.attempts()[0].gyro).toBeNull();
      expect(s.service.session()?.notes).toBe('gyro failed: attempt 1: the disk is full');
      expect(TestBed.inject(ClipsInFlight).has(record.session, 1)).toBe(false);
      expect(warn).toHaveBeenCalledWith('cubetrace: gyro failed: attempt 1: the disk is full');
      warn.mockRestore();
    });

    it("keeps the cube's battery reports in the session, consecutive equal levels coalesced, and its production date", async () => {
      const s = setup();
      await s.service.whenReady();
      s.service.prepare();
      await settle();
      const events = new Subject<CubeEvent>();
      const connecting = s.cube.connect();
      s.connector.last.resolve({
        kind: 'gan',
        events$: events,
        facelets: SOLVED,
        requestFacelets: () => Promise.resolve(),
        requestBattery: () => Promise.resolve(),
        resetToSolved: () => Promise.resolve(),
        disconnect: () => Promise.resolve(),
      });
      await connecting;
      // The battery before the session begins: the session begins with it.
      events.next({ type: 'battery', level: 83, hostMs: s.perf.hostMs });
      const at83 = s.perf.hostMs;
      s.perf.advance(100);
      events.next({
        type: 'hardware',
        model: 'GAN12uiM',
        hardware: '1.0',
        firmware: '2.1',
        gyro: true,
        productDate: '2025-03-14',
      });
      const session = s.service.session();
      expect(session?.cube).toEqual({
        model: 'GAN12uiM',
        hardware: '1.0',
        firmware: '2.1',
        gyro: true,
        productDate: '2025-03-14',
      });
      expect(session?.battery).toEqual([{ hostMs: at83, level: 83 }]);
      // The same level again: nothing; a new level: a new entry, saved.
      s.perf.advance(60_000);
      events.next({ type: 'battery', level: 83, hostMs: s.perf.hostMs });
      expect(s.service.session()?.battery).toHaveLength(1);
      s.perf.advance(60_000);
      events.next({ type: 'battery', level: 82, hostMs: s.perf.hostMs });
      expect(s.service.session()?.battery).toEqual([
        { hostMs: at83, level: 83 },
        { hostMs: s.perf.hostMs, level: 82 },
      ]);
      await s.service.whenSaved();
      const stored = (await s.store.exportSession(session?.id ?? '')).session;
      expect(stored.battery).toHaveLength(2);
      expect(stored.cube.productDate).toBe('2025-03-14');
    });

    it("keeps each move's counter and packet flag, the build, and the states adopted at a resync", async () => {
      const s = setup();
      await s.service.whenReady();
      s.service.prepare();
      await settle();
      const fake = new FakeCube({ now: () => s.perf.hostMs });
      const { connection, emit } = scripted(fake);
      await connect(s, connection);
      turn(s, fake, 'R');
      // U went unseen: the cube reports the state after it, which is adopted.
      s.perf.advance(300);
      const reported = applyMoves(SOLVED, parseMoves('R U'));
      emit({ type: 'facelets', facelets: reported, hostMs: s.perf.hostMs });
      const resyncMs = s.perf.hostMs;
      turn(s, fake, 'F');
      turn(s, fake, inverse('R U F'), 200);
      const [record] = s.service.attempts();
      expect(record.app).toEqual(APP_BUILD);
      expect(record.moves.map((m) => [m.m, m.serial, m.packetLast])).toEqual([
        ['R', 1, true],
        ['F', 2, true],
        ["F'", 3, true],
        ["U'", 4, true],
        ["R'", 5, true],
      ]);
      expect(record.resyncs).toEqual([
        { hostMs: resyncMs, facelets: reported, state: 'scrambling' },
      ]);
      expect(record.result.replayOk).toBe(true);
    });
  });

  it('counts the inspection down while armed when the setting is on', async () => {
    const s = setup();
    s.settings.setInspection(true);
    const fake = await ready(s);
    turn(s, fake, 'R U F');

    expect(s.service.display()).toEqual({ text: '15', kind: 'inspection', overtime: false });
    s.perf.advance(4200);
    s.frames.frame();
    expect(s.service.display().text).toBe('11');
    s.perf.advance(12_000);
    s.frames.frame();
    expect(s.service.display()).toEqual({ text: '0', kind: 'inspection', overtime: true });
  });

  it('keeps the screen on while a cube is connected during a session', async () => {
    const s = setup();
    const fake = await ready(s);
    TestBed.tick();
    await settle();
    expect(s.wakeLock.held()).toBe(1);

    await fake.disconnect();
    TestBed.tick();
    await settle();
    expect(s.wakeLock.held()).toBe(0);
  });

  it("replays the demo solve's scramble as the attempt's", async () => {
    vi.useFakeTimers();
    const s = setup();
    await s.service.whenReady();
    s.service.prepare();
    await vi.advanceTimersByTimeAsync(0);
    const [demo] = parseDemoSolves(DEMO_FILE);

    s.cube.connectDemo(demo, 10);
    expect(s.service.attempt()).toMatchObject({ index: 1, scramble: demo.scramble });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(s.service.attempts()).toHaveLength(1);
    expect(s.service.attempts()[0]).toMatchObject({
      scramble: demo.scramble,
      result: { status: 'solved', replayOk: true },
    });
    // The next attempt has a scramble of its own.
    expect(s.service.attempt()).toMatchObject({ index: 2, scramble: 'R U F' });
  });

  it('waits for the cube to say what it is, and begins without it after 3 s', async () => {
    vi.useFakeTimers();
    const s = setup();
    await s.service.whenReady();
    s.service.prepare();
    await vi.advanceTimersByTimeAsync(0);
    // A cube that reports its battery but not its hardware.
    const events = new Subject<CubeEvent>();
    const connecting = s.cube.connect();
    s.connector.last.resolve({
      kind: 'gan',
      events$: events,
      facelets: SOLVED,
      requestFacelets: () => Promise.resolve(),
      requestBattery: () => Promise.resolve(),
      resetToSolved: () => Promise.resolve(),
      disconnect: () => Promise.resolve(),
    });
    await connecting;
    events.next({ type: 'battery', level: 80, hostMs: s.perf.hostMs });

    expect(s.service.phase()).toBe('cube-info');
    expect(s.service.attempt()).toBeNull();
    await vi.advanceTimersByTimeAsync(HARDWARE_WAIT_MS);
    expect(s.service.attempt()).toMatchObject({ index: 1, state: 'scrambling' });
    expect(s.service.session()?.cube).toEqual(UNKNOWN_CUBE);
  });

  it('lists, exports and deletes stored sessions; deleting the current one forgets it', async () => {
    const store = new MemorySessionStore();
    await store.createSession(testSession(SESSION_A, 1000));
    await store.saveAttempt(testAttempt(1, 10_000));
    await store.saveAttempt({
      ...testAttempt(2, 12_000),
      video: [clip('scramble', 1_000_000), clip('solve', 2_500_000)],
    });
    const localStorage = new FakeLocalStorage();
    localStorage.setItem(CURRENT_SESSION_KEY, SESSION_A);
    const s = setup({ store, localStorage });
    await s.service.whenReady();

    expect(await s.service.listSessions()).toEqual({
      sessions: [
        {
          session: testSession(SESSION_A, 1000),
          attempts: 2,
          mean: '11.00',
          clips: 2,
          clipBytes: 3_500_000,
          cloudClips: 0,
          current: true,
          unreadable: [],
        },
      ],
      unreadable: [],
    });
    const exported = await s.service.exportSession(SESSION_A);
    expect(exported.attempts.map((a) => a.index)).toEqual([1, 2]);

    await s.service.deleteSession(SESSION_A);
    expect(s.service.session()).toBeNull();
    expect(s.service.attempts()).toEqual([]);
    expect(localStorage.getItem(CURRENT_SESSION_KEY)).toBeNull();
    expect(await s.service.listSessions()).toEqual({ sessions: [], unreadable: [] });
  });

  it('says so when a record cannot be saved, and keeps going', async () => {
    const store = new MemorySessionStore();
    store.saveAttempt = () => Promise.reject(new Error('The disk is full.'));
    const s = setup({ store });
    const fake = await ready(s);
    turn(s, fake, 'R U F');
    turn(s, fake, inverse('R U F'));
    await s.service.whenSaved();

    expect(s.service.saveError()).toBe('The disk is full.');
    expect(s.service.attempts()).toHaveLength(1);
  });

  describe('for the recording (T2.4)', () => {
    /** The milestones the service emits from now on. */
    function milestones(s: ReturnType<typeof setup>): AttemptMilestone[] {
      const seen: AttemptMilestone[] = [];
      s.service.milestones$.subscribe((milestone) => seen.push(milestone));
      return seen;
    }

    it('says when an attempt is armed and when it ended, with its record and its end', async () => {
      const s = setup();
      const seen = milestones(s);
      const fake = await ready(s);
      const session = s.service.session()?.id ?? '';
      const shown = s.service.attempt()?.events.scrambleShown ?? 0;

      turn(s, fake, 'R U F');
      turn(s, fake, inverse('R U F'), 500);

      const record = s.service.attempts()[0];
      const attempt = { session, index: 1, scrambleShown: shown };
      expect(seen).toEqual([
        {
          type: 'armed',
          attempt,
          scrambleStart: record.events.scrambleStart,
          scrambleDone: record.events.scrambleDone,
        },
        { type: 'ended', attempt, record, endMs: record.events.solveEnd },
      ]);
    });

    it('says when an attempt goes without a record, and when a DNF ended, at its time', async () => {
      const s = setup();
      const seen = milestones(s);
      const fake = await ready(s);
      const session = s.service.session()?.id ?? '';

      // Skipped while scrambling: dropped.
      turn(s, fake, 'R');
      const first = s.service.attempt()?.events.scrambleShown ?? 0;
      s.service.skip();
      expect(seen).toEqual([
        { type: 'dropped', attempt: { session, index: 1, scrambleShown: first }, clips: [] },
      ]);

      // A DNF during the solve: it ended when it was marked.
      turn(s, fake, inverse('R'));
      await settle();
      const second = s.service.attempt();
      turn(s, fake, second?.scramble ?? '');
      turn(s, fake, 'U', 400);
      s.perf.advance(900);
      const dnfMs = s.perf.hostMs;
      s.service.dnf();
      expect(seen.slice(1).map((milestone) => milestone.type)).toEqual(['armed', 'ended']);
      expect(seen[2]).toMatchObject({
        type: 'ended',
        attempt: { session, index: 1, scrambleShown: second?.events.scrambleShown },
        endMs: dnfMs,
        record: { result: { status: 'dnf' } },
      });
    });

    it('adds a clip to the attempt under way, to its record once saved, and replaces one of its kind', async () => {
      const s = setup();
      const fake = await ready(s);
      const session = s.service.session()?.id ?? '';
      const attempt = {
        session,
        index: 1,
        scrambleShown: s.service.attempt()?.events.scrambleShown ?? 0,
      };
      turn(s, fake, 'R U F');

      expect(await s.service.attachClip(attempt, clip('scramble', 10))).toBe('kept');
      turn(s, fake, inverse('R U F'), 500);
      const record = s.service.attempts()[0];
      expect(record.video).toEqual([clip('scramble', 10)]);

      expect(await s.service.attachClip(attempt, clip('solve', 20))).toBe('saved');
      expect(await s.service.attachClip(attempt, clip('scramble', 30))).toBe('saved');
      const [stored] = (await s.store.exportSession(session)).attempts;
      expect(stored.video).toEqual([clip('scramble', 30), clip('solve', 20)]);
      expect({ ...stored, video: [] }).toEqual({ ...record, video: [] });
      expect(s.service.attempts()).toEqual([stored]);
      expect(s.service.lastResult()).toEqual(stored);

      // Another attempt with that index, or none: gone.
      expect(await s.service.attachClip({ ...attempt, scrambleShown: 1 }, clip('solve', 1))).toBe(
        'gone',
      );
      expect(await s.service.attachClip({ ...attempt, index: 7 }, clip('solve', 1))).toBe('gone');
      expect(s.service.hasAttempt(attempt)).toBe(true);
      expect(s.service.hasAttempt({ ...attempt, index: 7 })).toBe(false);

      // After New session, the record of the earlier session is updated in the store.
      s.service.newSession();
      expect(s.service.session()?.id).not.toBe(session);
      expect(s.service.hasAttempt(attempt)).toBe(true);
      expect(await s.service.attachClip(attempt, clip('solve', 40))).toBe('saved');
      const [earlier] = (await s.store.exportSession(session)).attempts;
      expect(earlier.video).toEqual([clip('scramble', 30), clip('solve', 40)]);
      expect(await s.service.attachClip({ ...attempt, index: 2 }, clip('solve', 1))).toBe('gone');

      // A deleted session's attempts are gone.
      await s.service.deleteSession(session);
      expect(s.service.hasAttempt(attempt)).toBe(false);
    });

    it("puts the camera in the session's cameras, with the audio, and notes in its notes", async () => {
      const s = setup();
      const fake = await ready(s);
      const session = s.service.session()?.id ?? '';
      expect(s.service.session()).toMatchObject({ cameras: [], audio: true, notes: '' });

      s.service.putCamera(camera('FaceTime HD Camera'), false);
      s.service.putCamera(camera('FaceTime HD Camera'), false);
      s.service.putCamera({ ...camera('Phone'), label: 'phone-front' }, false);
      // Another device under `laptop` gets a label of its own (T2.14).
      expect(s.service.putCamera(camera('Studio Display Camera'), false)?.label).toBe('laptop-2');
      // The microphone of its clips (T2.12) is written with the entry, and replaced with it.
      const microphone: MicrophoneInfo = {
        label: 'Studio Display Microphone',
        processing: 'raw',
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        voiceIsolation: null,
        sampleRate: 48_000,
        channelCount: 1,
      };
      s.service.putCamera({ ...camera('Studio Display Camera'), microphone }, false);
      await s.service.addNote(session, 'clip failed: scramble of attempt 1: first');
      await s.service.addNote(session, 'clip failed: solve of attempt 1: second');
      await s.service.whenSaved();

      const stored = (await s.store.exportSession(session)).session;
      expect(stored).toEqual(s.service.session());
      expect(stored.cameras.map((entry) => [entry.label, entry.deviceLabel])).toEqual([
        ['laptop', 'FaceTime HD Camera'],
        ['phone-front', 'Phone'],
        ['laptop-2', 'Studio Display Camera'],
      ]);
      expect(stored.cameras.map((entry) => entry.microphone)).toEqual([null, null, microphone]);
      expect(stored.audio).toBe(false);
      expect(stored.notes).toBe(
        'clip failed: scramble of attempt 1: first\nclip failed: solve of attempt 1: second',
      );

      // A note for an earlier session goes to its session.json.
      turn(s, fake, 'R U F');
      turn(s, fake, inverse('R U F'), 500);
      s.service.newSession();
      expect(s.service.session()?.id).not.toBe(session);
      await s.service.addNote(session, 'third');
      expect((await s.store.exportSession(session)).session.notes).toMatch(/second\nthird$/);
      expect(s.service.session()?.notes).toBe('');
    });

    it('gives each device a label of its own in the session, the same each time; a new session starts again (T2.14)', async () => {
      const s = setup();
      const facetime = camera('FaceTime HD Camera (3A71:F4B5)');
      const logitech = camera('Logitech Webcam C930e (046d:0843)');
      // Without a session: the camera's own label, and nothing to put it in.
      expect(s.service.cameraLabel(logitech)).toBe('laptop');
      expect(s.service.putCamera(logitech, true)).toBeNull();
      const fake = await ready(s);
      const session = s.service.session()?.id ?? '';

      expect(s.service.putCamera(facetime, true)).toEqual(facetime);
      // Issue #40: the office laptop's Logitech webcam is `laptop` by the host too.
      expect(s.service.cameraLabel(logitech)).toBe('laptop-2');
      expect(s.service.putCamera(logitech, true)).toEqual({ ...logitech, label: 'laptop-2' });
      // The FaceTime camera again, opened at another size: its label back, its entry replaced.
      const smaller: CameraInfo = { ...facetime, settings: { width: 1280, height: 720 } };
      expect(s.service.putCamera(smaller, true)?.label).toBe('laptop');
      expect(s.service.putCamera(logitech, true)?.label).toBe('laptop-2');
      expect(s.service.cameraLabel(facetime)).toBe('laptop');
      expect(s.service.cameraLabel(logitech)).toBe('laptop-2');
      expect(s.service.cameraLabel(camera('USB Camera'))).toBe('laptop-3');
      await s.service.whenSaved();
      expect((await s.store.exportSession(session)).session.cameras).toEqual([
        smaller,
        { ...logitech, label: 'laptop-2' },
      ]);

      // Two cameras of one name: their device ids tell them apart (never in the records).
      const usb = camera('USB Camera (1234:5678)');
      expect(s.service.putCamera(usb, true, 'usb-a')?.label).toBe('laptop-3');
      expect(s.service.cameraLabel({ ...usb, deviceId: 'usb-b' })).toBe('laptop-4');
      expect(s.service.putCamera(usb, true, 'usb-b')?.label).toBe('laptop-4');
      expect(s.service.putCamera(usb, true, 'usb-a')?.label).toBe('laptop-3');
      expect(s.service.cameraLabel({ ...usb, deviceId: 'usb-b' })).toBe('laptop-4');
      expect(s.service.cameraLabel(usb)).toBe('laptop-3');
      expect(JSON.stringify(s.service.session())).not.toContain('usb-a');

      // A new session: the first camera takes its own label again.
      turn(s, fake, 'R U F');
      turn(s, fake, inverse('R U F'), 500);
      s.service.newSession();
      expect(s.service.session()?.cameras).toEqual([]);
      expect(s.service.cameraLabel(logitech)).toBe('laptop');
      expect(s.service.putCamera(logitech, true)?.label).toBe('laptop');
      expect(s.service.putCamera(facetime, true)?.label).toBe('laptop-2');
      expect(s.service.putCamera(usb, true)?.label).toBe('laptop-3');
      // The ids known were the last session's: there, `laptop-3` was the camera `usb-a`.
      expect(s.service.cameraLabel({ ...usb, deviceId: 'usb-b' })).toBe('laptop-3');
      await s.service.whenSaved();
      const next = (await s.store.exportSession(s.service.session()?.id ?? '')).session;
      expect(next.cameras.map((entry) => [entry.label, entry.deviceLabel])).toEqual([
        ['laptop', logitech.deviceLabel],
        ['laptop-2', facetime.deviceLabel],
        ['laptop-3', usb.deviceLabel],
      ]);
      expect((await s.store.exportSession(session)).session.cameras).toHaveLength(4);
    });

    it("gives the host's cameras their labels in their order before their entries are in, and those the session gave after (T5.5)", async () => {
      const s = setup();
      const facetime = camera('FaceTime HD Camera (3A71:F4B5)');
      const logitech = camera('Logitech Webcam C930e (046d:0843)');
      // Without a session: the order decides; a camera not open has none.
      expect(s.service.cameraLabels([facetime, null, logitech])).toEqual([
        'laptop',
        null,
        'laptop-2',
      ]);
      await ready(s);
      expect(s.service.cameraLabels([facetime, logitech])).toEqual(['laptop', 'laptop-2']);
      expect(s.service.cameraLabels([logitech, facetime])).toEqual(['laptop', 'laptop-2']);
      // Once in the session: the labels it gave, whatever the order asked, and a new camera after.
      s.service.putCamera(logitech, true);
      s.service.putCamera(facetime, true);
      expect(s.service.cameraLabels([facetime, logitech])).toEqual(['laptop-2', 'laptop']);
      expect(s.service.cameraLabels([facetime, camera('Studio Display Camera'), logitech])).toEqual(
        ['laptop-2', 'laptop-3', 'laptop'],
      );
      // Two cameras of one name, told apart by their device ids.
      const usb = camera('USB Camera (1234:5678)');
      expect(
        s.service.cameraLabels([
          { ...usb, deviceId: 'usb-a' },
          { ...usb, deviceId: 'usb-b' },
        ]),
      ).toEqual(['laptop-3', 'laptop-4']);
      // Asking puts nothing in the session.
      expect(s.service.session()?.cameras.map((entry) => entry.label)).toEqual([
        'laptop',
        'laptop-2',
      ]);
    });

    it('gives the cameras of a resumed session their labels back by their names (T2.14)', async () => {
      const store = new MemorySessionStore();
      const facetime = camera('FaceTime HD Camera (3A71:F4B5)');
      const logitech = { ...camera('Logitech Webcam C930e (046d:0843)'), label: 'laptop-2' };
      await store.createSession({ ...testSession(), cameras: [facetime, logitech] });
      const localStorage = new FakeLocalStorage();
      localStorage.setItem(CURRENT_SESSION_KEY, SESSION_A);
      const s = setup({ store, localStorage });
      await ready(s);
      expect(s.service.session()?.id).toBe(SESSION_A);

      // A page load: no device id is known, the names decide.
      expect(s.service.cameraLabel({ ...logitech, label: 'laptop' })).toBe('laptop-2');
      expect(s.service.putCamera({ ...logitech, label: 'laptop' }, true, 'c930e')?.label).toBe(
        'laptop-2',
      );
      expect(s.service.putCamera(facetime, true, 'facetime')?.label).toBe('laptop');
      expect(s.service.cameraLabel(camera('Studio Display Camera'))).toBe('laptop-3');
      expect(s.service.session()?.cameras.map((entry) => entry.label)).toEqual([
        'laptop',
        'laptop-2',
      ]);
    });

    it('gives the phones of a resumed session their labels back by their models when their cameras have one name, in whatever order they pair (T5.6)', async () => {
      const store = new MemorySessionStore();
      /** A phone's rear camera, as the host keeps it: "camera 0, facing back" on both phones. */
      const phone = (label: string, model: string | null): CameraInfo => ({
        ...camera('camera 0, facing back'),
        label,
        local: false,
        facing: 'environment',
        remote: { label: 'Android phone', platform: 'Android', model },
      });
      await store.createSession({
        ...testSession(),
        cameras: [phone('phone-rear', 'ThinkPhone by motorola'), phone('phone-rear-2', 'moto g60')],
      });
      const localStorage = new FakeLocalStorage();
      localStorage.setItem(CURRENT_SESSION_KEY, SESSION_A);
      const s = setup({ store, localStorage });
      await ready(s);
      expect(s.service.session()?.id).toBe(SESSION_A);

      // A page load: no installation id is known; the Moto pairs first, as `phone-rear` by its own
      // label, and gets its label back by its model; then the ThinkPhone.
      expect(
        s.service.putCamera(phone('phone-rear', 'moto g60'), true, 'remote:moto-id')?.label,
      ).toBe('phone-rear-2');
      expect(
        s.service.putCamera(phone('phone-rear', 'ThinkPhone by motorola'), true, 'remote:think-id')
          ?.label,
      ).toBe('phone-rear');
      // A third phone of one of those models: a camera of its own, by its id.
      expect(
        s.service.putCamera(phone('phone-rear', 'moto g60'), true, 'remote:other-moto')?.label,
      ).toBe('phone-rear-3');
      expect(s.service.session()?.cameras.map((entry) => entry.label)).toEqual([
        'phone-rear',
        'phone-rear-2',
        'phone-rear-3',
      ]);
      expect(JSON.stringify(s.service.session())).not.toContain('moto-id');
    });

    it('gives a phone of a session recorded before T5.6, whose entry has no model, its label back by the name alone', async () => {
      const store = new MemorySessionStore();
      const rear: CameraInfo = {
        ...camera('camera 0, facing back'),
        label: 'phone-rear',
        local: false,
        facing: 'environment',
        remote: { label: 'Android phone', platform: 'Android' },
      };
      await store.createSession({ ...testSession(), cameras: [rear] });
      const localStorage = new FakeLocalStorage();
      localStorage.setItem(CURRENT_SESSION_KEY, SESSION_A);
      const s = setup({ store, localStorage });
      await ready(s);
      expect(s.service.session()?.id).toBe(SESSION_A);

      // The phone, updated: it names its model now.
      const updated: CameraInfo = {
        ...rear,
        remote: { label: 'moto g60', platform: 'Android', model: 'moto g60' },
      };
      expect(s.service.putCamera(updated, true, 'remote:moto-id')?.label).toBe('phone-rear');
      // Its entry has the model from then on: another phone of that name and another model is another.
      expect(s.service.session()?.cameras).toEqual([updated]);
      const other: CameraInfo = {
        ...updated,
        remote: { label: 'ThinkPhone', platform: 'Android', model: 'ThinkPhone by motorola' },
      };
      expect(s.service.putCamera(other, true, 'remote:think-id')?.label).toBe('phone-rear-2');
    });

    it("keeps a phone's label when its model comes after its first hello, its installation known on the page (T5.6)", async () => {
      const s = setup();
      await ready(s);
      // The Moto's first hello went before its browser said its model; the ThinkPhone's with it.
      expect(s.service.putCamera(rearOf(null), true, 'remote:moto-id')?.label).toBe('phone-rear');
      expect(
        s.service.putCamera(rearOf('ThinkPhone by motorola'), true, 'remote:think-id')?.label,
      ).toBe('phone-rear-2');
      // The Moto's hello again, with its model: the same camera.
      expect(s.service.putCamera(rearOf('moto g60'), true, 'remote:moto-id')?.label).toBe(
        'phone-rear',
      );
      expect(
        s.service.session()?.cameras.map((entry) => [entry.label, entry.remote?.model]),
      ).toEqual([
        ['phone-rear', 'moto g60'],
        ['phone-rear-2', 'ThinkPhone by motorola'],
      ]);
    });

    it("after a reload, gives a phone its own entry's label before that of an entry without a model, and a camera of the host's own none of the phones' (T5.6)", async () => {
      const store = new MemorySessionStore();
      await store.createSession({
        ...testSession(),
        cameras: [rearOf(null), { ...rearOf('ThinkPhone by motorola'), label: 'phone-rear-2' }],
      });
      const localStorage = new FakeLocalStorage();
      localStorage.setItem(CURRENT_SESSION_KEY, SESSION_A);
      const s = setup({ store, localStorage });
      await ready(s);
      expect(s.service.session()?.id).toBe(SESSION_A);

      // The ThinkPhone pairs first: its own entry, not the one without a model.
      expect(
        s.service.putCamera(rearOf('ThinkPhone by motorola'), true, 'remote:think-id')?.label,
      ).toBe('phone-rear-2');
      // The Moto, whose model its first hello did not say: the entry without a model, by the name.
      expect(s.service.putCamera(rearOf('moto g60'), true, 'remote:moto-id')?.label).toBe(
        'phone-rear',
      );
      // The host's own camera of that name: a camera of its own.
      expect(s.service.putCamera(camera('camera 0, facing back'), true, 'own-camera')?.label).toBe(
        'laptop',
      );
    });

    it("keeps a camera's sync check in clock.cameras, and gives the camera's later clips its lag", async () => {
      const s = setup();
      expect(s.service.putCameraClock('laptop', SYNC)).toBe(false);
      const fake = await ready(s);
      const session = s.service.session()?.id ?? '';
      const attempt = {
        session,
        index: 1,
        scrambleShown: s.service.attempt()?.events.scrambleShown ?? 0,
      };
      turn(s, fake, 'R U F');
      // Before the check: null.
      expect(await s.service.attachClip(attempt, clip('scramble', 10))).toBe('kept');

      expect(s.service.putCameraClock('laptop', SYNC)).toBe(true);
      expect(s.service.session()?.clock.cameras).toEqual({ laptop: SYNC });
      turn(s, fake, inverse('R U F'), 500);
      expect(await s.service.attachClip(attempt, clip('solve', 20))).toBe('saved');
      // Another camera has no check; a clip that says its own lag keeps it.
      expect(
        await s.service.attachClip(attempt, { ...clip('solve', 30), camera: 'phone-front' }),
      ).toBe('saved');
      await s.service.whenSaved();
      let stored = await s.store.exportSession(session);
      expect(stored.session.clock.cameras).toEqual({ laptop: SYNC });
      expect(stored.session.clock.cube.samples).toBeGreaterThan(0);
      expect(stored.attempts[0].video.map((c) => [c.camera, c.segment, c.syncResidualMs])).toEqual([
        ['laptop', 'scramble', null],
        ['laptop', 'solve', 41.5],
        ['phone-front', 'solve', null],
      ]);
      expect(
        await s.service.attachClip(attempt, { ...clip('scramble', 11), syncResidualMs: 12 }),
      ).toBe('saved');
      expect(s.service.attempts()[0].video[0].syncResidualMs).toBe(12);

      // A check run again replaces the entry; the clips attached from then on get the new lag.
      s.service.putCameraClock('laptop', { ...SYNC, offsetMs: 38 });
      s.service.putCameraClock('phone-front', { ...SYNC, offsetMs: 60 });
      expect(s.service.session()?.clock.cameras).toEqual({
        laptop: { ...SYNC, offsetMs: 38 },
        'phone-front': { ...SYNC, offsetMs: 60 },
      });
      expect(await s.service.attachClip(attempt, clip('solve', 21))).toBe('saved');
      expect(s.service.attempts()[0].video[1].syncResidualMs).toBe(38);

      // After New session, a clip of the earlier session's attempt gets that session's lag.
      s.service.newSession();
      expect(s.service.session()?.clock.cameras).toEqual({});
      expect(await s.service.attachClip(attempt, clip('solve', 22))).toBe('saved');
      stored = await s.store.exportSession(session);
      expect(stored.attempts[0].video[1]).toMatchObject({ bytes: 22, syncResidualMs: 38 });
    });

    it("gives a native camera's solve clip its lag though its check found no motion peak, and no other camera's (N4)", () => {
      const check = { ...SYNC, motionPeakAtCheckMs: null };
      const phone = (label: string, platform: string): CameraInfo => ({
        ...camera('camera2 0, facing back'),
        label,
        local: false,
        remote: { label: 'moto g(60)', platform, model: null },
      });
      const session = {
        ...testSession(SESSION_A),
        cameras: [phone('phone-rear', 'android-native'), phone('phone-rear-2', 'Android')],
      };
      session.clock = {
        ...session.clock,
        cameras: { 'phone-rear': { ...check, offsetMs: -30 }, 'phone-rear-2': check },
      };
      const solve = (label: string): VideoClip => ({
        ...clip('solve', 20),
        camera: label,
        captureLatencyMs: { p50: 18.6, p95: 32.1, basis: 'capture-time' },
        motionPeakMs: 1.9,
        motionSpreadMs: 55,
        motionLagMs: null,
      });
      expect(withCameraLag(solve('phone-rear'), session)).toMatchObject({
        syncResidualMs: -30,
        motionLagMs: -28.1,
      });
      expect(withCameraLag(solve('phone-rear-2'), session).motionLagMs).toBeNull();
      expect(
        withCameraLag({ ...solve('phone-rear'), motionPeakMs: null }, session).motionLagMs,
      ).toBeNull();
    });

    it('creates a session with the audio setting', async () => {
      const s = setup();
      s.settings.setRecordAudio(false);
      await ready(s);
      expect(s.service.session()?.audio).toBe(false);
    });
  });

  describe('for the upload queue (T3.3)', () => {
    it("tells SessionChanges of each write, once it is done; lets an attempt's clips go without saving its record, the copy here and the store's reads saying where they are (T4.2a)", async () => {
      // The attempts' folders as the device has them, as ATTEMPT_FILES lists them.
      const folders = new Map<number, Set<string>>();
      const s = setup({
        providers: [
          {
            provide: ATTEMPT_FILES,
            useValue: {
              read: () => Promise.reject(new Error('not read here')),
              write: () => Promise.resolve(),
              list: () => Promise.resolve(folders),
            },
          },
        ],
      });
      const changes: string[] = [];
      TestBed.inject(SessionChanges).changes$.subscribe((change) => {
        changes.push(
          change.type === 'session'
            ? `session ${String(change.session.summary.attempts)}`
            : change.type === 'attempt'
              ? `attempt ${String(change.attempt.index)} ${change.attempt.video.map((c) => String(c.local ?? true)).join(',')}`
              : change.type,
        );
      });
      const fake = await ready(s);
      const session = s.service.session()?.id ?? '';
      const attempt = {
        session,
        index: 1,
        scrambleShown: s.service.attempt()?.events.scrambleShown ?? 0,
      };
      turn(s, fake, 'R U F');
      expect(await s.service.attachClip(attempt, clip('scramble', 10))).toBe('kept');
      turn(s, fake, inverse('R U F'), 500);
      expect(await s.service.attachClip(attempt, clip('solve', 20))).toBe('saved');
      await s.service.whenSaved();
      // The second write of the new session is the connection's battery report, which reaches the
      // timer right after the hardware event that began the session (T3.7).
      expect(changes).toEqual([
        'session 0',
        'session 0',
        'attempt 1 true',
        'session 1',
        'attempt 1 true,true',
      ]);
      folders.set(
        1,
        new Set([
          'attempt.json',
          'laptop.scramble.mp4',
          'laptop.scramble.frames.json',
          'laptop.solve.mp4',
          'laptop.solve.frames.json',
        ]),
      );
      const [written] = (await s.store.exportSession(session)).attempts;

      // The current session: the timer's copy says the clip is gone, the last result too; nothing is
      // written, so that the record stays as it was uploaded.
      expect(await s.service.releaseClips(attempt, ['laptop.solve.mp4'])).toBe(true);
      expect(s.service.attempts()[0].video.map((c) => c.local)).toEqual([undefined, false]);
      expect(s.service.lastResult()?.video.map((c) => c.local)).toEqual([undefined, false]);
      await s.service.whenSaved();
      expect(changes).toHaveLength(5);
      expect((await s.store.exportSession(session)).attempts).toEqual([written]);
      // Read again (the Sessions page, a session's page), it says so from the attempt's folder, which
      // the queue's deletion left without the MP4.
      folders.get(1)?.delete('laptop.solve.mp4');
      expect((await s.service.listSessions()).sessions[0]).toMatchObject({
        clips: 2,
        clipBytes: 10,
        cloudClips: 1,
      });
      const [read] = (await s.service.exportSession(session)).attempts;
      expect(read.video.map((c) => c.local)).toEqual([undefined, false]);

      // A later save of the record (a clip of another camera, T4.2's late clips) writes it without
      // `local`, as the dataset holds it; the timer's copy keeps saying where the clips are.
      const other: VideoClip = {
        ...clip('solve', 30),
        camera: 'laptop-2',
        file: 'laptop-2.solve.mp4',
        framesFile: 'laptop-2.solve.frames.json',
      };
      expect(await s.service.attachClip(attempt, other)).toBe('saved');
      await s.service.whenSaved();
      expect(changes.at(-1)).toBe('attempt 1 true,true,true');
      const [grown] = (await s.store.exportSession(session)).attempts;
      expect(grown.video.map((c) => c.local)).toEqual([undefined, undefined, undefined]);
      expect(s.service.attempts()[0].video.map((c) => c.local)).toEqual([
        undefined,
        false,
        undefined,
      ]);

      // Another attempt with that index, or none: nothing changes.
      expect(await s.service.releaseClips({ ...attempt, scrambleShown: 1 }, [])).toBe(false);
      expect(await s.service.releaseClips({ ...attempt, index: 7 }, [])).toBe(false);

      // After New session, the earlier session's attempt, as the store has it: nothing is written.
      s.service.newSession();
      const before = changes.length;
      expect(await s.service.releaseClips(attempt, ['laptop.scramble.mp4'])).toBe(true);
      expect(await s.service.releaseClips({ ...attempt, index: 2 }, [])).toBe(false);
      // A session that is not there.
      expect(
        await s.service.releaseClips(
          { session: '4b0f3c2a-0000-4000-8000-000000000000', index: 1, scrambleShown: 0 },
          [],
        ),
      ).toBe(false);
      await s.service.whenSaved();
      expect(changes.slice(before).filter((change) => change.startsWith('attempt'))).toEqual([]);
      expect((await s.store.exportSession(session)).attempts).toEqual([grown]);
      expect(s.service.saveError()).toBeNull();
      await s.service.deleteSession(session);
      expect(changes.at(-1)).toBe('session-deleted');
    });
  });

  describe('for the sync check (T2.5)', () => {
    it("drops the attempt under way without a record, makes none of the check's turns, and begins it again with its scramble and number", async () => {
      const s = setup();
      const fake = await ready(s);
      const seen: AttemptMilestone[] = [];
      s.service.milestones$.subscribe((milestone) => seen.push(milestone));
      const session = s.service.session()?.id ?? '';
      const before = s.service.attempt();
      expect(before).toMatchObject({ index: 1, scramble: 'R U F', state: 'scrambling' });

      expect(s.service.suspendForSyncCheck()).toBe(true);
      expect(s.service.suspended()).toBe(true);
      expect(s.service.phase()).toBe('sync-check');
      expect(s.service.attempt()).toBeNull();
      // The scramble stays on screen, and its number.
      expect(s.service.scramble()).toBe('R U F');
      expect(s.service.index()).toBe(1);
      expect(seen).toEqual([
        {
          type: 'dropped',
          attempt: { session, index: 1, scrambleShown: before?.events.scrambleShown },
          clips: [],
        },
      ]);

      // The check's turns: one face, turned and turned back, five times. They make no attempt, even
      // when they leave the cube solved.
      for (let k = 0; k < 5; k++) {
        turn(s, fake, 'U', 1200);
        turn(s, fake, "U'", 1200);
      }
      expect(s.service.phase()).toBe('sync-check');
      expect(s.service.attempt()).toBeNull();
      expect(s.service.attempts()).toEqual([]);
      expect(s.service.suspendForSyncCheck()).toBe(true);

      // Over: attempt 1 begins again once the cube has been still for a second (it is solved),
      // with its scramble.
      s.service.resumeAfterSyncCheck();
      expect(s.service.suspended()).toBe(false);
      expect(s.service.phase()).toBe('sync-check');
      expect(s.service.syncCheckOver()).toBe(true);
      s.timers.advance(SYNC_GRACE_MS);
      expect(s.service.syncCheckOver()).toBe(false);
      expect(s.service.phase()).toBe('scrambling');
      const again = s.service.attempt();
      expect(again).toMatchObject({
        index: 1,
        scramble: 'R U F',
        state: 'scrambling',
        events: { scrambleStart: null },
      });
      expect(again?.events.scrambleShown).toBeGreaterThan(before?.events.scrambleShown ?? 0);
      expect(s.made).toEqual(['R U F']);

      // Its record holds its own moves only.
      turn(s, fake, 'R U F');
      turn(s, fake, inverse('R U F'), 500);
      const [record] = s.service.attempts();
      expect(record.moves.map((move) => move.m)).toEqual(['R', 'U', 'F', "F'", "U'", "R'"]);
      expect(record.result).toMatchObject({
        status: 'solved',
        scrambleCorrected: false,
        scrambleExtraMoves: 0,
      });
      await s.service.whenSaved();
      expect(await s.store.loadAttempts(session)).toEqual([record]);
      expect(seen.map((milestone) => milestone.type)).toEqual(['dropped', 'armed', 'ended']);
    });

    it('begins the attempt again only once the cube is solved; a scramble begun is dropped too', async () => {
      const s = setup();
      const fake = await ready(s);
      // Two moves of the scramble made, then a check.
      turn(s, fake, 'R U');
      expect(s.service.suspendForSyncCheck()).toBe(true);
      turn(s, fake, 'D', 1200);
      s.service.resumeAfterSyncCheck();
      s.timers.advance(SYNC_GRACE_MS);

      expect(s.service.phase()).toBe('solve-first');
      expect(s.service.attempt()).toBeNull();
      expect(s.service.scramble()).toBe('R U F');
      turn(s, fake, "D' U' R'");
      expect(s.service.phase()).toBe('scrambling');
      expect(s.service.attempt()).toMatchObject({
        index: 1,
        scramble: 'R U F',
        events: { scrambleStart: null },
      });
      expect(s.service.attempts()).toEqual([]);
    });

    it('holds the suspension after the check until the cube has been still for 2 s, each turn putting it off; a dismissal ends it at once', async () => {
      const s = setup();
      const fake = await ready(s);
      expect(s.service.suspendForSyncCheck()).toBe(true);
      turn(s, fake, 'U', 1200);
      turn(s, fake, "U'", 1200);

      // The check ended: nothing begins yet.
      s.service.holdAfterSyncCheck();
      expect(s.service.suspended()).toBe(true);
      expect(s.service.syncCheckOver()).toBe(true);
      expect(s.service.phase()).toBe('sync-check');
      // Turns go on after it: each puts off the end.
      s.timers.advance(1500);
      turn(s, fake, 'F', 0);
      s.timers.advance(1500);
      turn(s, fake, "F'", 0);
      s.timers.advance(SYNC_SETTLE_MS - 1);
      expect(s.service.suspended()).toBe(true);
      expect(s.service.attempt()).toBeNull();
      // Still for 2 s: the suspension ends, and a second later attempt 1 begins, its moves its own.
      s.timers.advance(1);
      expect(s.service.suspended()).toBe(false);
      expect(s.service.attempt()).toBeNull();
      s.timers.advance(SYNC_GRACE_MS);
      expect(s.service.attempt()).toMatchObject({
        index: 1,
        scramble: 'R U F',
        state: 'scrambling',
      });

      // Another check, over: dismissed (its result closed), the suspension ends at once.
      expect(s.service.suspendForSyncCheck()).toBe(true);
      turn(s, fake, 'U', 1200);
      s.service.holdAfterSyncCheck();
      s.service.resumeAfterSyncCheck();
      expect(s.service.suspended()).toBe(false);
      expect(s.service.syncCheckOver()).toBe(true);
    });

    it('after the suspension, ignores turns until the cube has been still for a second, and begins the attempt only with it solved', async () => {
      const s = setup();
      const fake = await ready(s);
      expect(s.service.suspendForSyncCheck()).toBe(true);
      turn(s, fake, 'U', 1200);
      turn(s, fake, "U'", 1200);
      s.service.resumeAfterSyncCheck();

      // A turn and its turning back half a second apart, the check's: no attempt takes them.
      s.timers.advance(500);
      turn(s, fake, 'U', 0);
      s.timers.advance(500);
      expect(s.service.attempt()).toBeNull();
      turn(s, fake, "U'", 0);
      s.timers.advance(SYNC_GRACE_MS - 1);
      expect(s.service.attempt()).toBeNull();
      expect(s.service.phase()).toBe('sync-check');
      s.timers.advance(1);
      expect(s.service.attempt()).toMatchObject({ index: 1, events: { scrambleStart: null } });

      // The scramble is the attempt's from its first turn.
      turn(s, fake, 'R U F');
      turn(s, fake, inverse('R U F'), 500);
      const [record] = s.service.attempts();
      expect(record.moves.map((move) => move.m)).toEqual(['R', 'U', 'F', "F'", "U'", "R'"]);
    });

    it('refuses a check while an attempt is armed or solving', async () => {
      const s = setup();
      const fake = await ready(s);

      turn(s, fake, 'R U F');
      expect(s.service.phase()).toBe('armed');
      expect(s.service.suspendForSyncCheck()).toBe(false);
      turn(s, fake, "F'", 500);
      expect(s.service.phase()).toBe('solving');
      expect(s.service.suspendForSyncCheck()).toBe(false);
      expect(s.service.suspended()).toBe(false);
      // Nothing to resume: the solve goes on.
      s.service.resumeAfterSyncCheck();
      turn(s, fake, "U' R'", 500);
      expect(s.service.attempts()).toHaveLength(1);
    });

    it('between attempts, a check drops nothing, and the next attempt waits for its end', async () => {
      const s = setup();
      s.settings.setAutoAdvance(false);
      const fake = await ready(s);
      turn(s, fake, 'R U F');
      turn(s, fake, inverse('R U F'), 500);
      expect(s.service.phase()).toBe('next');

      expect(s.service.suspendForSyncCheck()).toBe(true);
      expect(s.service.phase()).toBe('sync-check');
      expect(s.service.lastResult()?.index).toBe(1);
      s.service.next();
      expect(s.service.attempt()).toBeNull();
      turn(s, fake, 'U', 1200);
      turn(s, fake, "U'", 1200);

      s.service.resumeAfterSyncCheck();
      s.timers.advance(SYNC_GRACE_MS);
      // The next scramble, made during the solve, is there once its promise has settled.
      await settle();
      expect(s.service.phase()).toBe('scrambling');
      expect(s.service.attempt()).toMatchObject({ index: 2, scramble: "L2 D B'" });
      expect(s.service.attempts()).toHaveLength(1);
    });
  });
});

/** A sync check of a camera (T2.5): 41.5 ms behind the cube. */
const SYNC: CameraClock = {
  offsetMs: 41.5,
  rttMs: 0,
  driftPpm: 0,
  clapperboardResidualMs: 12.3,
  clapperboardSamples: 5,
  samples: [{ moveHostMs: 1_790_000_010_000.5, onsetHostMs: 1_790_000_010_040.5 }],
};

/** A clip of `segment` of the laptop's camera, `bytes` long. */
function clip(segment: 'scramble' | 'solve', bytes: number): VideoClip {
  return {
    camera: 'laptop',
    segment,
    file: `laptop.${segment}.mp4`,
    bytes,
    codec: 'vp09.00.40.08',
    audio: 'opus',
    width: 1920,
    height: 1080,
    crop: null,
    fpsNominal: 30,
    frames: 90,
    firstFrameHostMs: 1_790_000_000_000,
    framesFile: `laptop.${segment}.frames.json`,
    syncResidualMs: null,
    truncatedStart: false,
  };
}

/** A camera entry of session.json, named `deviceLabel`. */
/**
 * A phone's rear camera as the host keeps it (T5.6), "camera 0, facing back" on every phone, with its
 * phone's model (null: its browser had not said one).
 */
function rearOf(model: string | null): CameraInfo {
  return {
    ...camera('camera 0, facing back'),
    label: 'phone-rear',
    local: false,
    facing: 'environment',
    remote: { label: model ?? 'Android phone', platform: 'Android', model },
  };
}

function camera(deviceLabel: string): CameraInfo {
  return {
    label: 'laptop',
    local: true,
    facing: 'unknown',
    deviceLabel,
    settings: { width: 1920, height: 1080, frameRate: 30 },
    capabilities: {},
    constraints: {},
    crop: null,
    mode: 'full',
    microphone: null,
  };
}
