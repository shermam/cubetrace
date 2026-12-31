import { TestBed } from '@angular/core/testing';
import type { CameraInfo, CloudEvent } from '@cubetrace/core';
import {
  FirestoreSignaling,
  MessageLink,
  PAIRING_TTL_MS,
  PROTOCOL_VERSION,
  answerPings,
  hashToken,
  type Clock,
  type ControlsReport,
  type DeviceInfo,
  type Message,
} from '@cubetrace/rtc';

import { ACCOUNT_LOADER } from '../auth/account-backend';
import { ACCOUNT_STORAGE_KEY, AuthService } from '../auth/auth-service';
import { ADA, FakeAccountBackend } from '../auth/fake-account';
import { bluetoothNavigator } from '../cube/cube-testing';
import { FAKE_PHONE_REAR, FakeLocalStorage, settle } from '../device/fake-browser';
import {
  controlValuesOf,
  controlsOf,
  type ClapperboardFrame,
  type MotionMeterInfo,
} from '@cubetrace/capture';

import { FakePreview, MemoryConnector, rtcTimers } from '../rtc/rtc-testing';
import { TRANSPORT_CONNECTOR } from '../rtc/transport-connector';
import { inverse, ready, setup, turn, type Setup } from '../session/session-harness';
import {
  CLOCK_RECORD_MS,
  FINISH_WAIT_MS,
  HELLO_TIMEOUT_MS,
  LEAVE_GRACE_MS,
  RECONNECT_WINDOW_MS,
  RemoteCamerasService,
  reportFacts,
} from './remote-cameras-service';
import { RemoteCameraRegistry } from './remote-camera-registry';
import {
  CONTROLS_WAIT_MS,
  NO_ANSWER_TEXT,
  SET_CONTROLS_TIMEOUT_MS,
} from './remote-controls-source';

/** The phone's rear camera, as its own session.json would describe it. */
const PHONE_CAMERA: CameraInfo = {
  label: 'phone-rear',
  local: true,
  facing: 'environment',
  deviceLabel: 'camera 0, facing back',
  settings: { width: 1080, height: 1920, frameRate: 30 },
  capabilities: {},
  constraints: {},
  crop: null,
  mode: 'full',
  microphone: null,
};

/** A small JPEG's first and last bytes. */
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 0xff, 0xd9]);

interface Rig {
  readonly s: Setup;
  readonly backend: FakeAccountBackend;
  readonly connector: MemoryConnector;
  readonly service: RemoteCamerasService;
}

/**
 * A phone that joins the session (the camera device's side of docs/RTC.md, as T4.1's Camera page
 * does it): it checks the pairing, calls, says hello, answers the pings, and sends what the test
 * asks; what the host sends it is in `received`.
 */
class Phone {
  readonly received: Message[] = [];
  link: MessageLink | null = null;
  /** The token it joined with, and the peer document of its call. */
  token = '';
  peerId = '';
  /**
   * Its installation id and model (T5.6), as its hello says them; null for both: a phone of a build
   * before T5.6, known by its label alone.
   */
  id: string | null = null;
  model: string | null = null;
  private readonly signaling: FirestoreSignaling;

  /** How many pings it answered. */
  private answers = 0;

  constructor(
    private readonly r: Rig,
    readonly label = 'ThinkPhone',
    /** The phone's clock minus the host's. */
    private readonly offsetMs = 1234.5,
    /** Its clock jumps back and forth by this much from one answer to the next (a broken clock). */
    private readonly wobbleMs = 0,
    /** It says hello this long after its channel opened (a busy page), or never (null). */
    private readonly helloAfterMs: number | null = 0,
  ) {
    this.signaling = new FirestoreSignaling(r.backend, {
      sessionId: r.s.service.session()?.id ?? '',
      uid: ADA.uid,
      now: () => r.s.perf.hostMs,
    });
  }

  /** The phone as its hello names it. */
  device(): DeviceInfo {
    return { label: this.label, platform: 'Android', id: this.id, model: this.model };
  }

  /** Whether the session takes `token` now. */
  check(token: string): Promise<string> {
    return this.signaling.checkPairing(token);
  }

  /** Calls with `token`, connects, and once the channel is open says hello and answers the pings. */
  async join(token: string): Promise<void> {
    this.token = token;
    const signaling = this.signaling.call({ tokenHash: await hashToken(token) });
    this.peerId = signaling.peerId;
    const transport = await this.r.connector.connect(signaling);
    const link = new MessageLink(transport);
    this.link = link;
    link.onMessage((message) => {
      this.received.push(message);
    });
    answerPings(
      link,
      () =>
        this.r.s.perf.hostMs + this.offsetMs + (Math.floor(this.answers++ / 2) % 2) * this.wobbleMs,
    );
    const hello = (): void => {
      link.trySend({
        type: 'hello',
        v: PROTOCOL_VERSION,
        role: 'camera',
        device: this.device(),
        app: { version: '0.4.0', commit: 'abc1234' },
        camera: PHONE_CAMERA,
      });
    };
    if (this.helloAfterMs === 0) {
      hello();
    } else if (this.helloAfterMs !== null) {
      this.r.s.timers.setTimeout(hello, this.helloAfterMs);
    }
  }

  sendState(
    changes: { recording?: boolean; fps?: number | null; latencyMs?: number | null } = {},
  ): void {
    this.link?.send({
      type: 'state',
      remoteMs: this.r.s.perf.hostMs + this.offsetMs,
      recording: changes.recording ?? true,
      framing: { x: 100, y: 200, w: 800, h: 600 },
      frame: { width: 1080, height: 1920 },
      fps: changes.fps === undefined ? 29.9 : changes.fps,
      sharpness: 41.2,
      battery: { level: 0.83, charging: true },
      thermal: 'ok',
      batteryCelsius: null,
      pressure: 'nominal',
      pressureSource: 'cpu',
      pendingClips: 0,
      latencyMs: changes.latencyMs === undefined ? 3.1 : changes.latencyMs,
    });
  }

  /** Its camera's controls (T5.2): the rear camera's, with `changes`. */
  sendControls(changes: Partial<ControlsReport> = {}): void {
    this.link?.send({
      type: 'controls',
      controls: controlsOf(FAKE_PHONE_REAR.capabilities, FAKE_PHONE_REAR.settings),
      values: controlValuesOf(FAKE_PHONE_REAR.settings),
      applied: {
        exposureMode: 'continuous',
        focusMode: 'continuous',
        whiteBalanceMode: 'continuous',
      },
      drift: [],
      remoteMs: this.r.s.perf.hostMs + this.offsetMs,
      ...changes,
    });
  }

  sendThumbnail(): void {
    this.link?.send({
      type: 'thumbnail',
      remoteMs: this.r.s.perf.hostMs + this.offsetMs,
      width: 180,
      height: 320,
      jpeg: JPEG,
    });
  }

  /** Says `leave`; the channel closes once it is out (`drop`, after the test let it go). */
  leave(reason = 'the user left'): void {
    this.link?.send({ type: 'leave', reason });
  }

  /** The connection drops without a word (the Wi-Fi went). */
  drop(): void {
    this.link?.close('the network went');
  }

