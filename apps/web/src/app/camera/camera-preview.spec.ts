import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { LumaSampler, type Canvas2D } from '@cubetrace/capture';
import type { AttemptRecord, VideoClip } from '@cubetrace/core';

import { bluetoothNavigator } from '../cube/cube-testing';
import {
  FAKE_FACETIME,
  FAKE_PHONE_FRONT,
  FAKE_PHONE_REAR,
  FAKE_WEBCAM,
  FakeMediaDevices,
  FakeVideoFrames,
  settle,
  type FakeCamera,
  type FakeVideoTrack,
} from '../device/fake-browser';
import { SettingsService } from '../settings/settings-service';
import { StorageService } from '../device/storage-service';
import { ready, setup, turn, type Setup } from '../session/session-harness';
import { CameraPreview } from './camera-preview';
import { CameraService, LUMA_SAMPLER } from './camera-service';
import { HostCamerasService } from './host-cameras-service';
import { CAPTURE_STARTER, CLIP_TAIL_MS, ENCODER_SETTLE_MS } from './recording-service';
import { FakeCaptureStarter, statsOf } from './recording-testing';
import { RemoteCameraRegistry } from './remote-camera-registry';
import { SyncService } from './sync-service';
import { FakeRemoteSource, remotePhone } from './sync-testing';

/** A canvas whose pixels are squares of 20, dark and light: a sharp picture. */
class CheckerCanvas implements Canvas2D<CanvasImageSource> {
  drawImage(): void {
    // The pattern is fixed.
  }

  getImageData(_sx: number, _sy: number, sw: number, sh: number): { data: Uint8ClampedArray } {
    const data = new Uint8ClampedArray(sw * sh * 4);
    for (let i = 0; i < sw * sh; i++) {
      const value = (Math.floor((i % sw) / 20) + Math.floor(i / sw / 20)) % 2 ? 40 : 220;
      data.set([value, value, value, 255], i * 4);
    }
    return { data };
  }
}

