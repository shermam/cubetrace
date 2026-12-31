import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/https';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  diagnosticContentType,
  MAX_DIAGNOSTIC_FILE_BYTES,
  MAX_DIAGNOSTIC_FILES,
  parseDiagnosticRequest,
  signDiagnosticUpload,
} from './diagnostics.js';
import type { ObjectToPut } from './object-store.js';
import type { Call, UploadDeps } from './uploads.js';

// signDiagnosticUpload with the Admin SDK against the Firestore emulator (`npm run test:functions`) and
// a fake bucket, as uploads.test.ts tests signUpload.

const projectId = 'demo-cubetrace';
const folder = '0a1b2c3d/soak-20261231-101500';
/** 2026-12-31 13:20:05.250 UTC. */
const noon = Date.UTC(2026, 11, 31, 13, 20, 5, 250);
const signedAtMs = Date.UTC(2026, 11, 31, 13, 20, 5);

const files = [
  { name: 'soak-20261231-101500.csv', bytes: 12_000, contentType: 'text/csv' },
  { name: 'soak-20261231-101500.log', bytes: 3_000, contentType: 'text/plain' },
  { name: 'phone-rear.soak.000.frames.json', bytes: 36_000, contentType: 'application/json' },
  { name: 'log-20261231-100000.txt', bytes: 9_000, contentType: 'text/plain' },
];

let app: App;
let db: Firestore;
let signed: ObjectToPut[];
let failing: boolean;
let entries: { level: string; message: string; fields: Record<string, unknown> }[];
let deps: UploadDeps;

beforeAll(() => {
  app = initializeApp({ projectId }, 'diagnostics-test');
  db = getFirestore(app);
});

afterAll(async () => {
  await deleteApp(app);
});

beforeEach(async () => {
  await db.recursiveDelete(db.collection('users'));
  signed = [];
  failing = false;
  entries = [];
  const log =
    (level: string) =>
    (message: string, fields: Record<string, unknown>): void => {
      entries.push({ level, message, fields });
    };
  deps = {
    db,
    store: {
      provider: 'fake',
      bucket: 'cubetrace-test',
      signPut: (object) => {
        if (failing) {
          return Promise.reject(new Error('Permission iam.serviceAccounts.signBlob denied.'));
        }
        signed.push(object);
        return Promise.resolve({
          url: `https://bucket.test/${object.key}`,
          headers: { 'Content-Type': object.contentType },
        });
      },
      sizeOf: () => Promise.resolve(null),
    },
    limits: { bytesPerDay: 100_000, filesPerDay: 6, maxFileBytes: 60_000 },
    now: () => noon,
    log: { info: log('info'), warn: log('warn'), error: log('error') },
  };
});

function call(data: unknown, uid: string | null = 'alice'): Call {
  return { auth: uid === null ? null : { uid }, data };
}

async function quota(): Promise<unknown> {
  return (await db.doc('users/alice').get()).get('quota');
}

async function refusal(promise: Promise<unknown>): Promise<HttpsError> {
  const error: unknown = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  if (error instanceof HttpsError) {
    return error;
  }
  throw new Error(`Not refused with an HttpsError: ${String(error)}`);
}

