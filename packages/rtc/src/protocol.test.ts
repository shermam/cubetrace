import { describe, expect, it } from 'vitest';

import fixtures from '../fixtures/messages.json';

import {
  CHUNK_HEADER_BYTES,
  PROTOCOL_VERSION,
  ProtocolError,
  THUMBNAIL_HEADER_BYTES,
  decode,
  encode,
  type Message,
  type WireFrame,
} from './index';
import {
  MESSAGES,
  REAR_CONTROLS,
  REFUSED,
  controlsWith,
  messageJson,
  unhex,
} from './protocol-examples';

describe('the protocol', () => {
  it.each(MESSAGES.map((message): [string, Message] => [message.type, message]))(
    'encodes and decodes a %s message both ways',
    (_, message) => {
      const frame = encode(message);
      const decoded = decode(frame);
      expect(decoded).toEqual(message);
      // Once more, from the decoded message: the same frame.
      expect(encode(decoded)).toEqual(frame);
    },
  );

  it('sends control messages as JSON text and chunks and thumbnails as binary frames with a 13-byte header', () => {
    const control = MESSAGES.filter((m) => m.type !== 'file-chunk' && m.type !== 'thumbnail');
    for (const message of control) {
      const frame = encode(message);
      expect(typeof frame).toBe('string');
      expect(JSON.parse(frame as string)).toEqual(message);
    }
    const chunk = encode({
      type: 'file-chunk',
      id: 7,
      offset: 2 ** 40 + 3,
      bytes: new Uint8Array([1, 2]),
    });
    expect(chunk).toBeInstanceOf(Uint8Array);
    expect((chunk as Uint8Array).length).toBe(CHUNK_HEADER_BYTES + 2);
    expect([...(chunk as Uint8Array)]).toEqual([1, 0, 0, 0, 7, 0, 0, 1, 0, 0, 0, 0, 3, 1, 2]);
    const thumbnail = encode({
      type: 'thumbnail',
      remoteMs: 1,
      width: 320,
      height: 180,
      jpeg: new Uint8Array([5]),
    });
    expect((thumbnail as Uint8Array).length).toBe(THUMBNAIL_HEADER_BYTES + 1);
    expect((thumbnail as Uint8Array)[0]).toBe(2);
    expect([...(thumbnail as Uint8Array).subarray(9, 13)]).toEqual([1, 64, 0, 180]);
    expect(CHUNK_HEADER_BYTES).toBe(13);
    expect(THUMBNAIL_HEADER_BYTES).toBe(13);
  });

  it('decodes an ArrayBuffer, a view into a larger buffer, and gives the bytes as a view, not a copy', () => {
    const frame = encode({
      type: 'file-chunk',
      id: 1,
      offset: 10,
      bytes: new Uint8Array([4, 5, 6]),
    }) as Uint8Array;
    const larger = new Uint8Array(frame.length + 8);
    larger.set(frame, 4);
    const view = larger.subarray(4, 4 + frame.length);
    for (const input of [
      frame.slice().buffer,
      view,
      new DataView(view.buffer, view.byteOffset, view.byteLength),
    ]) {
      const decoded = decode(input);
      expect(decoded.type).toBe('file-chunk');
      expect([...(decoded as { bytes: Uint8Array }).bytes]).toEqual([4, 5, 6]);
    }
    const decoded = decode(frame);
    expect((decoded as { bytes: Uint8Array }).bytes.buffer).toBe(frame.buffer);
  });

  it('ignores the fields it does not know, so that a build that adds one still talks to the one before', () => {
    const text = JSON.stringify({ type: 'ping', t1: 5, jitterMs: 2 });
    expect(decode(text)).toEqual({ type: 'ping', t1: 5 });
    const hello = JSON.stringify({
      type: 'hello',
      v: 1,
      role: 'host',
      device: { label: 'x', platform: 'y', isPhone: false },
      app: { version: '1', commit: 'c', date: '2026' },
      camera: null,
      extra: true,
    });
    expect(decode(hello)).toEqual({
      type: 'hello',
      v: 1,
      role: 'host',
      device: { label: 'x', platform: 'y', id: null, model: null },
      app: { version: '1', commit: 'c' },
      camera: null,
    });
    // A build before T5.6 names its device without an installation id or a model: both read as
    // null (the host then knows the phone by its label alone); an empty model is none.
    const named = JSON.stringify({
      type: 'hello',
      v: 1,
      role: 'camera',
      device: { label: 'Android phone', platform: 'Android', model: '' },
      app: { version: '0.4.0', commit: 'c' },
      camera: null,
    });
    expect(decode(named)).toMatchObject({
      device: { label: 'Android phone', platform: 'Android', id: null, model: null },
    });
    // A field left out that may be null reads as null.
    const state = JSON.stringify({ type: 'state', remoteMs: 1, recording: true, pendingClips: 0 });
    expect(decode(state)).toEqual({
      type: 'state',
      remoteMs: 1,
      recording: true,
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
    });
    // A build before T5.1 sends its state without the pressure: the host reads it as unknown.
    const before = JSON.stringify({
      type: 'state',
      remoteMs: 7,
      recording: true,
      framing: null,
      frame: { width: 1920, height: 1080 },
      fps: 29.9,
      sharpness: 41.2,
      battery: { level: 0.5, charging: false },
      thermal: 'ok',
      pendingClips: 1,
    });
    expect(decode(before)).toMatchObject({
      type: 'state',
      fps: 29.9,
      thermal: 'ok',
      pressure: null,
      pressureSource: null,
      pendingClips: 1,
      // Nor the capture latency, before T5.3.
      latencyMs: null,
    });
    // A clip of a build before T5.3: no latencies, no motion.
    const older = JSON.stringify({
      type: 'cut-done',
      attempt: 2,
      scrambleShown: 5,
      segment: 'solve',
      files: [],
      clip: {
        codec: 'avc1.640028',
        audio: null,
        width: 1080,
        height: 1920,
        fpsNominal: 30,
        frames: 400,
        crop: null,
        truncatedStart: false,
        lateMs: 0,
        bufferSeconds: 90,
        audioMissing: null,
      },
    });
    expect(decode(older)).toMatchObject({
      type: 'cut-done',
      clip: { frames: 400, captureLatencyMs: null, encodeLatencyMs: null, motion: null },
    });
    // T5.2's controls: a control a later build may add, and fields of a drift, are left out.
    const later = controlsWith({
      controls: { ...REAR_CONTROLS, pointsOfInterest: true },
      values: { focusMode: 'manual', exposureCompensation: 0.5 },
      drift: [{ name: 'focusMode', expected: 'continuous', actual: 'manual', seenMs: 4 }],
      sequence: 12,
    });
    expect(decode(later)).toEqual({
      type: 'controls',
      controls: REAR_CONTROLS,
      values: { focusMode: 'manual' },
      applied: {
        exposureMode: 'continuous',
        focusMode: 'continuous',
        whiteBalanceMode: 'continuous',
      },
      drift: [{ name: 'focusMode', expected: 'continuous', actual: 'manual' }],
      remoteMs: 1_790_000_003_000,
    });
    // A reset with values too is a reset; its values are not read.
    expect(
      decode(JSON.stringify({ type: 'set-controls', reset: true, values: { zoom: 'x' } })),
    ).toEqual({ type: 'set-controls', reset: true });
  });

  it.each(REFUSED)('refuses %s', (_, text, message) => {
    expect(() => decode(text)).toThrow(ProtocolError);
    expect(() => decode(text)).toThrow(message);
  });

  it('refuses binary frames that are empty, of an unknown kind or too short', () => {
    expect(() => decode(new Uint8Array(0))).toThrow(/empty binary frame/);
    expect(() => decode(new Uint8Array([9, 1, 2]))).toThrow(/unknown kind, 9/);
    expect(() => decode(new Uint8Array([1, 0, 0]))).toThrow(/chunk frame of 3 bytes: too short/);
    expect(() => decode(new Uint8Array([2, 0, 0, 0, 0]))).toThrow(
      /thumbnail frame of 5 bytes: too short/,
    );
    const nan = new Uint8Array(THUMBNAIL_HEADER_BYTES);
    nan[0] = 2;
    new DataView(nan.buffer).setFloat64(1, NaN);
    expect(() => decode(nan)).toThrow(/time is not finite/);
  });

  it('agrees with the fixtures shared with the native camera (npm run fixtures)', () => {
    const frameOf = (frame: { text?: string; hex?: string }): WireFrame =>
      frame.text ?? unhex(frame.hex ?? '');
    expect(fixtures.version).toBe(PROTOCOL_VERSION);
    for (const { message, frame } of fixtures.messages) {
      const decoded = decode(frameOf(frame));
      expect(messageJson(decoded)).toEqual(message);
      expect(encode(decoded)).toEqual(frameOf(frame));
    }
    for (const { message, frame } of fixtures.tolerated) {
      expect(messageJson(decode(frameOf(frame)))).toEqual(message);
    }
    for (const { frame, says } of fixtures.refused) {
      expect(() => decode(frameOf(frame))).toThrow(says);
    }
  });
});
