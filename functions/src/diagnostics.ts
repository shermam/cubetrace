// signDiagnosticUpload (docs/PLAN.md N2a, functions/README.md): the native camera app's small files of a
// recording (its CSV, its report, its frames files, the app's log) signed into the account's own
// diagnostics folder of the bucket, users/{uid}/diagnostics/{folder}/{name}, so that a round is read
// from the cloud and nothing is pulled off the phone by hand. Beside signUpload and as it does: a URL
// per file for 15 minutes, the bytes and the files counted in the account's day quota. No record names
// these files, so there is nothing to confirm: the bucket's listing is the truth.
import { HttpsError } from 'firebase-functions/https';

import type { SignedPut } from './object-store.js';
import { reserve } from './quota.js';
import { logged, URL_LIFETIME_MS, type Call, type UploadDeps } from './uploads.js';

/** At most this many files in one call: half an hour of recording has 30 frames files and 3 more. */
export const MAX_DIAGNOSTIC_FILES = 64;

/** The largest file, 32 MB: a log stops at 5 MB, and a video (hundreds of MB) must never fit. */
export const MAX_DIAGNOSTIC_FILE_BYTES = 32_000_000;

// The phone's folder: the first eight hex digits of its installation id, then the recording's folder as
// the phone names it (`soak-<yyyyMMdd-HHmmss>`), or `app-<start>` for a log sent without a recording.
const FOLDER = /^[0-9a-f]{8}\/(?:soak|app)-\d{8}-\d{6}$/;

// A plain file name with its extension: no path, nothing hidden.
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.([a-z]+)$/;

const CONTENT_TYPES: ReadonlyMap<string, string> = new Map([
  ['csv', 'text/csv'],
  ['txt', 'text/plain'],
  ['log', 'text/plain'],
  ['json', 'application/json'],
]);

/** A file to upload, as `signDiagnosticUpload` receives it. */
export interface DiagnosticFile {
  readonly name: string;
  /** Its size: the upload must be exactly this long. */
  readonly bytes: number;
  /** `text/csv`, `text/plain` or `application/json`, as its extension says. */
  readonly contentType: string;
}

export interface DiagnosticRequest {
  /** `<installation>/<recording>`: `0a1b2c3d/soak-20261231-101500`. */
  readonly folder: string;
  readonly files: readonly DiagnosticFile[];
}

/** One file of the answer: PUT it to `url` with `headers`, before `expiresAt`. */
export interface SignedDiagnosticFile extends SignedPut {
  readonly name: string;
  /** When the URL stops accepting the upload, in ms since 1970 on the server's clock. */
  readonly expiresAt: number;
}

/** The content type of the diagnostics file `name`, or null when it is not one the bucket takes. */
export function diagnosticContentType(name: string): string | null {
  const extension = NAME.exec(name)?.[1];
  return extension === undefined ? null : (CONTENT_TYPES.get(extension) ?? null);
}

/** Where a diagnostics file goes in the bucket, under the account's own prefix. */
export function diagnosticKey(uid: string, folder: string, name: string): string {
  return `users/${uid}/diagnostics/${folder}/${name}`;
}

/** Reads the function's argument, or throws `invalid-argument` saying what is wrong with it. */
export function parseDiagnosticRequest(data: unknown): DiagnosticRequest {
  if (!isRecord(data)) {
    refuse('The argument is not an object.');
  }
  const { folder, files: list } = data;
  if (typeof folder !== 'string' || !FOLDER.test(folder)) {
    refuse(
      'folder is not <installation>/<recording> (8 lowercase hex digits, then ' +
        'soak-<yyyyMMdd-HHmmss> or app-<yyyyMMdd-HHmmss>).',
    );
  }
  if (!Array.isArray(list) || list.length === 0) {
    refuse('files is not a list of files.');
  }
  if (list.length > MAX_DIAGNOSTIC_FILES) {
    refuse(`files has ${String(list.length)} files, more than ${String(MAX_DIAGNOSTIC_FILES)}.`);
  }
  const files = (list as unknown[]).map(parseFile);
  const names = files.map((file) => file.name);
  const twice = names.find((name, i) => names.indexOf(name) !== i);
  if (twice !== undefined) {
    refuse(`files names ${twice} twice.`);
  }
  return { folder, files };
}