  /** The messages of `type` received. */
  of<T extends Message['type']>(type: T): Extract<Message, { type: T }>[] {
    return this.received.filter((message) => message.type === type) as Extract<
      Message,
      { type: T }
    >[];
  }
}

describe('RemoteCamerasService', () => {
  let r: Rig;

  /** The timer with a session under way, signed in, and the service, with memory connections. */
  async function rig(options: { signedIn?: boolean; session?: boolean } = {}): Promise<Rig> {
    TestBed.resetTestingModule();
    const backend = new FakeAccountBackend();
    const localStorage = new FakeLocalStorage();
    if (options.signedIn !== false) {
      backend.user = ADA;
      localStorage.setItem(ACCOUNT_STORAGE_KEY, 'signed-in');
    }
    let connector: MemoryConnector | null = null;
    const s = setup({
      localStorage,
      navigator: bluetoothNavigator(true),
      providers: [
        { provide: ACCOUNT_LOADER, useValue: backend.loader },
        {
          provide: TRANSPORT_CONNECTOR,
          useValue: (signaling: Parameters<MemoryConnector['connect']>[0]) => {
            if (connector === null) {
              throw new Error('No connector yet.');
            }
            return connector.connect(signaling);
          },
        },
      ],
    });
    connector = new MemoryConnector({ delayMs: 4, timers: rtcTimers(s.perf, s.timers) });
    const service = TestBed.inject(RemoteCamerasService);
    TestBed.inject(AuthService);
    await settle();
    if (options.session !== false) {
      await ready(s);
    }
    await pump(s, 0);
    return { s, backend, connector, service };
  }

  /**
   * Moves the clock `ms` forward in `rounds` steps, running the timers due and letting the effects
   * and promises run after each: a message that answers a message needs a step of its own.
   */
  async function pump(s: Setup, ms: number, rounds = 4): Promise<void> {
    for (let k = 0; k < rounds; k++) {
      s.timers.advance(ms / rounds);
      await settle();
      await settle();
      TestBed.tick();
    }
  }

  /** Lets `ms` pass in steps of 1 s, pumping each. */
  async function pass(s: Setup, ms: number): Promise<void> {
    for (let left = ms; left > 0; left -= 1000) {
      await pump(s, Math.min(1000, left), 2);
    }
  }

  /** The events written to the account, after the diagnostics' batch delay. */
  async function events(): Promise<CloudEvent[]> {
    await pump(r.s, 5000);
    return r.backend.events.map((entry) => entry.write.event);
  }

  function kinds(all: CloudEvent[]): string[] {
    return all.map((event) => event.kind).filter((kind) => kind.startsWith('rtc.'));
  }

  /** Add camera, and the phone joins with its token: the connection made and the hellos exchanged. */
  async function paired(phone?: Phone): Promise<Phone> {
    await r.service.addCamera();
    const token = r.service.pairing()?.token ?? '';
    const joiner = phone ?? new Phone(r);
    const joining = joiner.join(token);
    await pump(r.s, 0);
    await joining;
    await pump(r.s, 10);
    return joiner;
  }

  beforeEach(async () => {
    r = await rig();
  });

  it('refuses Add camera signed out, and without a session', async () => {
    r = await rig({ signedIn: false });
    expect(r.service.blocked()).toBe('signed-out');
    await r.service.addCamera();
    expect(r.service.pairing()).toBeNull();
    expect(r.service.pairingError()).toMatch(/^Sign in first/);

    r = await rig({ session: false });
    expect(r.service.blocked()).toBe('no-session');
    await r.service.addCamera();
    expect(r.service.pairing()).toBeNull();
    expect(r.service.pairingError()).toMatch(/^Connect the cube first/);
  });

  it('publishes a pairing: a token of 8 characters, its hash in the session document for 10 minutes, the QR code’s URL', async () => {
    expect(r.service.blocked()).toBeNull();
    await r.service.addCamera();
    const pairing = r.service.pairing();
    const sessionId = r.s.service.session()?.id ?? '';
    expect(pairing?.token).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(pairing?.url).toBe(
      new URL(`camera?session=${sessionId}&token=${pairing?.token ?? ''}`, document.baseURI).href,
    );
    expect(pairing?.expiresMs).toBe(r.s.perf.hostMs + 10 * 60_000);
    // The demo session's document went to the index for it, with the pairing.
    const indexed = r.backend.sessionDocument(sessionId);
    expect(indexed?.id).toBe(sessionId);
    expect(indexed?.pairing).toEqual({
      tokenHash: await hashToken(pairing?.token ?? ''),
      expiresMs: pairing?.expiresMs,
    });
    expect(r.backend.indexWrites).toEqual([
      `sessions/${sessionId}`,
      `sessions/${sessionId} pairing`,
    ]);
    // The phone takes it; a wrong token or a typo does not.
    const phone = new Phone(r);
    expect(await phone.check(pairing?.token ?? '')).toBe('ok');
    expect(await phone.check('ABCDEFGH')).toBe('wrong-token');

    // Add camera again replaces it; Cancel takes it down.
    await r.service.addCamera();
    expect(r.service.pairing()?.token).not.toBe(pairing?.token);
    await r.service.cancelPairing();
    expect(r.service.pairing()).toBeNull();
    expect(r.backend.sessionDocument(sessionId)?.pairing).toBeNull();
  });

  it('expires the pairing after 10 minutes, and says so', async () => {
    await r.service.addCamera();
    await pass(r.s, 10 * 60_000);
    expect(r.service.pairing()).toBeNull();
    expect(r.service.pairingError()).toMatch(/^The code expired/);
    const sessionId = r.s.service.session()?.id ?? '';
    expect(r.backend.sessionDocument(sessionId)?.pairing).toBeNull();
  });

  it('answers the first phone that presents the token, closes the pairing, exchanges hellos and lists the camera in the session with `remote`', async () => {
    const phone = await paired();
    expect(r.service.pairing()).toBeNull();
    const sessionId = r.s.service.session()?.id ?? '';
    expect(r.backend.sessionDocument(sessionId)?.pairing).toBeNull();
    expect(r.connector.connections.map((c) => c.role).sort()).toEqual(['callee', 'caller']);

    const cameras = r.service.cameras();
    expect(cameras).toHaveLength(1);
    const camera = cameras[0];
    expect(camera.state).toBe('connected');
    // A phone of a build before T5.6: no installation id, no model.
    expect(camera.device).toEqual({
      label: 'ThinkPhone',
      platform: 'Android',
      id: null,
      model: null,
    });
    expect(camera.app).toEqual({ version: '0.4.0', commit: 'abc1234' });
    expect(camera.camera).toEqual(PHONE_CAMERA);
    expect(camera.label).toBe('phone-rear');
    // The host's hello came first, then the pings.
    const hello = phone.of('hello');
    expect(hello).toHaveLength(1);
    expect(hello[0]).toMatchObject({ v: PROTOCOL_VERSION, role: 'host', camera: null });
    expect(hello[0].device.label).toBe(r.s.settings.hostLabel());
    expect(phone.of('ping').length).toBeGreaterThanOrEqual(1);

    // The session's entry: the phone's camera, remote, under the label the session gives it.
    const entry = r.s.service.session()?.cameras.find((c) => c.label === 'phone-rear');
    expect(entry).toEqual({
      ...PHONE_CAMERA,
      local: false,
      remote: { label: 'ThinkPhone', platform: 'Android', model: null },
    });
    // The phone is told its label (T5.6), after the host's hello.
    expect(phone.received.map((m) => m.type).slice(0, 2)).toEqual(['hello', 'label']);
    expect(phone.of('label')).toEqual([{ type: 'label', camera: 'phone-rear' }]);

    const all = await events();
    expect(kinds(all)).toEqual(['rtc.paired', 'rtc.connected']);
    expect(all.find((e) => e.kind === 'rtc.paired')?.data).toMatchObject({
      peer: 'ThinkPhone',
      platform: 'Android',
      camera: 'phone-rear',
      facing: 'environment',
      version: '0.4.0',
    });
    expect(all.find((e) => e.kind === 'rtc.connected')?.data).toMatchObject({
      peer: 'ThinkPhone',
      reconnection: false,
    });
  });

  it('tells two phones of one name and one camera name apart by their installation ids: phone-rear and phone-rear-2, each told its label; one paired again gets its label back; one without an id is known by its name (T5.6)', async () => {
    const thinkPhone = new Phone(r, 'Android phone');
    thinkPhone.id = '1f2e3d4c-5b6a-4978-8a9b-0c1d2e3f4a5b';
    thinkPhone.model = 'ThinkPhone by motorola';
    await paired(thinkPhone);
    const moto = new Phone(r, 'Android phone', 2345.6);
    moto.id = '9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d';
    moto.model = 'moto g60';
    await paired(moto);
    // The same name, the same camera's name: two cameras, each told its label.
    expect(r.service.cameras().map((camera) => camera.label)).toEqual([
      'phone-rear',
      'phone-rear-2',
    ]);
    expect(thinkPhone.of('label')).toEqual([{ type: 'label', camera: 'phone-rear' }]);
    expect(moto.of('label')).toEqual([{ type: 'label', camera: 'phone-rear-2' }]);
    // The session has both, each with its model, and no installation id anywhere in it.
    const session = r.s.service.session();
    expect(session?.cameras.map((camera) => [camera.label, camera.remote])).toEqual([
      [
        'phone-rear',
        { label: 'Android phone', platform: 'Android', model: 'ThinkPhone by motorola' },
      ],
      ['phone-rear-2', { label: 'Android phone', platform: 'Android', model: 'moto g60' }],
    ]);
    expect(JSON.stringify(session)).not.toContain('1f2e3d4c');
    expect(JSON.stringify(session)).not.toContain('9a8b7c6d');
    // The Timer page's entries: the installation's first eight characters and the model.
    const registry = TestBed.inject(RemoteCameraRegistry);
    expect(
      registry.cameras().map((camera) => [camera.label, camera.installation, camera.model]),
    ).toEqual([
      ['phone-rear', '1f2e3d4c', 'ThinkPhone by motorola'],
      ['phone-rear-2', '9a8b7c6d', 'moto g60'],
    ]);
    // The events say which phone each pairing was.
    let all = await events();
    expect(
      all
        .filter((event) => event.kind === 'rtc.paired')
        .map((event) => [
          event.data['camera'],
          event.data['peerInstallation'],
          event.data['peerModel'],
        ]),
    ).toEqual([
      ['phone-rear', '1f2e3d4c', 'ThinkPhone by motorola'],
      ['phone-rear-2', '9a8b7c6d', 'moto g60'],
    ]);

    // The ThinkPhone leaves and pairs again with a new code: its label back, told again.
    thinkPhone.leave();
    await pump(r.s, 10);
    thinkPhone.drop();
    await pump(r.s, 10);
    expect(r.service.cameras().map((camera) => camera.label)).toEqual(['phone-rear-2']);
    const again = new Phone(r, 'Android phone');
    again.id = thinkPhone.id;
    again.model = thinkPhone.model;
    await paired(again);
    expect(r.service.cameras().map((camera) => camera.label)).toEqual([
      'phone-rear-2',
      'phone-rear',
    ]);
    expect(again.of('label')).toEqual([{ type: 'label', camera: 'phone-rear' }]);
    expect(r.s.service.session()?.cameras.map((camera) => camera.label)).toEqual([
      'phone-rear',
      'phone-rear-2',
    ]);

    // Two phones of a build before T5.6, of that name too: known by their name alone, as before
    // (one camera to the session, `phone-rear-3`), apart from those that say who they are.
    const older = new Phone(r, 'Android phone');
    await paired(older);
    const twin = new Phone(r, 'Android phone');
    await paired(twin);
    expect(r.service.cameras().map((camera) => camera.label)).toEqual([
      'phone-rear-2',
      'phone-rear',
      'phone-rear-3',
      'phone-rear-3',
    ]);
    expect(r.service.cameras()[2].device).toEqual({
      label: 'Android phone',
      platform: 'Android',
      id: null,
      model: null,
    });
    all = await events();
    expect(all.filter((event) => event.kind === 'rtc.paired').at(-1)?.data).toMatchObject({
      camera: 'phone-rear-3',
      peerInstallation: null,
      peerModel: null,
    });
  });

  it('refuses a second phone with the token once taken, and a wrong token: their documents go', async () => {
    await r.service.addCamera();
    const token = r.service.pairing()?.token ?? '';
    const first = new Phone(r, 'ThinkPhone');
    const joining = first.join(token);
    await pump(r.s, 0);
    await joining;
    await pump(r.s, 10);
    expect(r.service.cameras()).toHaveLength(1);

    // A second phone with the same token: no answer; the host deletes its offer.
    const second = new Phone(r, 'Pixel', 50);
    expect(await second.check(token)).toBe('no-pairing');
    // Its outcome is caught at once: the rejection comes while the test still pumps.
    const stray = second.join(token).then(
      () => 'connected',
      (error: unknown) => `failed: ${String(error)}`,
    );
    await pump(r.s, 50);
    const deletes = r.backend.signaling.writes.filter((write) => write.startsWith('delete '));
    expect(deletes).toHaveLength(1);
    expect(r.service.cameras()).toHaveLength(1);
    expect(r.connector.connections.map((c) => c.role).sort()).toEqual(['callee', 'caller']);
    // Its connection never completes: the documents gone end it.
    expect(await stray).toMatch(/^failed: .*the signaling closed: the documents are gone/);
  });

  it('pings every 500 ms until the fit converges and every 2 s after, tells the phone the clock sync, and once it converges records it in the session and the diagnostics, and once a minute after', async () => {
    const phone = await paired();
    await pass(r.s, 4000);
    const pings = phone.of('ping').length;
    expect(pings).toBeGreaterThanOrEqual(8);
    expect(pings).toBeLessThanOrEqual(10);
    // One clock per answer taken (the last answer may still be on its way).
    let clocks = phone.of('clock');
    expect(clocks.length).toBeGreaterThanOrEqual(pings - 1);
    expect(clocks.length).toBeLessThanOrEqual(pings);
    expect(clocks.at(-1)).toMatchObject<Partial<Clock>>({ converged: false });
    expect(Math.abs((clocks.at(-1)?.offsetMs ?? 0) - 1234.5)).toBeLessThan(1);
    expect(r.service.cameras()[0].sync).toMatchObject({ converged: false, samples: clocks.length });
    expect(r.s.service.session()?.clock.cameras['phone-rear']).toBeUndefined();

    // Ten samples over ten seconds: converged.
    await pass(r.s, 20_000);
    clocks = phone.of('clock');
    expect(clocks.at(-1)?.converged).toBe(true);
    expect(clocks.at(-1)?.rttMs).toBeCloseTo(8, 0);
    const sync = r.service.cameras()[0].sync;
    expect(sync?.converged).toBe(true);
    expect(Math.abs((sync?.offsetMs ?? 0) - 1234.5)).toBeLessThan(1);
    // The record, written as the fit converged (the samples of that moment).
    const clock = r.s.service.session()?.clock.cameras['phone-rear'];
    expect(clock).toMatchObject({ offsetMs: 0, clapperboardSamples: 0, driftPpm: 0 });
    expect(clock?.rttMs).toBeCloseTo(8, 0);
    expect(clock?.remote?.samples).toBeGreaterThanOrEqual(10);
    expect(clock?.remote?.samples).toBeLessThanOrEqual(sync?.samples ?? 0);
    expect(Math.abs((clock?.remote?.offsetMs ?? 0) - 1234.5)).toBeLessThan(1);

    // Converged, it pings every 2 s.
    const before = phone.of('ping').length;
    await pass(r.s, 10_000);
    expect(phone.of('ping').length - before).toBe(5);

    let all = await events();
    const recorded = all.filter((e) => e.kind === 'rtc.clock');
    expect(recorded).toHaveLength(1);
    // The window's round trips with it: the memory link takes 4 ms each way, every trip kept.
    expect(recorded[0].data).toMatchObject({
      why: 'converged',
      converged: true,
      camera: 'phone-rear',
      keptShare: 1,
      rttP50Ms: 8,
      rttP95Ms: 8,
    });
    expect(recorded[0].data['windowSamples']).toBe(recorded[0].data['samples']);

    // No report from the phone yet: none in the event (T5.1).
    expect(recorded[0].data['report']).toBeNull();

    // A minute into the connection, again, with the samples of the window, and the phone's last
    // report (T5.1): its health over the session, for the round report.
    phone.sendState();
    await pass(r.s, CLOCK_RECORD_MS);
    all = await events();
    const again = all.filter((e) => e.kind === 'rtc.clock');
    expect(again).toHaveLength(2);
    expect(again[1].data).toMatchObject({ why: 'minute', converged: true, keptShare: 1 });
    const report = again[1].data['report'] as Record<string, unknown> | null;
    expect({ ...report, ageMs: typeof report?.['ageMs'] }).toEqual({
      fps: 29.9,
      sharpness: 41.2,
      soft: false,
      recording: true,
      batteryLevel: 0.83,
      batteryCharging: true,
      thermal: 'ok',
      batteryCelsius: null,
      pressure: 'nominal',
      pressureSource: 'cpu',
      // T5.3: its capture latency.
      latencyMs: 3.1,
      ageMs: 'number',
    });
    const minute = r.s.service.session()?.clock.cameras['phone-rear'].remote;
    expect(minute?.samples).toBeGreaterThanOrEqual(30);
    expect(minute?.samples).toBe(again[1].data['samples']);
  });

  it('says once a minute how the clock sync goes while it does not converge, and records nothing in the session', async () => {
    // A phone whose clock jumps 30 ms back and forth every two answers: never converged.
    const phone = new Phone(r, 'ThinkPhone', 1234.5, 30);
    await paired(phone);
    await pass(r.s, CLOCK_RECORD_MS + 1000);
    expect(r.service.cameras()[0].sync?.converged).toBe(false);
    const all = await events();
    const clocks = all.filter((e) => e.kind === 'rtc.clock');
    expect(clocks.map((e) => e.data['why'])).toEqual(['syncing']);
    expect(clocks[0].data).toMatchObject({
      converged: false,
      camera: 'phone-rear',
      rttP50Ms: 8,
      rttP95Ms: 8,
    });
    // A minute of pings at 500 ms: all of them in the window, every trip kept (all 8 ms).
    expect(clocks[0].data['windowSamples']).toBeGreaterThanOrEqual(115);
    expect(clocks[0].data['keptShare']).toBe(1);
    expect(r.s.service.session()?.clock.cameras['phone-rear']).toBeUndefined();
  });

  it('gives the rtc.clock event the phone’s last report in one level, soft by this host’s threshold (T5.1)', () => {
    expect(reportFacts({ report: null, reportMs: null }, 5000, 20)).toBeNull();
    const report = {
      type: 'state' as const,
      remoteMs: 1000,
      recording: false,
      framing: null,
      frame: { width: 1080, height: 1920 },
      fps: 24.444,
      sharpness: 12.345,
      battery: { level: 0.1234, charging: false },
      thermal: 'throttled' as const,
      batteryCelsius: 54.76,
      pressure: 'serious' as const,
      pressureSource: 'thermals' as const,
      pendingClips: 0,
      latencyMs: 4.25,
    };
    expect(reportFacts({ report, reportMs: 1000 }, 3499.6, 20)).toEqual({
      fps: 24.4,
      sharpness: 12.3,
      soft: true,
      recording: false,
      batteryLevel: 0.12,
      batteryCharging: false,
      thermal: 'throttled',
      batteryCelsius: 54.8,
      pressure: 'serious',
      pressureSource: 'thermals',
      latencyMs: 4.3,
      ageMs: 2500,
    });
    // A phone of 0.4.0: no pressure; a browser without a battery or a sharpness yet.
    expect(
      reportFacts(
        {
          report: {
            ...report,
            sharpness: null,
            battery: null,
            batteryCelsius: null,
            pressure: null,
            pressureSource: null,
            latencyMs: null,
          },
          reportMs: 1000,
        },
        1000,
        10,
      ),
    ).toMatchObject({
      sharpness: null,
      soft: null,
      batteryLevel: null,
      batteryCharging: null,
      batteryCelsius: null,
      pressure: null,
      pressureSource: null,
      latencyMs: null,
      ageMs: 0,
    });
  });

  it("watches the phone's capture latency from its reports against its check's: the drift on its entry and in recording.latency; the minute's record keeps the check's anchors (T5.3)", async () => {
    const phone = await paired();
    await pass(r.s, 2000);
    // The phone's sync check, as SyncService keeps it beside its clock sync.
    const check = r.s.service.session()?.clock.cameras['phone-rear'];
    r.s.service.putCameraClock('phone-rear', {
      offsetMs: 61.3,
      rttMs: check?.rttMs ?? 0,
      driftPpm: check?.driftPpm ?? 0,
      clapperboardResidualMs: 22.5,
      clapperboardSamples: 8,
      motionPeakAtCheckMs: 81.2,
      captureLatencyAtCheckMs: 30.5,
      ...(check?.remote === undefined ? {} : { remote: check.remote }),
    });
    // Its reports every 2 s: at the check's latency, then 75 ms more.
    for (let k = 0; k < 6; k++) {
      phone.sendState({ latencyMs: 31 });
      await pass(r.s, 2000);
    }
    expect(r.service.cameras()[0].latencyDeltaMs).toBeNull();
    expect(TestBed.inject(RemoteCameraRegistry).latencyOf(r.service.cameras()[0].id)).toBe(31);
    for (let k = 0; k < 8; k++) {
      phone.sendState({ latencyMs: 106 });
      await pass(r.s, 2000);
    }
    expect(r.service.cameras()[0].latencyDeltaMs).toBe(76);
    expect(TestBed.inject(RemoteCameraRegistry).cameras()[0].latencyDeltaMs).toBe(76);
    const all = await events();
    expect(all.filter((e) => e.kind === 'recording.latency').map((e) => e.data)).toEqual([
      {
        camera: 'phone-rear',
        peer: 'ThinkPhone',
        remote: true,
        why: 'drift',
        baselineMs: 30.5,
        p50Ms: 106,
        p95Ms: null,
        deltaMs: 76,
      },
    ]);
    // A minute's record of the clock sync keeps the check's anchors as they were.
    await pass(r.s, CLOCK_RECORD_MS);
    expect(r.s.service.session()?.clock.cameras['phone-rear']).toMatchObject({
      offsetMs: 61.3,
      motionPeakAtCheckMs: 81.2,
      captureLatencyAtCheckMs: 30.5,
    });
  });

  it('keeps the phone’s state and its latest thumbnail', async () => {
    const phone = await paired();
    phone.sendState();
    phone.sendThumbnail();
    await pump(r.s, 10);
    const camera = r.service.cameras()[0];
    expect(camera.report).toMatchObject({ recording: true, fps: 29.9, sharpness: 41.2 });
    // When it came: 4 ms after it was sent, on the host clock.
    expect(camera.reportMs).toBe(r.s.perf.hostMs - 6);
    // jsdom makes no object URL; the picture's facts are kept all the same.
    expect(camera.thumbnail).toMatchObject({
      url: null,
      width: 180,
      height: 320,
      bytes: JPEG.length,
    });
    phone.sendState({ fps: 20 });
    await pump(r.s, 10);
    expect(r.service.cameras()[0].report?.fps).toBe(20);
  });

  it('removes a phone that leaves at once, keeps its entry in the session, and deletes its documents', async () => {
    const phone = await paired();
    phone.leave('the user left');
    await pump(r.s, 10);
    phone.drop();
    await pump(r.s, 10);
    expect(r.service.cameras()).toEqual([]);
    expect(r.s.service.session()?.cameras.map((c) => c.label)).toEqual(['phone-rear']);
    expect(r.backend.signaling.writes.filter((w) => w.startsWith('delete '))).toHaveLength(1);
    const all = await events();
    expect(kinds(all)).toEqual(['rtc.paired', 'rtc.connected', 'rtc.disconnected']);
    expect(all.at(-1)?.data).toMatchObject({ reason: 'left: the user left', camera: 'phone-rear' });
  });

  it('lists a phone whose connection dropped as reconnecting, answers its call again with the same token, keeps the fit, and removes it after five minutes away', async () => {
    const phone = await paired();
    await pass(r.s, 6000);
    const samples = r.service.cameras()[0].sync?.samples ?? 0;
    expect(samples).toBeGreaterThanOrEqual(3);
    phone.drop();
    await pump(r.s, 10);
    let camera = r.service.cameras()[0];
    expect(camera.state).toBe('reconnecting');
    expect(camera.label).toBe('phone-rear');

    // The phone calls again with the token it paired with: answered, the same camera, the fit kept.
    const back = new Phone(r);
    const token = r.service.pairing()?.token ?? '';
    expect(token).toBe('');
    const joining = back.join(phone.token);
    await pump(r.s, 0);
    await joining;
    await pump(r.s, 10);
    camera = r.service.cameras()[0];
    expect(camera.state).toBe('connected');
    expect(camera.id).toBe(phone.peerId);
    expect(camera.peerId).toBe(back.peerId);
    await pass(r.s, 2000);
    expect(r.service.cameras()[0].sync?.samples).toBeGreaterThan(samples);
    expect(r.service.cameras()).toHaveLength(1);
    let all = await events();
    // The fit, kept across the reconnection, converges meanwhile: its samples span ten seconds.
    expect(kinds(all)).toEqual([
      'rtc.paired',
      'rtc.connected',
      'rtc.disconnected',
      'rtc.connected',
      'rtc.clock',
    ]);
    expect(all.filter((e) => e.kind === 'rtc.connected').at(-1)?.data).toMatchObject({
      reconnection: true,
    });

    // Dropped again and not back within five minutes: removed.
    back.drop();
    await pump(r.s, 10);
    expect(r.service.cameras()[0].state).toBe('reconnecting');
    await pass(r.s, RECONNECT_WINDOW_MS - 1000);
    expect(r.service.cameras()).toHaveLength(1);
    await pass(r.s, 2000);
    expect(r.service.cameras()).toEqual([]);
    all = await events();
    expect(all.filter((e) => e.kind === 'rtc.disconnected').at(-1)?.data['reason']).toMatch(
      /^gave up/,
    );
  });

  it('Remove tells the phone, closes the connection and deletes the documents; the entry stays in the session', async () => {
    const phone = await paired();
    r.service.remove(r.service.cameras()[0].id);
    expect(r.service.cameras()).toEqual([]);
    await pump(r.s, 10);
    const left = phone.of('leave');
    expect(left).toHaveLength(1);
    expect(left[0].reason).toBe('The host removed this camera.');
    // The connection closes once the word is out.
    expect(phone.link?.state).toBe('open');
    await pump(r.s, LEAVE_GRACE_MS);
    expect(phone.link?.state).toBe('closed');
    expect(r.backend.signaling.writes.filter((w) => w.startsWith('delete '))).toHaveLength(1);
    expect(r.s.service.session()?.cameras.map((c) => c.label)).toEqual(['phone-rear']);
  });

  it('lets every camera go when the session ends, with the pairing', async () => {
    const fake = await ready(r.s);
    const phone = await paired();
    await r.service.addCamera();
    expect(r.service.pairing()).not.toBeNull();
    // A solve, so that the session has an attempt and New session may close it; nothing asked of
    // the phone (Record remote cameras off), so nothing of the session is still to come from it.
    r.s.settings.setRecordRemoteCameras(false);
    turn(r.s, fake, 'R U F');
    await pump(r.s, 1000);
    turn(r.s, fake, inverse('R U F'), 500);
    await pump(r.s, 1000);
    expect(r.s.service.attempts()).toHaveLength(1);
    r.s.service.newSession();
    await pump(r.s, 20);
    expect(r.service.cameras()).toEqual([]);
    expect(r.service.pairing()).toBeNull();
    // The hello, its label (T5.6), the live preview asked for (T4.3), the leave.
    expect(phone.received.map((m) => m.type).filter((t) => t !== 'ping' && t !== 'clock')).toEqual([
      'hello',
      'label',
      'preview',
      'leave',
    ]);
    expect(phone.of('leave')[0].reason).toBe('The host let the camera go: the session ended.');
    await pump(r.s, LEAVE_GRACE_MS);
    expect(phone.link?.state).toBe('closed');
  });

  it('keeps a camera with clips of the ended session still to come, 15 s at most, then lets it go and notes them missing', async () => {
    const fake = await ready(r.s);
    const phone = await paired();
    const ended = r.s.service.session()?.id ?? '';
    turn(r.s, fake, 'R U F');
    await pump(r.s, 1000);
    turn(r.s, fake, inverse('R U F'), 500);
    await pump(r.s, 1000);
    // New session right after the solve: the attempt's two clips were asked for (T4.2), and this
    // phone does not answer them; the camera stays, connected, and the list says what it waits for.
    r.s.service.newSession();
    await pump(r.s, 20);
    expect(r.s.service.session()?.id).not.toBe(ended);
    expect(r.service.cameras()).toHaveLength(1);
    expect(r.service.cameras()[0]).toMatchObject({ state: 'finishing', clipsLeft: 2 });
    expect(r.service.pairing()).toBeNull();
    expect(phone.of('leave')).toEqual([]);
    // Nothing of it goes into the new session.
    expect(r.s.service.session()?.cameras).toEqual([]);
    await pass(r.s, FINISH_WAIT_MS - 1000);
    expect(phone.of('leave')).toEqual([]);
    await pass(r.s, 2000);
    expect(r.service.cameras()).toEqual([]);
    expect(phone.of('leave').map((m) => m.reason)).toEqual([
      'The host let the camera go: the session ended.',
    ]);
    await pump(r.s, LEAVE_GRACE_MS);
    expect(phone.link?.state).toBe('closed');
    // The ended session's notes say whose clips are missing, and why.
    const notes = (await r.s.store.exportSession(ended)).session.notes.split('\n');
    expect(notes).toEqual(
      ['scramble', 'solve'].map(
        (segment) =>
          `remote clip missing: ${segment} of attempt 1 from phone-rear: the phone left (the session ended; its last clips did not come within 15 s)`,
      ),
    );
    const all = await events();
    expect(all.filter((e) => e.kind === 'rtc.disconnected').at(-1)?.data).toMatchObject({
      reason: 'the session ended; its last clips did not come within 15 s',
    });
  });

  it('lets a camera waiting for its last clips go at once when it is removed, or when its connection ends', async () => {
    const fake = await ready(r.s);
    const phone = await paired();
    turn(r.s, fake, 'R U F');
    await pump(r.s, 1000);
    turn(r.s, fake, inverse('R U F'), 500);
    await pump(r.s, 1000);
    r.s.service.newSession();
    await pump(r.s, 20);
    expect(r.service.cameras()[0].state).toBe('finishing');
    r.service.remove(r.service.cameras()[0].id);
    expect(r.service.cameras()).toEqual([]);
    await pump(r.s, 10);
    expect(phone.of('leave').map((m) => m.reason)).toEqual(['The host removed this camera.']);

    // Another phone, another session ended: its connection drops while it waits.
    r = await rig();
    const again = await ready(r.s);
    const second = await paired();
    turn(r.s, again, 'R U F');
    await pump(r.s, 1000);
    turn(r.s, again, inverse('R U F'), 500);
    await pump(r.s, 1000);
    r.s.service.newSession();
    await pump(r.s, 20);
    expect(r.service.cameras()[0].state).toBe('finishing');
    second.drop();
    await pump(r.s, 10);
    expect(r.service.cameras()).toEqual([]);
  });

  it('gives a phone of another protocol version up, with the reason', async () => {
    await r.service.addCamera();
    const token = r.service.pairing()?.token ?? '';
    const phone = new Phone(r);
    const signaling = new FirestoreSignaling(r.backend, {
      sessionId: r.s.service.session()?.id ?? '',
      uid: ADA.uid,
      now: () => r.s.perf.hostMs,
    }).call({ tokenHash: await hashToken(token) });
    const connecting = r.connector.connect(signaling);
    await pump(r.s, 0);
    const transport = await connecting;
    const link = new MessageLink(transport);
    link.onMessage((message) => phone.received.push(message));
    link.send({
      type: 'hello',
      v: 2,
      role: 'camera',
      device: { label: 'ThinkPhone', platform: 'Android', id: null, model: null },
      app: { version: '0.5.0', commit: 'def5678' },
      camera: null,
    });
    await pump(r.s, 20);
    expect(r.service.cameras()).toEqual([]);
    await pump(r.s, 20);
    expect(phone.of('leave')[0]?.reason).toMatch(/protocol version 2/);
    await pump(r.s, LEAVE_GRACE_MS);
    expect(transport.state).toBe('closed');
    const all = await events();
    expect(all.find((e) => e.kind === 'rtc.failed')?.data).toMatchObject({ step: 'version' });
  });

  it('closes a first connection whose phone never says hello, and waits for its call again until the pairing’s ten minutes are up', async () => {
    expect(HELLO_TIMEOUT_MS).toBe(15_000);
    await r.service.addCamera();
    const token = r.service.pairing()?.token ?? '';
    const signaling = new FirestoreSignaling(r.backend, {
      sessionId: r.s.service.session()?.id ?? '',
      uid: ADA.uid,
      now: () => r.s.perf.hostMs,
    }).call({ tokenHash: await hashToken(token) });
    const connecting = r.connector.connect(signaling);
    await pump(r.s, 0);
    const transport = await connecting;
    expect(r.service.cameras()).toHaveLength(1);
    expect(r.service.cameras()[0].state).toBe('connecting');
    await pass(r.s, HELLO_TIMEOUT_MS + 1000);
    expect(transport.state).toBe('closed');
    // Still listed, connecting: the token is the phone's, which calls again (T4.2b)...
    expect(r.service.cameras().map((c) => c.state)).toEqual(['connecting']);
    let all = await events();
    expect(all.find((e) => e.kind === 'rtc.failed')?.data).toMatchObject({
      step: 'hello',
      reason: 'the phone sent no hello',
    });
    // ...until the pairing's ten minutes from the moment it took the token are up.
    await pass(r.s, PAIRING_TTL_MS - HELLO_TIMEOUT_MS - 10_000);
    expect(r.service.cameras()).toHaveLength(1);
    await pass(r.s, 5000);
    expect(r.service.cameras()).toEqual([]);
    all = await events();
    expect(kinds(all)).toEqual(['rtc.failed']);
  });

  it('answers a phone’s call again when its first connection failed, and pairs on the second', async () => {
    await r.service.addCamera();
    const token = r.service.pairing()?.token ?? '';
    // The host's side of the first call cannot be made (ICE, say): the camera stays connecting.
    r.connector.failNext = new Error('The connection failed: ICE failed.');
    r.connector.failRole = 'callee';
    const first = new Phone(r);
    const lost = first.join(token).then(
      () => 'connected',
      (error: unknown) => `failed: ${String(error)}`,
    );
    await pump(r.s, 50);
    expect(await lost).toMatch(/^failed: .*the signaling closed/u);
    expect(r.service.cameras().map((c) => c.state)).toEqual(['connecting']);
    expect(r.service.pairing()).toBeNull();
    // The phone calls again with the token it was given: answered, as a camera of the list.
    const again = new Phone(r);
    const joining = again.join(token);
    await pump(r.s, 0);
    await joining;
    await pump(r.s, 10);
    expect(r.service.cameras()).toHaveLength(1);
    expect(r.service.cameras()[0]).toMatchObject({ state: 'connected', peerId: again.peerId });
    expect(again.of('hello')).toHaveLength(1);

    // A first connection whose channel closes before the phone's hello: the same, at once.
    r = await rig();
    await r.service.addCamera();
    const second = r.service.pairing()?.token ?? '';
    const silent = new Phone(r, 'ThinkPhone', 1234.5, 0, null);
    const opening = silent.join(second);
    await pump(r.s, 0);
    await opening;
    await pump(r.s, 10);
    silent.drop();
    await pump(r.s, 10);
    expect(r.service.cameras().map((c) => c.state)).toEqual(['connecting']);
    const back = new Phone(r);
    const rejoining = back.join(second);
    await pump(r.s, 0);
    await rejoining;
    await pump(r.s, 10);
    expect(r.service.cameras()[0].state).toBe('connected');
    const all = await events();
    expect(kinds(all)).toEqual(['rtc.failed', 'rtc.paired', 'rtc.connected']);
    expect(all.find((e) => e.kind === 'rtc.failed')?.data).toMatchObject({
      step: 'hello',
      reason: "the connection closed before the phone's hello",
    });
    expect(all.find((e) => e.kind === 'rtc.connected')?.data).toMatchObject({
      reconnection: false,
    });
  });

  it('pairs with a hello that comes late but within the wait, and says its own only once the phone’s came', async () => {
    // The phone's page is busy: its hello comes 12 s after the channel opened.
    const phone = new Phone(r, 'ThinkPhone', 1234.5, 0, 12_000);
    await paired(phone);
    expect(r.service.cameras()[0].state).toBe('connecting');
    await pass(r.s, 11_000);
    expect(r.service.cameras()[0].state).toBe('connecting');
    // The host speaks second: nothing of it before the phone's hello (a frame sent the moment the
    // channel opened could find the phone's page without its channel open yet, T4.2b).
    expect(phone.received).toEqual([]);
    await pass(r.s, 2000);
    expect(r.service.cameras()[0].state).toBe('connected');
    expect(phone.received[0]).toMatchObject({ type: 'hello', role: 'host' });
    const all = await events();
    expect(kinds(all)).toEqual(['rtc.paired', 'rtc.connected']);
  });

  // ---- T4.3: the live preview, the cameras for the Timer page, the sync check's motion ----

  it('asks the phone for its live preview as Live preview from phones says, and gives the Timer page each camera with its track (T4.3)', async () => {
    r.connector.previews = true;
    const phone = await paired();
    phone.sendState();
    await pump(r.s, 10);
    // On by default: the phone is asked for it once the hellos are exchanged.
    expect(phone.of('preview')).toEqual([{ type: 'preview', on: true }]);
    const registry = TestBed.inject(RemoteCameraRegistry);
    const track = (r.connector.last('callee').transport.preview as FakePreview).track;
    expect(track).not.toBeNull();
    expect(registry.cameras()).toEqual([
      {
        id: r.service.cameras()[0].id,
        name: 'ThinkPhone',
        // A phone of a build before T5.6 (T5.6): neither.
        installation: null,
        model: null,
        label: 'phone-rear',
        session: r.s.service.session()?.id,
        state: 'connected',
        sinceMs: r.service.cameras()[0].sinceMs,
        synced: true,
        converged: false,
        recording: true,
        framing: { x: 100, y: 200, w: 800, h: 600 },
        frame: { width: 1080, height: 1920 },
        deviceLabel: 'camera 0, facing back',
        preview: track,
        thumbnail: null,
        // Its last report, for its status line (T5.1).
        report: r.service.cameras()[0].report,
        reportMs: r.service.cameras()[0].reportMs,
        // What its camera changed by itself (T5.2): nothing.
        drift: [],
        // Its capture latency's drift (T5.3): none, without a check.
        latencyDeltaMs: null,
      },
    ]);
    expect(registry.cameras()[0].report).toMatchObject({ pressure: 'nominal', fps: 29.9 });
    expect(r.service.cameras()[0].preview).toBe(track);

    // Off, then on again: each phone connected is told.
    r.s.settings.setLivePreviewFromPhones(false);
    await pump(r.s, 10);
    r.s.settings.setLivePreviewFromPhones(true);
    await pump(r.s, 10);
    expect(phone.of('preview').map((m) => m.on)).toEqual([true, false, true]);

    // The connection drops: no track until the phone is back.
    phone.drop();
    await pump(r.s, 10);
    expect(registry.cameras()[0]).toMatchObject({ state: 'reconnecting', preview: null });
    // Off before the phone pairs: it is asked for none.
    r.s.settings.setLivePreviewFromPhones(false);
    const second = await paired(new Phone(r, 'Pixel'));
    await pump(r.s, 10);
    expect(second.of('preview')).toEqual([{ type: 'preview', on: false }]);
  });

  it("measures a phone's frames for a sync check: sync-start, each frame of its motion on the host clock, its meter, its error, sync-stop (T4.3)", async () => {
    const phone = await paired();
    await pass(r.s, 3000);
    const registry = TestBed.inject(RemoteCameraRegistry);
    const id = r.service.cameras()[0].id;
    const samples: ClapperboardFrame[] = [];
    const errors: string[] = [];
    const meters: MotionMeterInfo[] = [];
    const watch = (): (() => void) | null =>
      registry.watchMotion(
        id,
        (sample) => samples.push(sample),
        (message) => errors.push(message),
        (meter) => meters.push(meter),
      );
    const stop = watch();
    expect(stop).not.toBeNull();
    await pump(r.s, 10);
    const check = phone.of('sync-start')[0].id;
    // The phone's clock is 1234.5 ms ahead: its arrivals, as the phone says them.
    const arrival = r.s.perf.hostMs + 1234.5 - 40;
    phone.link?.send({
      type: 'sync-motion',
      id: check,
      frames: [
        {
          timestampUs: 5_000_000_000,
          arrivalMs: arrival,
          receivedMs: arrival + 3,
          mean: 2,
          changed: 0.3,
          costMs: 1,
        },
      ],
    });
    phone.link?.send({
      type: 'sync-meter',
      id: check,
      meter: {
        format: 'NV12',
        path: 'copy',
        frameWidth: 1080,
        frameHeight: 1920,
        region: { x: 100, y: 200, w: 800, h: 600 },
        planeWidth: 160,
        planeHeight: 120,
        changeLevels: 12,
      },
    });
    // Another check's frames are not this one's.
    phone.link?.send({ type: 'sync-motion', id: check + 1, frames: [] });
    await pump(r.s, 10);
    expect(samples).toHaveLength(1);
    expect(samples[0].arrivalHostMs).toBeCloseTo(arrival - 1234.5, 1);
    expect(samples[0].receivedHostMs).toBeCloseTo(arrival - 1234.5 + 3, 1);
    expect(samples[0]).toMatchObject({ timestampUs: 5_000_000_000, changed: 0.3, costMs: 1 });
    expect(meters).toEqual([expect.objectContaining({ format: 'NV12', planeWidth: 160 })]);
    expect(registry.clockRecord(id)?.samples).toBeGreaterThan(0);
    expect(registry.clockRecord(id)?.offsetMs).toBeCloseTo(1234.5, 1);

    stop?.();
    await pump(r.s, 10);
    expect(phone.of('sync-stop')).toEqual([{ type: 'sync-stop', id: check }]);

    // The phone cannot measure.
    watch();
    await pump(r.s, 10);
    const second = phone.of('sync-start')[1].id;
    phone.link?.send({ type: 'sync-error', id: second, message: 'the phone is not recording' });
    await pump(r.s, 10);
    expect(errors).toEqual(['the phone: the phone is not recording']);

    // The connection ends under a check: it ends too; the camera is not connected any more.
    watch();
    await pump(r.s, 10);
    phone.drop();
    await pump(r.s, 10);
    expect(errors.at(-1)).toBe("the phone's connection ended");
    expect(watch()).toBeNull();
    expect(
      registry.watchMotion(
        'nobody',
        () => undefined,
        () => undefined,
        () => undefined,
      ),
    ).toBe(null);
  });

  // ---- N4: the capture mode of a native camera ----

  it("changes a phone's capture mode: its camera closed and opened again, the panel waiting; the session's camera follows the hello, under its label (N4)", async () => {
    const phone = await paired();
    const source = r.service.controlsOf(r.service.cameras()[0].id);
    const modes = [
      { id: '1080p120', width: 1920, height: 1080, fps: 120 },
      { id: '720p240', width: 1280, height: 720, fps: 240 },
    ];
    const inMode = (id: string): Partial<ControlsReport> => ({
      controls: { ...controlsOf({}, {}), focusModes: ['continuous', 'manual'], modes },
      values: { focusMode: 'continuous', mode: id },
    });
    const hello = (camera: CameraInfo | null): void => {
      phone.link?.send({
        type: 'hello',
        v: PROTOCOL_VERSION,
        role: 'camera',
        device: phone.device(),
        app: { version: '0.6.0', commit: 'abc1234' },
        camera,
      });
    };
    phone.sendControls(inMode('1080p120'));
    await pump(r.s, 10);
    const switched = source?.setCaptureMode('720p240');
    await pump(r.s, 10);
    expect(phone.of('set-controls')).toEqual([
      { type: 'set-controls', values: { mode: '720p240' } },
    ]);
    hello(null);
    await pump(r.s, 10);
    expect(source?.state()).toBe('ready');
    expect(source?.busy()).toBe(true);
    hello({ ...PHONE_CAMERA, settings: { width: 1280, height: 720, frameRate: 240 } });
    phone.sendControls(inMode('720p240'));
    await pump(r.s, 10);
    await switched;
    expect(source?.busy()).toBe(false);
    expect(source?.values().mode).toBe('720p240');
    expect(r.s.service.session()?.cameras.filter((camera) => !camera.local)).toMatchObject([
      { label: 'phone-rear', settings: { width: 1280, height: 720, frameRate: 240 } },
    ]);
    const said = (await events()).filter((event) => event.kind === 'remote.controls');
    expect(said.map((event) => [event.data['set'], event.data['outcome']])).toEqual([
      ['mode', 'ok'],
    ]);
  });

  // ---- T5.2: the phone's camera controls ----

  it('gives each phone its controls: a change sent and in flight until answered, refused, unanswered, each said in the diagnostics; the drift on its entry, reset from the Timer page (T5.2)', async () => {
    const phone = await paired();
    const id = r.service.cameras()[0].id;
    const source = r.service.controlsOf(id);
    expect(source).not.toBeNull();
    expect(source?.state()).toBe('waiting');
    phone.sendControls();
    await pump(r.s, 10);
    expect(source?.state()).toBe('ready');
    expect(source?.controls()?.focusModes).toEqual(['continuous', 'single-shot', 'manual']);
    expect(source?.values().focusMode).toBe('continuous');

    // Manual focus: sent, in flight until the phone's controls say it.
    const manual = source?.set('focusMode', 'manual');
    expect(source?.busy()).toBe(true);
    await pump(r.s, 10);
    expect(phone.of('set-controls')).toEqual([
      { type: 'set-controls', values: { focusMode: 'manual' } },
    ]);
    phone.sendControls({
      values: { ...controlValuesOf(FAKE_PHONE_REAR.settings), focusMode: 'manual' },
    });
    await pump(r.s, 10);
    await manual;
    expect(source?.busy()).toBe(false);
    expect(source?.values().focusMode).toBe('manual');

    // A value refused: the phone's words.
    void source?.set('zoom', 3);
    await pump(r.s, 10);
    phone.link?.send({ type: 'controls-failed', message: 'The camera refused the change (no).' });
    await pump(r.s, 10);
    expect(source?.error()).toBe('The camera refused the change (no).');
    expect(source?.busy()).toBe(false);

    // Reset to auto without an answer: given up after 3 s.
    void source?.reset();
    await pass(r.s, SET_CONTROLS_TIMEOUT_MS);
    expect(phone.of('set-controls').at(-1)).toEqual({ type: 'set-controls', reset: true });
    expect(source?.error()).toBe(NO_ANSWER_TEXT);
    expect(source?.busy()).toBe(false);

    // The phone's camera set its focus to manual by itself: on its entry and the Timer page's, and
    // Reset there sends the automatic mode.
    const focus = { name: 'focusMode', expected: 'continuous', actual: 'manual' } as const;
    phone.sendControls({ drift: [focus] });
    await pump(r.s, 10);
    expect(r.service.cameras()[0].drift).toEqual([focus]);
    const registry = TestBed.inject(RemoteCameraRegistry);
    expect(registry.cameras()[0].drift).toEqual([focus]);
    registry.resetDrift(id);
    await pump(r.s, 10);
    expect(phone.of('set-controls').at(-1)).toEqual({
      type: 'set-controls',
      values: { focusMode: 'continuous' },
    });
    phone.sendControls();
    await pump(r.s, 10);
    expect(registry.cameras()[0].drift).toEqual([]);

    // Its camera off (a hello without one): no controls to show.
    phone.link?.send({
      type: 'hello',
      v: PROTOCOL_VERSION,
      role: 'camera',
      device: phone.device(),
      app: { version: '0.4.0', commit: 'abc1234' },
      camera: null,
    });
    await pump(r.s, 10);
    expect(source?.state()).toBe('no-camera');
    expect(source?.controls()).toBeNull();

    const all = await events();
    expect(
      all
        .filter((event) => event.kind === 'remote.controls')
        .map((event) => [event.data['set'], event.data['outcome'], event.data['message']]),
    ).toEqual([
      ['focusMode', 'ok', null],
      ['zoom', 'failed', 'The camera refused the change (no).'],
      ['reset', 'no-answer', NO_ANSWER_TEXT],
      ['focusMode', 'ok', null],
    ]);
    expect(all.find((event) => event.kind === 'remote.controls')?.data).toMatchObject({
      camera: 'phone-rear',
      peer: 'ThinkPhone',
    });
  });

  it("says a phone's build has no remote controls when it sends none within 5 s of the hellos (T5.2)", async () => {
    await paired();
    const source = r.service.controlsOf(r.service.cameras()[0].id);
    await pass(r.s, CONTROLS_WAIT_MS);
    expect(source?.state()).toBe('unsupported');
    expect(r.service.controlsOf('nobody')).toBeNull();
  });
});