describe('CameraPreview', () => {
  let frames: FakeVideoFrames;
  let fixture: ComponentFixture<CameraPreview>;
  let s: Setup;
  let starter: FakeCaptureStarter;

  async function render(cameras: readonly FakeCamera[] = [FAKE_WEBCAM]): Promise<CameraService> {
    frames = new FakeVideoFrames();
    starter = new FakeCaptureStarter();
    // jsdom's <video> does not play.
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    s = setup({
      navigator: { ...bluetoothNavigator(true), mediaDevices: new FakeMediaDevices(cameras) },
      providers: [
        { provide: CAPTURE_STARTER, useValue: starter },
        {
          provide: LUMA_SAMPLER,
          useValue: new LumaSampler<CanvasImageSource>(() => new CheckerCanvas()),
        },
      ],
    });
    fixture = TestBed.createComponent(CameraPreview);
    await update();
    return TestBed.inject(CameraService);
  }

  async function update(): Promise<void> {
    TestBed.tick();
    await settle();
    await fixture.whenStable();
  }

  // jsdom's <video> presents no frames: the tests present them, through `frames`.
  beforeAll(() => {
    Object.defineProperty(HTMLVideoElement.prototype, 'requestVideoFrameCallback', {
      configurable: true,
      value: (callback: VideoFrameRequestCallback) => frames.requestVideoFrameCallback(callback),
    });
    Object.defineProperty(HTMLVideoElement.prototype, 'cancelVideoFrameCallback', {
      configurable: true,
      value: (handle: number) => {
        frames.cancelVideoFrameCallback(handle);
      },
    });
  });

  afterAll(() => {
    Reflect.deleteProperty(HTMLVideoElement.prototype, 'requestVideoFrameCallback');
    Reflect.deleteProperty(HTMLVideoElement.prototype, 'cancelVideoFrameCallback');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function host(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function element(testId: string): HTMLElement | null {
    return host().querySelector(`[data-testid="${testId}"]`);
  }

  function text(testId: string): string | undefined {
    return element(testId)?.textContent.replace(/\s+/g, ' ').trim();
  }

  function samples(): number {
    return TestBed.inject(CameraService).sharpnessSamples();
  }

  it('is not there while the camera is off; on, it plays the camera with the framing rectangle', async () => {
    const camera = await render();
    expect(host().classList.contains('shown')).toBe(false);
    expect(element('camera-preview-box')).toBeNull();

    await camera.start();
    await update();
    expect(host().classList.contains('shown')).toBe(true);
    const video = element('camera-preview') as HTMLVideoElement;
    expect(video.muted).toBe(true);
    expect(video.srcObject).toBe(camera.stream());
    expect(element('camera-preview-box')?.querySelector('.frame')?.classList).not.toContain(
      'mirrored',
    );
    // The preview measures the frames.
    expect(frames.waiting).toBe(1);
    const framing = element('camera-preview-framing');
    expect([framing?.style.left, framing?.style.width]).toEqual(['0%', '100%']);
    camera.setFraming({ x: 480, y: 270, w: 960, h: 540 });
    await update();
    expect([framing?.style.left, framing?.style.top, framing?.style.width]).toEqual([
      '25%',
      '25%',
      '50%',
    ]);
    expect(text('camera-status')).toBe('– fps · sharpness – · idle · storage 0%');

    frames.present(20, 50);
    await update();
    expect(text('camera-status-fps')).toBe('20.0 fps');
    const sharpness = element('camera-status-sharpness');
    expect(sharpness?.getAttribute('data-good')).toBe('true');
    expect(sharpness?.querySelector('.value')?.classList).toContain('good');
    expect(Number(sharpness?.querySelector('.value')?.textContent)).toBeGreaterThan(1000);
    expect(sharpness?.title).toBe(
      'Sharpness of the framing rectangle: good (20 or more, Settings).',
    );

    camera.stop();
    await update();
    expect(host().classList.contains('shown')).toBe(false);
    expect(element('camera-preview')).toBeNull();
    expect(frames.waiting).toBe(0);
  });

  it('is mirrored for a front camera, rectangle included', async () => {
    const camera = await render([FAKE_PHONE_FRONT]);
    await camera.start();
    await update();
    expect(element('camera-preview-box')?.querySelector('.frame')?.classList).toContain('mirrored');
    expect(element('camera-preview-framing')).not.toBeNull();
  });

  it("over a phone's Timer page: the frames' proportions, the line over the picture, no sync check", async () => {
    const camera = await render([FAKE_PHONE_FRONT]);
    // The Timer page's own sync check, which then shows the checks.
    const sync = TestBed.inject(SyncService);
    fixture.componentRef.setInput('overlay', true);
    await camera.start();
    await update();
    expect(host().classList).toContain('overlay');
    expect(host().classList).toContain('shown');
    const box = element('camera-preview-box');
    expect(box?.querySelector('.frame')?.classList).toContain('mirrored');
    // 16:9 until a frame says otherwise; the ThinkPhone's frames are upright.
    expect(Number(box?.style.getPropertyValue('--aspect'))).toBeCloseTo(16 / 9, 6);
    frames.present(2, 50, 1080, 1920);
    await update();
    expect(Number(box?.style.getPropertyValue('--aspect'))).toBeCloseTo(9 / 16, 6);
    expect(text('camera-status')).toMatch(/ fps · sharpness \S+ · idle · storage 0%$/);
    expect(element('camera-preview-framing')).not.toBeNull();

    // Recording, the sync check is due: the Timer page shows it, under the time, not this.
    await ready(s);
    await update();
    starter.last.emitStats(statsOf(5));
    await update();
    expect(sync.visible()).toBe(true);
    expect(host().querySelector('app-sync-check')).toBeNull();

    // Back beside or under the time: the sync check under the line again.
    fixture.componentRef.setInput('overlay', false);
    await update();
    expect(host().classList).not.toContain('overlay');
    expect(element('sync-check')?.getAttribute('data-state')).toBe('framing');
  });

  it('holds the sharpness meter while an attempt is armed or solving', async () => {
    const camera = await render();
    await camera.start();
    const fake = await ready(s);
    await update();
    expect(s.service.phase()).toBe('scrambling');
    frames.present(1, 40);
    expect(samples()).toBe(1);

    // Scrambled: armed, then solving; 2 s of frames each, and no measurement.
    turn(s, fake, 'R U F');
    await update();
    expect(s.service.phase()).toBe('armed');
    frames.present(50, 40);
    expect(samples()).toBe(1);
    turn(s, fake, "F'");
    await update();
    expect(s.service.phase()).toBe('solving');
    frames.present(50, 40);
    expect(samples()).toBe(1);
    // Solved: measured again at once, then twice a second.
    turn(s, fake, "U' R'");
    await update();
    expect(s.service.phase()).not.toBe('solving');
    frames.present(26, 40);
    expect(samples()).toBe(3);
  });

  it('says what the recording does, and how full storage is', async () => {
    const camera = await render();
    await camera.start();
    await update();
    expect(text('camera-status-recording')).toBe('idle');

    // A cube, so a session: the pipeline starts, then records.
    const fake = await ready(s);
    await update();
    expect(text('camera-status-recording')).toBe('starting');
    starter.last.emitStats(statsOf(5));
    await update();
    const recording = element('camera-status-recording');
    expect(recording?.getAttribute('data-status')).toBe('recording');
    expect(recording?.querySelector('.dot')).not.toBeNull();
    // The sync check (T2.5) is due with the recording, under the status line, and asks first for a
    // framing rectangle around the cube (T2.8: the whole frame is framed); Later hides it.
    const status = element('camera-status');
    const sync = element('sync-check');
    expect(sync?.getAttribute('data-state')).toBe('framing');
    expect(
      status !== null &&
        sync !== null &&
        (status.compareDocumentPosition(sync) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    ).toBe(true);
    TestBed.inject(SyncService).later();
    await update();
    expect(element('sync-check')).toBeNull();

    // The scramble's clip is saved a second after the scramble.
    turn(s, fake, 'R U F');
    s.timers.advance(CLIP_TAIL_MS + ENCODER_SETTLE_MS);
    await update();
    expect(text('camera-status-recording')).toBe('saving');
    starter.last.saveNext();
    await update();
    expect(text('camera-status-recording')).toBe('recording');

    s.storage.usage = 850_000_000;
    await TestBed.inject(StorageService).refresh();
    await update();
    const storage = element('camera-status-storage');
    expect(storage?.textContent.trim()).toBe('storage 85%');
    expect(storage?.getAttribute('data-level')).toBe('warn');

    starter.last.emitError({ message: 'The video encoder failed: EncodingError', fatal: true });
    await update();
    expect(text('camera-status-recording')).toBe('stopped');
  });

  it('says in red on its line a mode its camera changed by itself, as a phone’s line does (T5.2)', async () => {
    const camera = await render([FAKE_PHONE_REAR]);
    TestBed.inject(SettingsService).setKeepCameraModes(false);
    await camera.start();
    await update();
    expect(element('camera-status-drift')).toBeNull();
    const track = camera.stream()?.getVideoTracks()[0] as FakeVideoTrack | undefined;
    track?.drift({ focusMode: 'manual' });
    s.timers.advance(4000);
    await update();
    expect(text('camera-status-drift')).toBe('focus went manual');
    expect(text('camera-status')).toMatch(/ · focus went manual$/);
  });

  it("says in amber the capture latency drifting from the camera's check, and the last solve's motion lag far from the check's (T5.3)", async () => {
    const camera = await render();
    // The last attempt's record, as the session will give it.
    const last = signal<AttemptRecord | null>(null);
    Object.defineProperty(s.service, 'lastResult', { value: last });
    await camera.start();
    await ready(s);
    await update();
    starter.last.emitStats(statsOf(5));
    s.service.putCameraClock('laptop', {
      offsetMs: 58.4,
      rttMs: 0,
      driftPpm: 0,
      clapperboardResidualMs: 30,
      clapperboardSamples: 8,
      motionPeakAtCheckMs: 72.3,
      captureLatencyAtCheckMs: 3.2,
    });
    await update();
    const second = (p50: number): void => {
      s.perf.advance(1000);
      starter.last.emitStats(
        statsOf(5, {
          latency: {
            capture: { p50, p95: p50 + 7, basis: 'timestamp' },
            encode: null,
            floorMs: null,
            queueMax: 0,
            pending: 0,
            waiting: 0,
            frameIntervalMs: 33.3,
          },
        }),
      );
    };
    for (let k = 0; k < 12; k++) {
      second(4.1);
    }
    await update();
    expect(element('camera-status-latency')).toBeNull();
    for (let k = 0; k < 12; k++) {
      second(79.2);
    }
    await update();
    expect(text('camera-status-latency')).toBe('latency +76 ms');
    expect(element('camera-status-latency')?.classList).toContain('warn');

    // The last solve's clip of this camera lagged 133 ms by its motion, its check 58.
    const clip = (motionLagMs: number) =>
      ({ camera: 'laptop', segment: 'solve', syncResidualMs: 58.4, motionLagMs }) as VideoClip;
    last.set({ video: [clip(133.4)] } as AttemptRecord);
    await update();
    expect(text('camera-status-motion-lag')).toBe('motion lag 133 ms (check 58)');
    expect(text('camera-status')).toMatch(/ · latency \+76 ms · motion lag 133 ms \(check 58\)$/);
    // Within 30 ms of the check: nothing said.
    last.set({ video: [clip(80)] } as AttemptRecord);
    await update();
    expect(element('camera-status-motion-lag')).toBeNull();
  });

  it("shows the phones paired over its picture once one has a camera, and a phone's picture with the camera off (T4.3)", async () => {
    const camera = await render();
    await camera.start();
    await update();
    // No phone: the tiles' code is not loaded.
    expect(host().querySelector('app-remote-previews')).toBeNull();
    const source = new FakeRemoteSource();
    TestBed.inject(RemoteCameraRegistry).provide(source);
    source.cameras.set([remotePhone('x')]);
    await update();
    await update();
    const box = element('camera-preview-box');
    expect(box?.querySelector('app-remote-previews')).not.toBeNull();
    expect(
      box?.querySelector('[data-testid="remote-preview-tile"]')?.getAttribute('data-label'),
    ).toBe('phone-rear');

    // The camera off: the phone's picture is the preview, without a word about the camera.
    camera.stop();
    await update();
    expect(host().classList.contains('shown')).toBe(true);
    expect(element('camera-preview')).toBeNull();
    expect(host().textContent).not.toContain('The camera is not working');
    expect(element('remote-preview-main')?.getAttribute('data-label')).toBe('phone-rear');
    // The phone goes: nothing is shown.
    source.cameras.set([]);
    await update();
    expect(host().classList.contains('shown')).toBe(false);
  });

  it("gives each phone a cell as large as its own with equal pictures (T5.1): its picture and its status line; two or more, the class that sets them side by side; the camera off, the phones' cells alone", async () => {
    const camera = await render();
    fixture.componentRef.setInput('pictures', 'equal');
    await camera.start();
    await update();
    expect(host().classList).toContain('equal');
    expect(host().getAttribute('data-pictures')).toBe('equal');
    // No phone: one cell, this device's, as before.
    expect(host().querySelectorAll('[data-testid="camera-cell"]')).toHaveLength(1);
    expect(host().classList).not.toContain('many');
    expect(host().querySelector('app-remote-previews')).toBeNull();

    const source = new FakeRemoteSource();
    TestBed.inject(RemoteCameraRegistry).provide(source);
    source.cameras.set([
      remotePhone('x', {
        report: {
          recording: true,
          framing: null,
          fps: 30,
          sharpness: 8,
          battery: { level: 0.5, charging: false },
          thermal: 'ok',
          batteryCelsius: null,
          pressure: 'fair',
          pressureSource: 'cpu',
          pendingClips: 0,
          latencyMs: 3.5,
        },
        reportMs: 0,
        converged: true,
      }),
    ]);
    await update();
    await update();
    // The phone's cell beside this device's in the grid, not a tile over its picture.
    const cells = host().querySelector('[data-testid="camera-cells"]');
    expect(
      [
        ...(cells?.querySelectorAll(
          '[data-testid="camera-cell"], [data-testid="remote-preview-cell"]',
        ) ?? []),
      ].map((cell) => cell.getAttribute('data-testid')),
    ).toEqual(['camera-cell', 'remote-preview-cell']);
    expect(element('camera-preview-box')?.querySelector('app-remote-previews')).toBeNull();
    expect(element('remote-preview-tile')).toBeNull();
    expect(host().classList).toContain('many');
    expect(element('remote-status-sharpness')?.getAttribute('data-tone')).toBe('warn');
    expect(element('remote-status-pressure')?.textContent.trim()).toBe('pressure fair');

    // The camera off: the phone's cell alone, one picture.
    camera.stop();
    await update();
    expect(host().classList.contains('shown')).toBe(true);
    expect(element('camera-cell')).toBeNull();
    expect(element('remote-preview-cell')?.getAttribute('data-label')).toBe('phone-rear');
    expect(host().classList).not.toContain('many');
    // Tiles chosen: the phone's picture is the main one, as T4.3 had it.
    fixture.componentRef.setInput('pictures', 'tiles');
    await update();
    await update();
    expect(element('remote-preview-cell')).toBeNull();
    expect(element('remote-preview-main')?.getAttribute('data-label')).toBe('phone-rear');
  });

  it("gives each camera of the laptop a cell of its own, named, before the phones' cells, each with its line; the load on its line (T5.5)", async () => {
    const camera = await render([FAKE_WEBCAM, FAKE_FACETIME]);
    fixture.componentRef.setInput('pictures', 'equal');
    await camera.start();
    await update();
    // One camera: its picture is not named.
    expect(element('camera-preview-name')).toBeNull();
    const hosts = TestBed.inject(HostCamerasService);
    const facetime = hosts.devices().find((device) => device.deviceId === 'facetime');
    if (facetime === undefined) {
      throw new Error('No FaceTime camera.');
    }
    await hosts.setOn(facetime, true);
    await update();
    await update();
    const cells = (): Element[] => [...host().querySelectorAll('[data-testid="camera-cell"]')];
    expect(cells().map((cell) => cell.getAttribute('data-label'))).toEqual(['laptop', 'laptop-2']);
    expect(
      cells().map((cell) =>
        cell.querySelector('[data-testid="camera-preview-name"]')?.textContent.trim(),
      ),
    ).toEqual(['laptop · fake_device_0', 'laptop-2 · FaceTime HD Camera (3A71:F4B5)']);
    // Each picture plays its own camera, and measures it.
    const videos = [...host().querySelectorAll<HTMLVideoElement>('[data-testid="camera-preview"]')];
    expect(videos.map((video) => video.srcObject)).toEqual(
      hosts.cameras().map((one) => one.stream()),
    );
    expect(frames.waiting).toBe(2);
    expect(host().querySelectorAll('[data-testid="camera-status"]')).toHaveLength(2);
    expect(host().classList).toContain('many');

    // A phone: its cell after the laptop's two.
    const source = new FakeRemoteSource();
    TestBed.inject(RemoteCameraRegistry).provide(source);
    source.cameras.set([remotePhone('x')]);
    await update();
    await update();
    expect(
      [
        ...host().querySelectorAll(
          '[data-testid="camera-cell"], [data-testid="remote-preview-cell"]',
        ),
      ].map((cell) => cell.getAttribute('data-label')),
    ).toEqual(['laptop', 'laptop-2', 'phone-rear']);

    // Recording, the FaceTime camera encoding 20 of its 30 frames a second for 10 s: said on its line.
    await ready(s);
    await update();
    const second = starter.started.find(
      (capture) => capture.video === hosts.cameras()[1].stream()?.getVideoTracks()[0],
    );
    const first = starter.started.find(
      (capture) => capture.video === hosts.cameras()[0].stream()?.getVideoTracks()[0],
    );
    for (let k = 0; k < 12; k++) {
      s.timers.advance(1000);
      first?.emitStats(statsOf(5));
      second?.emitStats(statsOf(5, { encodedFps: 20 }));
    }
    await update();
    const lines = [...host().querySelectorAll('[data-testid="camera-status"]')];
    expect(lines[0].querySelector('[data-testid="camera-status-load"]')).toBeNull();
    expect(lines[1].querySelector('[data-testid="camera-status-load"]')?.textContent.trim()).toBe(
      'encodes 20 of 30 fps',
    );
    expect(lines[1].getAttribute('data-label')).toBe('laptop-2');
  });

  it("keeps tiles over the picture in a phone's overlay, whatever the pictures asked for (T5.1)", async () => {
    const camera = await render([FAKE_PHONE_FRONT]);
    fixture.componentRef.setInput('overlay', true);
    fixture.componentRef.setInput('pictures', 'equal');
    await camera.start();
    const source = new FakeRemoteSource();
    TestBed.inject(RemoteCameraRegistry).provide(source);
    source.cameras.set([remotePhone('x')]);
    await update();
    await update();
    expect(host().classList).not.toContain('equal');
    expect(host().getAttribute('data-pictures')).toBe('tiles');
    expect(
      element('camera-preview-box')
        ?.querySelector('[data-testid="remote-preview-tile"]')
        ?.getAttribute('data-label'),
    ).toBe('phone-rear');
  });
});