function parseFile(value: unknown, i: number): DiagnosticFile {
  const at = `files[${String(i)}]`;
  if (!isRecord(value)) {
    refuse(`${at} is not an object.`);
  }
  const { name, bytes, contentType } = value;
  const type = typeof name === 'string' ? diagnosticContentType(name) : null;
  if (typeof name !== 'string' || type === null) {
    refuse(
      `${at}.name is not a file of the diagnostics (a plain name in .csv, .txt, .json or .log).`,
    );
  }
  if (typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes < 1) {
    refuse(`${at}.bytes is not a whole number of bytes above zero.`);
  }
  if (bytes > MAX_DIAGNOSTIC_FILE_BYTES) {
    refuse(
      `${at} (${name}) has ${String(bytes)} bytes, more than the ` +
        `${String(MAX_DIAGNOSTIC_FILE_BYTES)} a diagnostics file may have.`,
    );
  }
  if (contentType !== type) {
    refuse(`${at}.contentType is not ${type}, the type of ${name}.`);
  }
  return { name, bytes, contentType: type };
}

/**
 * Signs the upload of a recording's small files: `{folder, files: [{name, bytes, contentType}]}` →
 * `[{name, url, headers, expiresAt}]`, in the order of `files`.
 */
export function signDiagnosticUpload(
  deps: UploadDeps,
  call: Call,
): Promise<SignedDiagnosticFile[]> {
  const run = async (uid: string): Promise<SignedDiagnosticFile[]> => {
    const { folder, files } = parseDiagnosticRequest(call.data);
    const nowMs = deps.now();
    // Whole seconds, as the signatures count them, so that `expiresAt` is exactly the URLs' end.
    const signedAtMs = Math.floor(nowMs / 1000) * 1000;
    const expiresAt = signedAtMs + URL_LIFETIME_MS;
    // Signed before the quota is counted: when the bucket cannot sign, nothing is counted.
    const signed = await Promise.all(
      files.map(async ({ name, bytes, contentType }): Promise<SignedDiagnosticFile> => {
        const object = { key: diagnosticKey(uid, folder, name), contentType, bytes };
        const { url, headers } = await deps.store.signPut(object, signedAtMs, expiresAt);
        return { name, url, headers, expiresAt };
      }),
    );
    const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
    const user = deps.db.collection('users').doc(uid);
    const quota = await deps.db.runTransaction(async (transaction) => {
      const stored: unknown = (await transaction.get(user)).get('quota');
      const { bytesPerDay, filesPerDay } = deps.limits;
      const after = reserve(
        stored,
        nowMs,
        { bytes, files: files.length },
        { bytesPerDay, filesPerDay },
      );
      transaction.set(user, { quota: after }, { merge: true });
      return after;
    });
    deps.log.info('signDiagnosticUpload: signed', {
      uid,
      folder,
      provider: deps.store.provider,
      bucket: deps.store.bucket,
      files: files.map((file) => file.name),
      bytes,
      expiresAt,
      quota,
    });
    return signed;
  };
  return logged(deps.log, 'signDiagnosticUpload', call, run, describeFolder);
}

/** The folder a call names, as far as it can be read, for the logs. */
function describeFolder(data: unknown): Record<string, unknown> {
  const folder = isRecord(data) ? data['folder'] : undefined;
  return { folder: typeof folder === 'string' ? folder.slice(0, 64) : undefined };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function refuse(message: string): never {
  throw new HttpsError('invalid-argument', message);
}
