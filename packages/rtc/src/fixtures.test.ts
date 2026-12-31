// The fixtures the native camera's codec is tested against (packages/rtc/fixtures/, docs/RTC.md §12):
// `npm run fixtures` writes them from this package's own examples, and here each file must still be what
// the code would write. protocol.test.ts, crc32.test.ts and pairing.test.ts read them back, as the
// native camera's tests do: a change of the protocol fails on the side that did not follow.
import { describe, expect, it } from 'vitest';

import {
  ACK_EVERY_BYTES,
  BUFFERED_AMOUNT_LOW_THRESHOLD,
  CHUNK_BYTES,
  MAX_CHECKSUM_RETRIES,
  MAX_CLIP_MOTION_FRAMES,
  MAX_MOTION_FRAMES,
  PAIRING_TTL_MS,
  PROTOCOL_VERSION,
  SMALL_CHUNK_BYTES,
  crc32,
  decode,
  encode,
  hashToken,
  normalizeToken,
  parsePairingInput,
  type WireFrame,
} from './index';
import { MESSAGES, REFUSED, hex, messageJson, unhex } from './protocol-examples';

const FOLDER = '../fixtures';

const frameJson = (frame: WireFrame): { text: string } | { hex: string } =>
  typeof frame === 'string' ? { text: frame } : { hex: hex(frame) };

/** A file of one entry a line, so that a change shows in its diff. */
function fixture(entries: Record<string, unknown>): string {
  const parts = Object.entries(entries).map(([key, value]) =>
    Array.isArray(value)
      ? `${JSON.stringify(key)}: [\n${value.map((entry) => `  ${JSON.stringify(entry)}`).join(',\n')}\n]`
      : `${JSON.stringify(key)}: ${JSON.stringify(value)}`,
  );
  return `{\n${parts.join(',\n')}\n}\n`;
}