describe('the request', () => {
  const file = files[0];

  it('takes a recording’s folder and a log’s, and the four kinds of files', () => {
    expect(parseDiagnosticRequest({ folder, files })).toEqual({ folder, files });
    expect(parseDiagnosticRequest({ folder: '0a1b2c3d/app-20261231-100000', files })).toEqual({
      folder: '0a1b2c3d/app-20261231-100000',
      files,
    });
    expect(diagnosticContentType('a.txt')).toBe('text/plain');
  });

  it.each([
    ['nothing', null, /not an object/],
    ['no installation', { folder: 'soak-20261231-101500', files }, /folder/],
    ['an installation in capitals', { folder: '0A1B2C3D/soak-20261231-101500', files }, /folder/],
    ['another folder', { folder: '0a1b2c3d/clips-20261231-101500', files }, /folder/],
    ['a path out of it', { folder: '0a1b2c3d/soak-20261231-101500/..', files }, /folder/],
    ['no files', { folder, files: [] }, /list of files/],
    [
      'too many files',
      {
        folder,
        files: Array.from({ length: MAX_DIAGNOSTIC_FILES + 1 }, (_, i) => ({
          ...file,
          name: `${String(i)}.csv`,
        })),
      },
      /65 files, more than 64/,
    ],
    ['a file that is not one', { folder, files: [7] }, /files\[0\] is not an object/],
    ['a name with a path', { folder, files: [{ ...file, name: '../a.csv' }] }, /files\[0\]\.name/],
    ['a hidden file', { folder, files: [{ ...file, name: '.csv' }] }, /files\[0\]\.name/],
    ['a name without a kind', { folder, files: [{ ...file, name: 'csv' }] }, /files\[0\]\.name/],
    [
      'a video',
      { folder, files: [{ name: 'phone-rear.soak.000.mp4', bytes: 9, contentType: 'video/mp4' }] },
      /files\[0\]\.name/,
    ],
    ['an empty file', { folder, files: [{ ...file, bytes: 0 }] }, /files\[0\]\.bytes/],
    ['half a byte', { folder, files: [{ ...file, bytes: 1.5 }] }, /files\[0\]\.bytes/],
    [
      'a file too large',
      { folder, files: [{ ...file, bytes: MAX_DIAGNOSTIC_FILE_BYTES + 1 }] },
      /more than the 32000000/,
    ],
    [
      'another content type',
      { folder, files: [{ ...file, contentType: 'text/html' }] },
      /contentType is not text\/csv/,
    ],
    ['a file twice', { folder, files: [file, file] }, /twice/],
  ])('refuses %s', async (_, data, message) => {
    const error = await refusal(signDiagnosticUpload(deps, call(data)));
    expect(error.code).toBe('invalid-argument');
    expect(error.message).toMatch(message);
    expect(signed).toEqual([]);
    expect(await quota()).toBeUndefined();
  });
});

describe('signDiagnosticUpload', () => {
  it('signs each file into the account’s diagnostics folder, for 15 minutes, in order', async () => {
    const answer = await signDiagnosticUpload(deps, call({ folder, files }));
    expect(answer).toEqual(
      files.map(({ name, contentType }) => ({
        name,
        url: `https://bucket.test/users/alice/diagnostics/${folder}/${name}`,
        headers: { 'Content-Type': contentType },
        expiresAt: signedAtMs + 15 * 60 * 1000,
      })),
    );
    expect(signed.map(({ bytes }) => bytes)).toEqual([12_000, 3_000, 36_000, 9_000]);
    expect(entries).toEqual([
      {
        level: 'info',
        message: 'signDiagnosticUpload: signed',
        fields: expect.objectContaining({ uid: 'alice', folder, bytes: 60_000 }) as unknown,
      },
    ]);
  });

  it('counts in the account’s one quota, and refuses past it, counting nothing', async () => {
    const before = { day: '2026-12-31', bytes: 30_000, files: 1 };
    await db.doc('users/alice').set({ schema: 1, quota: before });
    await signDiagnosticUpload(deps, call({ folder, files }));
    const after = { day: '2026-12-31', bytes: 90_000, files: 5 };
    expect((await db.doc('users/alice').get()).data()).toEqual({ schema: 1, quota: after });

    const error = await refusal(signDiagnosticUpload(deps, call({ folder, files: [files[0]] })));
    expect(error.code).toBe('resource-exhausted');
    expect(await quota()).toEqual(after);
    expect(entries.at(-1)).toEqual({
      level: 'warn',
      message: 'signDiagnosticUpload: refused',
      fields: expect.objectContaining({ folder, code: 'resource-exhausted' }) as unknown,
    });
  });

  it('refuses anyone signed out, and an account whose id cannot name a folder', async () => {
    const data = { folder, files };
    expect((await refusal(signDiagnosticUpload(deps, call(data, null)))).code).toBe(
      'unauthenticated',
    );
    expect((await refusal(signDiagnosticUpload(deps, call(data, 'a/b')))).code).toBe(
      'permission-denied',
    );
  });

  it('counts nothing when the bucket cannot sign', async () => {
    failing = true;
    expect((await refusal(signDiagnosticUpload(deps, call({ folder, files })))).code).toBe(
      'internal',
    );
    expect(await quota()).toBeUndefined();
    expect(entries.at(-1)?.level).toBe('error');
  });
});