/** What a decoder says of a frame it refuses. */
function refusal(frame: WireFrame): string {
  try {
    decode(frame);
  } catch (error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('The frame was taken.');
}

/** Text frames a reader takes although they are not as this build writes them (docs/RTC.md §1). */
const TOLERATED: readonly (readonly [what: string, frame: unknown])[] = [
  ['a ping with a field of a later build', { type: 'ping', t1: 5, jitterMs: 2 }],
  [
    'a hello from a build before T5.6, without an id, its model empty',
    {
      type: 'hello',
      v: 1,
      role: 'host',
      device: { label: 'x', platform: 'y', model: '', isPhone: false },
      app: { version: '1', commit: 'c', date: '2026' },
      extra: true,
    },
  ],
  [
    'a state of the fields it must have alone',
    { type: 'state', remoteMs: 1, recording: true, pendingClips: 0 },
  ],
  [
    'a set-controls with a control of a later build',
    { type: 'set-controls', values: { focusMode: 'manual', exposureCompensation: 0.5 } },
  ],
  ['a reset with values', { type: 'set-controls', reset: true, values: { zoom: 'x' } }],
];

const BINARY_REFUSED: readonly (readonly [what: string, hex: string])[] = [
  ['an empty frame', ''],
  ['a frame of an unknown kind', '090102'],
  ['a chunk too short for its header', '010000'],
  ['a thumbnail too short for its header', '0200000000'],
  ['a thumbnail whose time is not finite', '027ff800000000000000000000'],
];

/** Chunk headers whose id and offset reach every byte of the header. */
const CHUNKS = [
  { id: 7, offset: 2 ** 40 + 3, bytes: '0102' },
  { id: 0xffffffff, offset: 0, bytes: '' },
  { id: 0x80000001, offset: 0x80000000, bytes: 'ff' },
  { id: 3, offset: 5 * 2 ** 32 + 65_536, bytes: '090807' },
  { id: 0x01020304, offset: 0x05060708090a, bytes: '0b' },
];

const ascii = (text: string): string => hex(new TextEncoder().encode(text));

/** CRC-32 vectors: the bytes, taken `repeat` times over where they are many. */
const CRCS: readonly { hex: string; repeat?: number }[] = [
  { hex: '' },
  { hex: ascii('123456789') },
  { hex: ascii('a') },
  { hex: ascii('The quick brown fox jumps over the lazy dog') },
  { hex: '00000000' },
  { hex: 'ff'.repeat(16) },
  // Longer than a chunk, as a clip's is.
  { hex: hex(new Uint8Array(251).map((_, k) => (k * 7919) & 0xff)), repeat: 1000 },
];

const bytesOf = (vector: { hex: string; repeat?: number }): Uint8Array =>
  unhex(vector.hex.repeat(vector.repeat ?? 1));

const SESSION = '3f1c9a2e-5b7d-4c1e-9f3a-2b8d6e4c1a7f';
const PAIRING_INPUTS = [
  '7r2k-q9wx',
  ' 7R2K Q9WX ',
  'ilo0-ILO1',
  `https://shermam.github.io/cubetrace/camera?session=${SESSION}&token=7R2KQ9WX`,
  `http://localhost:4200/camera?token=a1b2-c3d4&session=${SESSION}`,
  '',
  'hello',
  'UUUUUUUU',
  '7R2KQ9W!',
  '7R2KQ9WXA',
  `http://localhost:4200/camera?session=${SESSION}`,
  'http://localhost:4200/camera?token=7R2KQ9WX',
  `http://localhost:4200/camera?session=${SESSION}&token=bad`,
];

describe('the fixtures shared with the native camera', () => {
  it('messages.json: every message both ways, and the frames refused', async () => {
    const written = fixture({
      version: PROTOCOL_VERSION,
      messages: MESSAGES.map((message) => ({
        message: messageJson(message),
        frame: frameJson(encode(message)),
      })),
      tolerated: TOLERATED.map(([what, frame]) => {
        const text = JSON.stringify(frame);
        return { what, frame: { text }, message: messageJson(decode(text)) };
      }),
      refused: [
        ...REFUSED.map(([what, text]) => ({ what, says: refusal(text), frame: { text } })),
        ...BINARY_REFUSED.map(([what, bytes]) => ({
          what,
          says: refusal(unhex(bytes)),
          frame: { hex: bytes },
        })),
      ],
    });
    await expect(written).toMatchFileSnapshot(`${FOLDER}/messages.json`);
  });

  it('transfer.json: the transfer’s numbers, the chunk headers and the checksums', async () => {
    const written = fixture({
      chunkBytes: CHUNK_BYTES,
      smallChunkBytes: SMALL_CHUNK_BYTES,
      bufferedAmountLowThreshold: BUFFERED_AMOUNT_LOW_THRESHOLD,
      ackEveryBytes: ACK_EVERY_BYTES,
      maxChecksumRetries: MAX_CHECKSUM_RETRIES,
      maxMotionFrames: MAX_MOTION_FRAMES,
      maxClipMotionFrames: MAX_CLIP_MOTION_FRAMES,
      chunks: CHUNKS.map(({ id, offset, bytes }) => ({
        id,
        offset,
        bytes,
        frame: hex(encode({ type: 'file-chunk', id, offset, bytes: unhex(bytes) }) as Uint8Array),
      })),
      crc32: CRCS.map((vector) => ({ ...vector, crc32: crc32(bytesOf(vector)) })),
    });
    await expect(written).toMatchFileSnapshot(`${FOLDER}/transfer.json`);
  });

  it('pairing.json: what a typed or scanned code is read as, and its hash', async () => {
    const written = fixture({
      ttlMs: PAIRING_TTL_MS,
      inputs: await Promise.all(
        PAIRING_INPUTS.map(async (text) => {
          const input = parsePairingInput(text);
          return {
            text,
            token: normalizeToken(text),
            input,
            hash: input === null ? null : await hashToken(input.token),
          };
        }),
      ),
    });
    await expect(written).toMatchFileSnapshot(`${FOLDER}/pairing.json`);
  });
});
