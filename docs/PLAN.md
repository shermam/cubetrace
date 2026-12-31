# Implementation plan

How to read this: each task is one pull request by one implementer, with a goal, a scope,
the contracts it must expose, the tests it must add, and acceptance criteria that the
reviewer checks literally. Do the task as written; if something in it is wrong or
impossible, say so in the PR and stop rather than improvising around it. The coordinator
keeps the status column current.

Status legend: ⬜ not started · 🟦 in progress (branch named) · 🟨 in review (PR number) ·
✅ merged (PR number) · ⛔ blocked (reason).

## Phases

| Phase | Delivers | Status |
|---|---|---|
| **1. The timer, on any device** | cube connection, scrambles, state tracking, mis-scramble guidance, timer, colour-neutral CFOP breakdown validated against the Cubeast fixtures, session records staged in OPFS, PWA, probe page, fake cube, e2e suite, GitHub Pages deploy. Replaces Cubeast for daily practice. | ✅ v0.1.0 (2026-09-27) |
| **2. The host's own camera** | WebCodecs pipeline, ring buffer, two-segment cuts with audio, MP4 via mediabunny, `frames.json`, sharpness meter, clapperboard. Solo mode and laptop-only rigs produce paired data. | ✅ 0.2.0 (2026-10-01: the fixes from the owner's first recordings, T2.8–T2.13, merged; the full round 2 skipped by the owner's decision; the tag from the GitHub UI pending) |
| 3. Cloud | Firebase auth, session index, upload queue with signed URLs (R2 or GCS by configuration), budget alert, QA view across devices. | ✅ 0.3.0 (2026-10-02: T3.0–T3.6 merged and deployed; the tag from the GitHub UI on 2896591 or later). Follow-ups T3.6–T3.9 merged the same day (the installed app's sign-in, the cube's whole record, the 3D cube in the clip viewer, the diagnostics events), for 0.4.0 |
| 4. Remote cameras | WebRTC pairing by QR, clock sync, remote cuts, clip transfer over the data channel. | ✅ 0.4.0 (2026-10-04: T4.0–T4.4, T4.2a and T4.2b merged and deployed; the tag from the GitHub UI on 16ad587). Open: #61 closes when a pairing stays converged for 20 minutes; the measured cells of `docs/DEVICES.md` |
| 5. The rig's eyes and hands | The phone's picture at full size with its health, remote camera controls from the laptop, the host's capture latency measured per attempt, every phone's clips, the laptop's cameras more than one. | ✅ 0.5.0 (2026-10-15: T5.1–T5.3 on 10-09 and 10-15, T5.2a, T5.6 and T5.5 added from the first week's events and the owner's asks, T5.4; merged and deployed; the tag from the GitHub UI on c6e153b pending, v0.4.0's on 16ad587 too). Open: issue #67 until the "After T5" round; the cells of `docs/DEVICES.md` |
| 6. All the eyes at once | the clip viewer as a grid played as one (T6.1); a native Android camera app for the Moto g60's 120 fps: pair, clock, record, cut, send (N0 to N3). | ✅ done 2026-12-31 (T6.1 #76, N1 #77, N2a #78, N2b #79, N3 #80, N4 #81, T6.2 #82); the `v0.6.0` tag after the owner's daylight round ("After N3", "After N4", "After T6.2") |
| 7. Community | consent flow, quotas, delete-my-data, community mode. | ⬜ |

## Phase 1 task board

| Id | Task | Depends on | Status |
|---|---|---|---|
| T1.0 | Scaffold: workspaces, Angular app, packages, lint, tests, CI, Pages deploy | — | ✅ #1 |
| T1.1 | `core`: notation and the cube simulator (Kociemba facelets) | T1.0 | ✅ #2 |
| T1.2 | `core`: scramble generation (cubing.js), target state, scramble progress and undo guidance | T1.1 | ✅ #5 |
| T1.3 | `core`: colour-neutral CFOP phase detector, validated against the fixtures | T1.1 | ✅ #7 |
| T1.4 | `core`: attempt state machine, records, cube clock fit, statistics, JSON Schemas, store interface | T1.2, T1.3 | ✅ #8 |
| T1.5 | `gan`: driver wrapper (Web Bluetooth), MAC provider, support check, fake cube | T1.1 | ✅ #6 |
| T1.6a | `web`: cube connection: connect dialog, `CubeService`, status pill, live cube panel (net, move log), settings, demo mode | T1.5 | ✅ #9 |
| T1.6b | `web`: timer page, breakdown chart, solve list, sessions page, OPFS store, `SessionService` | T1.4, T1.6a | ✅ #10 |
| T1.7 | `web`: PWA (manifest, service worker), wake lock, storage persistence, responsive layouts, version display | T1.0 | ✅ #3 |
| T1.8 | `web`: device probe page (`/probe`) | T1.0 | ✅ #4 |
| T1.9 | end-to-end suite with the fake cube; JSON Schema validation of exports | T1.6 | ✅ #14 |
| T1.10 | docs, CHANGELOG, `v0.1.0`, manual test round with the owner | T1.7, T1.8, T1.9 | ✅ #11 (tag `v0.1.0` after the owner's round) |
| T1.11 | `storage`: atomic OPFS writes and tolerant reads (issue #12) | T1.6b | ✅ #15 |
| T1.13 | `core`+`web`: scramble tokens coloured as they are made (done, half made, wrong) | T1.2, T1.6b | ✅ #16 |
| T1.12 | `web`: one-click cube connection; the dialog only for the MAC prompt, details and errors | T1.6a | ✅ #17 |
| T1.14 | `gan`+`web`: Mark as solved (cube reset), idle auto-disconnect, disconnect diagnostics, driver preload | T1.12 | ✅ #18 |

Waves for parallel work: T1.0 → {T1.1, T1.7, T1.8} → {T1.2, T1.3, T1.5} → {T1.4, T1.6a} → T1.6b →
{T1.9, T1.10}. T1.6 was split into T1.6a and T1.6b on 2026-09-27 so that the owner can test the
driver on the real cubes while T1.4 is built.

**Definition of done for phase 1:** every task merged; CI green on `main`; the app deployed
on GitHub Pages; the owner's manual test round (`docs/MANUAL-TESTS.md`, T1.5–T1.7 sections)
passed on one laptop and on the ThinkPhone with both cubes, or the failures filed as issues
and fixed.

---

## T1.0 — Scaffold

**Goal.** A repository where `npm ci && npm run lint && npm test && npm run build && npm run e2e`
passes in CI, with the app deployable to GitHub Pages, so every later task only adds code.

**Scope.**

```
package.json                 npm workspaces: ["apps/*", "packages/*"]; root scripts (below)
apps/web/                    Angular application (latest stable; standalone components; SCSS; routing; no SSR)
packages/core/               plain TS library "@cubetrace/core" with src/index.ts, a trivial function, one Vitest test
packages/gan/                plain TS library "@cubetrace/gan" (placeholder index.ts)
tsconfig.base.json           strict; paths "@cubetrace/*" -> "packages/*/src/index.ts" (verify the Angular build resolves it)
vitest.config.ts             root config for packages/**/src/**/*.test.ts (environment: node)
eslint.config.js             flat config: typescript-eslint (strict), angular-eslint for apps/web; Prettier via eslint-config-prettier
.prettierrc, .editorconfig
apps/web/e2e/                Playwright config + smoke test (app loads, shows the title); uses Chromium
.github/workflows/ci.yml     on push and pull_request to main: Node 22, npm ci, lint, test, build, playwright install --with-deps chromium, e2e; upload playwright-report on failure
.github/workflows/pages.yml  on push to main: build with --base-href /cubetrace/, copy index.html to 404.html, actions/configure-pages (try enablement: true), upload-pages-artifact, deploy-pages; permissions pages: write, id-token: write
README.md                    what it is, how to run (npm start), test, build, deploy; links to docs/
LICENSE                      MIT, "Copyright (c) 2026 shermam"
docs/TOOLCHAIN.md            the exact versions installed (node, npm, angular, typescript, vitest, playwright, cubing) and the commands
docs/CHANGELOG.md            "Unreleased" section
```

Root scripts: `start` (ng serve), `build` (ng build), `lint` (eslint . and ng lint),
`test` (vitest run, then ng test in headless single-run mode), `test:watch`, `e2e`
(playwright test), `format` (prettier --write), `format:check`.

**Behaviour.** The app has four routes with placeholder pages: `/` (Timer), `/sessions`,
`/settings`, `/probe`, and a top navigation. Nothing functional yet.

**Decisions to make and record in `docs/TOOLCHAIN.md`:** the Angular version installed and
its test runner (use Angular's default; if it is Vitest, share the root config); whether
`ng build` resolves the `paths` mapping to `packages/*/src` directly (preferred) or the
packages need a build step (then add `tsc -b` to `build` and document it).

**Tests.** The core placeholder test; the e2e smoke test; CI runs both.

**Acceptance.**
- [ ] `npm ci && npm run lint && npm test && npm run build && npm run e2e` pass locally and in CI (link the green run).
- [ ] `apps/web` imports `@cubetrace/core` and the built app calls the placeholder function (visible on the Timer page as the version string).
- [ ] The Pages workflow runs on merge; if the deploy step fails only because Pages is not enabled yet (`docs/USER-ACTIONS.md`), say so in the PR; the build step must succeed.
- [ ] No `any`, lint and format clean, `docs/TOOLCHAIN.md` written.

---

## T1.1 — `core`: notation and the cube simulator

**Goal.** The pure functions everything else stands on: parse and format moves, apply moves
to a Kociemba facelet string, test solvedness, read pieces.

**Scope.** `packages/core/src/notation.ts`, `packages/core/src/cube.ts`,
`packages/core/src/pieces.ts`, tests next to them, `packages/core/src/index.ts` exports.

**Contracts.**

```ts
// notation.ts
export type Face = 'U' | 'D' | 'R' | 'L' | 'F' | 'B';
export interface Move { face: Face; turns: 1 | 2 | 3 }          // 3 = counter-clockwise (')
export class NotationError extends Error {}
export function parseMoves(text: string): Move[];               // "R U2 F'" ; tokens separated by whitespace; throws NotationError on anything else (wide moves, rotations, slices are errors in v1)
export function parseMove(token: string): Move;
export function formatMove(m: Move): string;                    // "R" | "R2" | "R'"
export function formatMoves(ms: readonly Move[]): string;
export function inverse(m: Move): Move;
export function inverseSequence(ms: readonly Move[]): Move[];   // reversed and inverted
export function quarterTurns(ms: readonly Move[]): number;      // turns === 2 counts 2

// cube.ts
export type Facelets = string;                                  // 54 chars, see docs/DATA-MODEL.md §2
export const SOLVED: Facelets;
export const FACE_ORDER: readonly Face[];                       // ['U','R','F','D','L','B']
export function faceletsOf(f: Facelets, face: Face): string;    // the 9 chars of one face
export function assertFacelets(f: string): asserts f is Facelets; // 54 chars, 9 of each colour, centres in place
export function applyMove(f: Facelets, m: Move): Facelets;
export function applyMoves(f: Facelets, ms: readonly Move[]): Facelets;
export function isSolved(f: Facelets): boolean;                 // every sticker equals its face's centre (index 4 of the face)
export function isSolvedIgnoringOrientation(f: Facelets): boolean; // same thing, documented alias (centres never move)

// pieces.ts — piece-level reads for the phase detector
export type CornerPos = 'URF' | 'UFL' | 'ULB' | 'UBR' | 'DFR' | 'DLF' | 'DBL' | 'DRB';
export type EdgePos = 'UR' | 'UF' | 'UL' | 'UB' | 'DR' | 'DF' | 'DL' | 'DB' | 'FR' | 'FL' | 'BL' | 'BR';
export const CORNER_FACELETS: Record<CornerPos, [number, number, number]>; // facelet indices, first is the U/D sticker
export const EDGE_FACELETS: Record<EdgePos, [number, number]>;             // first is the U/D sticker for U/D edges, the F/B sticker for FR FL BL BR
export function cornerAt(f: Facelets, pos: CornerPos): [string, string, string];
export function edgeAt(f: Facelets, pos: EdgePos): [string, string];
export function adjacentFaces(face: Face): Face[];              // the four faces around one, in clockwise order seen from that face
export function opposite(face: Face): Face;
```

**Implementation notes.** Represent a move as a permutation of the 54 indices and derive the
six quarter-turn permutations from the standard cubie tables (Kociemba's, 1-based within
each face, U=1–9, R=10–18, F=19–27, D=28–36, L=37–45, B=46–54):

```
corners  URF: U9 R1 F3   UFL: U7 F1 L3   ULB: U1 L1 B3   UBR: U3 B1 R3
         DFR: D3 F9 R7   DLF: D1 L9 F7   DBL: D7 B9 L7   DRB: D9 R9 B7
edges    UR: U6 R2   UF: U8 F2   UL: U4 L2   UB: U2 B2   DR: D6 R8   DF: D2 F8   DL: D4 L8   DB: D8 B8
         FR: F6 R4   FL: F4 L6   BL: B6 L4   BR: B4 R6
```

Verify these tables against the geometry in a test (each corner's three facelets are on
three mutually adjacent faces at the shared corner; each edge's two are on adjacent faces at
the shared edge) rather than trusting them, and verify every permutation against
`fixtures/identities.json` (`after_R` in particular) and against all 300 fixtures.

**Tests.**
- `applyMoves(SOLVED, parseMoves(s.scramble)) === s.scrambled_facelets` for every fixture.
- `isSolved(applyMoves(s.scrambled_facelets, moves of s.solution)) === true` for every fixture.
- identities: `return_to_solved` sequences reach `SOLVED`; `not_solved` do not; `X X X X` is identity for every face; `applyMoves(f, inverseSequence(ms))` undoes `applyMoves(f, ms)` on random sequences.
- notation: round trip parse/format; every invalid token throws.
- pieces: `cornerAt(SOLVED, 'URF')` is `['U','R','F']`; after `R`, `edgeAt(f, 'UR')` is `['F','R']`.

**Acceptance.**
- [ ] All tests above pass; the fixture loop runs in under 2 s.
- [ ] No dependency added.
- [ ] `docs/DATA-MODEL.md` §2 unchanged (the implementation follows the document, not the other way round).

---

## T1.2 — `core`: scrambles, target state, progress and undo guidance

**Goal.** Generate WCA random-state scrambles in the browser, know the target state, and
follow the cube through the scramble with exact "you are here" and "undo this" guidance.

**Scope.** `packages/core/src/scramble.ts` + tests; the dependency `cubing`.

**Contracts.**

```ts
export function generateScramble(): Promise<string>;            // cubing/scramble randomScrambleForEvent("333").toString(), normalized to our notation (no trailing spaces; "U2'" never appears; if cubing.js ever emits a token we do not accept, throw)
export function scrambleTarget(scramble: string): Facelets;     // applyMoves(SOLVED, parseMoves(scramble))
export interface ScrambleProgress {
  matched: number;            // scramble moves reached so far (0..n)
  total: number;
  done: boolean;              // current state equals the target
  diverged: boolean;          // the cube is off the scramble path
  undo: Move[];               // moves to make, in order, to get back to the last matched state (empty when not diverged)
  extraMoves: number;         // moves made that were not part of the scramble path (grows with mistakes and their corrections)
}
export class ScrambleTracker {
  constructor(scramble: string, start: Facelets = SOLVED);
  onMove(m: Move): ScrambleProgress;
  readonly progress: ScrambleProgress;
  readonly state: Facelets;
}
```

**Algorithm for the tracker.** Precompute `expected[k]` = state after the first `k` scramble
moves. Keep `current` and `matched`. On each move: update `current`; look for the largest
`k` in `[matched, min(n, matched + 2)]` with `expected[k] === current` (a `U2` may arrive as
two `U`s; a wrong then corrected move returns to `expected[matched]`). If found: `matched = k`,
`diverged = false`, `undo = []`, and the moves since the last match are discarded. If not:
`diverged = true`, append the move to a `sinceMatch` list, `undo = inverseSequence(sinceMatch)`,
`extraMoves += 1`. `done = current === target`. Note that a solver may also "fix" a
mis-scramble by a different path; the state check catches that (some later move will match
an `expected[k]`).

**Tests.**
- Executing each fixture's scramble exactly gives `matched === total`, `done`, no divergence.
- A scramble with `U2` executed as `U U` is tracked to done.
- Wrong move then its inverse: diverged after the first, `undo` equals `[inverse]`, matched again after the second, `extraMoves === 2`.
- Two wrong moves: `undo` has two entries in the right order.
- `generateScramble()` (Vitest, Node): returns 15–30 tokens that `parseMoves` accepts and whose target is not solved; run 20 times.

**Acceptance.**
- [ ] Tests pass in Node (cubing.js's scramble worker works under Vitest; if it needs a flag or a polyfill, document it in `docs/TOOLCHAIN.md`).
- [ ] The Timer page shows a real generated scramble as text (the picture is T1.6) and the browser build works with cubing.js's worker (a Playwright check that the scramble text matches `/^([UDRLFB][2']? ?){15,30}$/`).
- [ ] `cubing` is the only dependency added.

---

## T1.3 — `core`: colour-neutral CFOP phase detector

**Goal.** Given the scrambled state and the timed solve moves, produce the eight phase
boundaries with recognition and execution times, matching Cubeast on the fixtures.

**Scope.** `packages/core/src/phases.ts` + tests; a report of agreement with the fixtures in
the PR.

**Contracts.**

```ts
export interface TimedMove { m: Move; ms: number }               // ms in any single clock (cube ms in tests, host ms in the app)
export type PhaseName = 'cross' | 'f2l1' | 'f2l2' | 'f2l3' | 'f2l4' | 'eoll' | 'ocll' | 'pll';
export interface PhaseRecord {
  name: PhaseName; slot?: EdgePos;                                 // slot: the F/B–R/L edge position of the pair (e.g. 'FR'), for f2l phases
  startMs: number; endMs: number; moves: number;                   // moves: face turns in the phase
  recognitionMs: number; executionMs: number;
  endMoveIndex: number;                                            // index into the input array of the move that completed the phase
}
export interface PhaseReport { crossFace: Face | null; phases: PhaseRecord[]; solvedAtMove: number | null; complete: boolean }
export function detectPhases(scrambled: Facelets, moves: readonly TimedMove[], opts?: { crossFace?: Face }): PhaseReport;
export function crossComplete(f: Facelets, face: Face): boolean;
export function f2lSlotsComplete(f: Facelets, crossFace: Face): EdgePos[];   // which of the four slots are done
export function eollComplete(f: Facelets, crossFace: Face): boolean;
export function ocllComplete(f: Facelets, crossFace: Face): boolean;
```

**Definitions** are in `docs/DATA-MODEL.md` §4; implement them literally with `pieces.ts`.
The cross face is the first face whose cross completes after the first move (faces whose
cross is complete in `scrambled` are excluded); `opts.crossFace` forces it. If a pair
completes on a different face that also has a complete cross before any pair completes on
the current cross face, switch `crossFace` and recompute from the start with the forced
face (record `crossFaceSwitched: true` in the report if this happens; add the field).

Timing: `startMs` of the cross is the first move's `ms`; each later phase starts at the
previous `endMs`. `recognitionMs = ms(first move of the phase) − startMs`, `executionMs =
endMs − ms(first move of the phase)`; for the cross, recognition is 0 by construction unless
`opts.solveStartMs` is given (then recognition = first move − solveStartMs; add the option).
A phase that is already satisfied when the previous ends (skip, e.g. OCLL solved by the EOLL
alg) gets `moves: 0`, zero durations, the same `endMoveIndex` as the previous phase.

**Validation against Cubeast** (the acceptance test): for every fixture, run `detectPhases`
with `ms` = the cube ms of `moves`, and compare each phase's `endMs − firstMoveMs` with
Cubeast's `cubeast_steps[i].cumulative_time`. Cubeast's step names map 1:1 (`Cross`, `F2L
Slot 1..4`, `EOLL`, `OCLL`, `PLL`). Report a table: per phase, the share of fixtures within
±1 ms, and list every mismatch with both values. Investigate the largest classes of
mismatch (candidates: Cubeast's `time` may be measured from a timer start slightly before
the first move; F2L pairs completing simultaneously; the last-layer AUF conventions) and
either match Cubeast or document why ours is right. Target: **≥ 95% of (fixture, phase)
pairs within ±1 ms**; below that, the PR explains what differs and the reviewer decides.

**Tests.** The validation above as a Vitest test with the threshold; unit tests of each
predicate on hand-built states (e.g. `crossComplete(applyMoves(SOLVED, ["U"]), 'D')` is true
and `crossComplete(applyMoves(SOLVED, ["D"]), 'D')` is false — the D cross's edges moved
relative to their side centres? Check: a `D` turn moves the D-edges' side stickers away from
their centres, so the cross is *not* complete; write the test accordingly).

**Acceptance.**
- [ ] Validation table in the PR; threshold met or the shortfall explained.
- [ ] Runs over all 300 fixtures in under 2 s.
- [ ] `docs/DATA-MODEL.md` §4 updated only if a definition had to change, with the reason.

**Outcome (2026-09-27, PR #7).** Merged with `docs/DATA-MODEL.md` §4 as the source of truth
where it differs from the contract above: there is no cross-face switch and no
`crossFaceSwitched` field (the first cross completed is kept, as Cubeast keeps it; the rule
above fired on one fixture and disagreed with the reference there); F2L pairs count only while
the cross is complete; `recognitionMs`/`executionMs` are split as Cubeast splits them (leading
last-layer turns are recognition); slots are named by their middle-layer edge (`FR`). Result on
the 300 fixtures: 2400/2400 boundaries and 2306/2400 recognition times within ±1 ms. Extra
exports: `PHASE_NAMES`, `DetectPhasesOptions` (`crossFace`, `solveStartMs`).

---

## T1.4 — `core`: attempt state machine, records, clock fit, statistics, schemas, store interface

**Goal.** Turn cube events into the events and records of `docs/DATA-MODEL.md`, deterministically
and testably, with no UI involved.

**Scope.** `packages/core/src/attempt.ts`, `session.ts`, `clock.ts`, `stats.ts`, `store.ts`,
`packages/core/schema/{session,attempt}.schema.json`, tests.

**Contracts.**

```ts
// attempt.ts
export type AttemptState = 'scrambling' | 'armed' | 'solving' | 'solved' | 'dnf';
export interface CubeMoveInput { m: Move; cubeMs: number; hostMs: number }
export interface AttemptOptions { session: string; index: number; scramble: string; scrambleShownMs: number; crossFace?: Face }
export class AttemptMachine {
  constructor(opts: AttemptOptions);
  readonly state: AttemptState;
  readonly scrambleProgress: ScrambleProgress;
  readonly facelets: Facelets;
  onMove(input: CubeMoveInput): AttemptState;      // drives scrambling → armed → solving → solved
  onPickup(hostMs: number): void;                   // optional gyro-derived pickup, only meaningful while armed
  onFacelets(reported: Facelets): { consistent: boolean };   // desync check; on mismatch the caller decides (resync = adopt reported)
  resync(reported: Facelets): void;
  markDnf(hostMs: number): void;
  toRecord(): AttemptRecord;                        // docs/DATA-MODEL.md §7, video: []
}
export interface AttemptRecord { /* exactly §7 */ }

// session.ts
export interface SessionRecord { /* exactly §6 */ }
export function createSession(input: { host: HostInfo; cube: CubeInfo; settings: SessionSettings; appVersion: string; commit: string; nowMs: number }): SessionRecord;
export function summarize(session: SessionRecord, attempts: readonly AttemptRecord[]): SessionRecord['summary'];

// clock.ts — host ≈ a·cube + b, updated online, robust to BLE packet bunching
export class CubeClockFit {
  addSample(cubeMs: number, hostMs: number, packetLast: boolean): void;   // only packetLast samples enter the regression
  toHost(cubeMs: number): number;
  readonly params: { a: number; b: number; residualP95Ms: number; samples: number };
}

// stats.ts
export function mean(ms: readonly number[]): number; export function best(ms: readonly number[]): number;
export function aoN(ms: readonly number[], n: 5 | 12 | 100): number | null;   // WCA trimmed average of the last n; null if fewer than n
export function phaseAverages(attempts: readonly AttemptRecord[]): Record<PhaseName, { meanMs: number; meanMoves: number }>;

// store.ts
export interface SessionStore {
  createSession(s: SessionRecord): Promise<void>;
  saveSession(s: SessionRecord): Promise<void>;
  saveAttempt(a: AttemptRecord): Promise<void>;
  listSessions(): Promise<SessionRecord[]>;
  loadAttempts(sessionId: string): Promise<AttemptRecord[]>;
  deleteSession(sessionId: string): Promise<void>;
  exportSession(sessionId: string): Promise<{ session: SessionRecord; attempts: AttemptRecord[] }>;
}
export class MemorySessionStore implements SessionStore {}
```

Schemas: JSON Schema (draft 2020-12) for `session.json` and `attempt.json` matching the
document; a test validates records produced by the machine with `ajv` (dev dependency).

**Behaviour.** `onMove` while `scrambling` feeds the `ScrambleTracker`; when `done`, state
becomes `armed` and `events.scrambleDone` is set; the next move is `solveStart` and state
`solving`; every move updates facelets; when solved, `solveEnd`, phases via `detectPhases`
(host ms), `result` computed (`timeMs`, `inspectionMs` from `pickup ?? scrambleDone`,
`movesQtm`, `tps`, `replayOk` by re-simulating from `scrambledFacelets` with the solve moves,
`scrambleCorrected`, `scrambleExtraMoves` from the tracker). Moves are recorded with `phase`.

**Tests.** Replay every fixture: scramble moves with synthetic timings (100 ms apart), then
the solution moves with their cube ms as both `cubeMs` and `hostMs`; expect `solved`,
`replayOk`, eight phases, `movesQtm === s.quarter_turns` (check Cubeast's definition of
`quarter_turns` on the fixtures; adjust if it counts differently and document), and
`timeMs === last move ms − first move ms`. Plus: U2-as-two-U scramble; mis-scramble with
undo; DNF; `onFacelets` mismatch detection; clock fit with bunched packets (synthetic:
`hostMs = 1.0001·cubeMs + 5000 + noise`, packets of up to 7 moves sharing `hostMs`) recovers
`a` within 1e-4 and `b` within 5 ms; `aoN` matches WCA examples; schemas validate every
record from the fixture replay.

**Acceptance.**
- [ ] All tests pass; the fixture replay finishes in under 3 s.
- [ ] Records validate against the schemas; the schemas match `docs/DATA-MODEL.md` (any deviation is a documented fix to the document).
- [ ] `ajv` is the only dependency added (dev).

---

## T1.5 — `gan`: driver wrapper, support check, fake cube

**Goal.** One typed event stream for the app, whether the source is a real GAN cube over
Web Bluetooth or the fake cube replaying a fixture.

**Scope.** `packages/gan/src/{types,connection,support,fake}.ts`, tests; the driver
dependency decision (see notes); `docs/MANUAL-TESTS.md` T1.5 section already lists the
hardware checks.

**Contracts.**

```ts
export type CubeEvent =
  | { type: 'move'; m: Move; cubeMs: number; hostMs: number; serial?: number }
  | { type: 'facelets'; facelets: Facelets; hostMs: number }
  | { type: 'gyro'; q: [number, number, number, number]; hostMs: number }
  | { type: 'battery'; level: number }
  | { type: 'hardware'; model: string; hardware: string; firmware: string; gyro: boolean }
  | { type: 'disconnected'; reason?: string };
export interface CubeConnection {
  readonly events$: Observable<CubeEvent>;         // rxjs
  requestFacelets(): Promise<void>;
  requestBattery(): Promise<void>;
  disconnect(): Promise<void>;
  readonly kind: 'gan' | 'fake';
}
export type MacProvider = (device: { name?: string; id: string }, isFallback: boolean) => Promise<string | null>;
export function connectGanCube(opts: { macProvider: MacProvider }): Promise<CubeConnection>;
export interface BluetoothSupport { available: boolean; canReadMacAutomatically: boolean; hint: string; flagUrl?: string }
export function checkBluetoothSupport(nav: Navigator | undefined): BluetoothSupport;
export class FakeCube implements CubeConnection {
  constructor(opts: { start?: Facelets; speed?: number; now?: () => number });
  play(moves: readonly { m: Move; ms: number }[]): Promise<void>;   // emits move events on the fixture's schedule divided by speed; cubeMs continues across plays
  turn(m: Move): void;                                                 // one immediate move (manual driving in tests)
  readonly facelets: Facelets;                                         // simulated with @cubetrace/core
}
```

**Notes.**
- The driver: try `npm install github:shermam/gan-web-bluetooth` first; if the package
  needs a build the install does not run, vendor its `src/` under
  `packages/gan/vendor/gan-web-bluetooth/` with its MIT license file and a note of the
  commit hash. Record the choice in `docs/TOOLCHAIN.md`.
- Map the driver's `MOVE` (`move`, `cubeTimestamp`, `localTimestamp`), `FACELETS`
  (`facelets`, Kociemba string; assert it with `assertFacelets` and drop it with a console
  warning if it fails), `GYRO`, `BATTERY`, `HARDWARE`, `DISCONNECT` events. `hostMs` =
  `performance.timeOrigin + localTimestamp` (the driver's `localTimestamp` is
  `performance.now()`-based; verify in the source and note if not). Mark `packetLast` where
  the driver exposes packet boundaries; if it does not, treat a move whose `hostMs` differs
  from the next move's as `packetLast` (the caller can do this; document).
- Request `FACELETS` immediately after connecting (the Gen2 driver ignores moves until
  the first facelets event) and expose the first facelets as part of the connect promise.
- `checkBluetoothSupport`: `navigator.bluetooth` present; `getDevices`/`watchAdvertisements`
  present ⇒ `canReadMacAutomatically`; the hint names the Chrome flag the driver's README
  names (read it from the fork) with a `chrome://flags/#…` URL, and the manual-MAC path.
- The fake cube is the development and CI cube; it must be good: a `play()` that honours
  the fixture's inter-move gaps (with `speed` to accelerate), `turn()` for scripted
  scenarios, facelets that track the moves, and a deterministic `now`.

**Tests.** FakeCube replays a fixture with fake timers, events in order, `cubeMs` monotonic,
facelets end solved for a full scramble + solution; `checkBluetoothSupport(undefined)` gives
`available: false` with a hint; mapping of driver events to `CubeEvent` on hand-built
samples (no Bluetooth in tests).

**Acceptance.**
- [ ] Tests pass; the driver builds in the app bundle (a Playwright check that the connect dialog renders the support hint is enough; connecting needs hardware and is in `docs/MANUAL-TESTS.md`).
- [ ] The vendor or dependency choice is documented with the commit hash.

---

## T1.6a — `web`: cube connection, live cube panel, settings, demo mode

**Goal.** The app talks to a cube, real or fake, before the timer exists: connect, see the
cube's state and moves live, and store the settings the timer will need. Split from T1.6 on
2026-09-27 so that the owner can run the T1.5 manual tests on the real cubes while T1.4 is built.

**Scope.** `apps/web/src/app/cube/{cube-service,demo,…}.ts`, `apps/web/src/app/connect/…`,
`apps/web/src/app/settings/…` (extended), a live cube panel on the timer page, the status pill
in the header, `apps/web/e2e/cube.spec.ts`, the wording of `docs/MANUAL-TESTS.md` T1.5, a
CHANGELOG line.

**Behaviour.**
- **`CubeService`** (Angular, signals, `providedIn: 'root'`): owns at most one `CubeConnection`
  from `@cubetrace/gan`. `connect()` calls `connectGanCube` with a `MacProvider` that answers
  from the stored MACs (by device name) first and, on the fallback call, asks the user through
  the dialog; `connectDemo(solve, speed)` uses a `FakeCube`; `disconnect()`. Signals: `status`
  (`'disconnected' | 'connecting' | 'connected'`), `kind`, `hardware`, `battery`, `facelets`
  (updated on every move and facelets event), `solved` (computed with `isSolved`), `moves` (the
  last 200 `CubeMoveEvent`s), `lastError`. It exposes the current connection's `events$` (an
  Observable that follows the connection) for T1.6b's `SessionService`. On a `disconnected`
  event the status goes back to `'disconnected'` with the reason; no automatic reconnection (Web
  Bluetooth needs a user gesture): a "Reconnect" action instead.
- **Connect dialog** (a native `<dialog>`, opened from the status pill and from the timer page):
  the result of `checkBluetoothSupport` (its `hint`; when `flagUrl` is set, the flag's name, a
  copy button, since `chrome://` URLs cannot be links, and the three steps: paste it in the
  address bar, set Enabled, relaunch); "Connect cube" (disabled when `available` is false) and
  "Demo cube" (a random demo solve at speed 1, or the URL's `?demo=<index>&speed=<n>`); the MAC
  prompt when the driver asks (device name shown, input validated with `normalizeMac`, a
  "remember for this cube" switch that stores it in Settings); while connecting, a spinner;
  connected: model, hardware, firmware, battery, gyro, and "Disconnect"; errors in plain words
  (the first-facelets timeout → "The cube did not send its state: is it on and nearby?"; a MAC
  error names the address).
- **Status pill** in the header (`app.html`, next to the wake-lock status): "No cube" /
  "Connecting…" / "<model> · <battery>%" with a dot; clicking it opens the dialog.
- **Live cube panel** on the timer page (in the "solves" region for now; T1.6b moves it into a
  collapsible "Cube" section): a 2D net of the 54 facelets in the six colours (U white, R red,
  F green, D yellow, L orange, B blue) updated live; "Solved" / "Not solved"; the move log: the
  last 20 moves, newest first, each with the move, its `cubeMs`, the gap to the previous move
  in ms and a marker on `packetLast`. The manual tests of `docs/MANUAL-TESTS.md` T1.5 read
  this log.
- **Demo mode** (`demo.ts`): `?demo=<index>&speed=<n>` on the timer route connects a `FakeCube`
  on load and replays demo solve `<index>`: its scramble moves 100 ms apart, then its solution
  moves with their cube timings, both divided by `speed` (the fake cube's `speed` option).
  `DemoSolve = { index, scramble, scrambledFacelets, moves }` is exposed for T1.6b, which sets
  the attempt's scramble from it. The demo solves are a slim copy of `fixtures/solves.json`:
  the first 30 solves, only `scramble`, `scrambled_facelets`, `moves` and `time_ms`, under
  100 kB, written by a script wired like `apps/web/scripts/write-version.mts`, loaded only when
  a demo starts (a lazy chunk or a fetch from `public/`), never in the initial bundle and not
  prefetched by the service worker.
- **Settings** (`SettingsService`: signals plus `localStorage` through `BROWSER_GLOBALS`, so the
  tests use `fake-browser.ts`): host label (default a short name from the platform, such as
  "macOS laptop" or "Android phone"; editable), cube MACs by device name (add, edit, remove;
  validated), demo speed (default 1), inspection 15 s (off), auto-advance (on). The Settings
  page shows them under the T1.7 sections (screen, storage), which stay. T1.6b reads
  `SettingsService`.

**Tests.** Unit: `CubeService` with a `FakeCube` (connect → hardware, battery, facelets; moves
logged in order; disconnect → status and reason), the MAC provider (a stored MAC wins; the
fallback asks), `SettingsService` round trip with the fake browser, `demo.ts` (query parsing,
defaults, bad values), the dialog's states. Playwright (`cube.spec.ts`): (1) `/?demo=0&speed=20`:
the pill shows "Fake cube · 100%", the log fills with moves in cube order with increasing
`cubeMs`, and at the end the panel says Solved; (2) without `?demo`: the dialog opens, "Connect
cube" is disabled with the support hint (headless Chromium has no Web Bluetooth), "Demo cube"
connects; (3) Settings: a MAC entered survives a reload, an invalid one is refused.

**Acceptance.**
- [ ] `/?demo=0&speed=20` on the Pages deploy shows a live net and a move log without a cube.
- [ ] `docs/MANUAL-TESTS.md` T1.5 can be run with this build (the coordinator asks the owner after the merge).
- [ ] No business logic in components: cube state comes from `@cubetrace/core` and `@cubetrace/gan`.
- [ ] The initial bundle grows only by the pill and the dialog; the demo data loads only in demo mode.

---

## T1.6b — `web`: the timer

**Goal.** The Cubeast feel: scramble at the top with its picture, a big timer, the solve list,
the CFOP breakdown chart, driven by the cube (real or fake) through T1.6a's `CubeService`,
persisting every attempt.

**Scope.** `apps/web/src/app/{timer,sessions,shared}/…`, a `SessionService` (Angular, signals)
wrapping `AttemptMachine` and consuming `CubeService.events$`, `packages/storage` with
`OpfsSessionStore` (browser only) implementing `SessionStore`, one Playwright flow.

**Behaviour.**
- **Timer page**: scramble text (large, monospace) and `<twisty-player>` (2D or 3D, small,
  `experimental-setup-alg` = scramble, no controls); the status pill's state (connected /
  battery / attempt state); scramble progress `k / n` with the undo guidance list when diverged
  (inverse moves greyed out as done); the timer display `m:ss.cc` (10 ms resolution) running
  from `solveStart` to `solveEnd`; optional inspection counter (15 s WCA style; setting) from
  `armed` or `pickup`; on solved: the time, the phase chart, auto-advance to the next
  scramble (pre-generated during the solve so it appears instantly); buttons: Skip
  scramble, DNF, Delete last, New session. Keyboard: `Esc` DNF, `Delete` delete last, `N`
  skip. T1.6a's live cube panel becomes a collapsible "Cube" section. If the cube is not
  solved when a scramble is due, the page says "Solve the cube first" and the attempt starts
  when it is (the machine is constructed from a solved cube).
- **Demo mode**: with `?demo=<index>`, the attempt's scramble is the demo solve's scramble
  (T1.6a's `DemoSolve`), so the replay arms and solves it.
- **Breakdown chart**: hand-written SVG stacked horizontal bar, eight segments in fixed
  colours with a legend; last solve and session average; hover/tap shows ms and moves.
- **Solve list**: index, time, the eight phase times as a mini bar, flags (DNF, corrected);
  session stats: count, mean, best, ao5, ao12.
- **Sessions page**: sessions from the store (date, host, attempts, mean); export one
  session as a single JSON file (`{session, attempts}`); delete.
- **Persistence**: `OpfsSessionStore` writes `sessions/<id>/session.json` and
  `attempts/<index>/attempt.json` as in `docs/DATA-MODEL.md` §5; the current session id in
  `localStorage`; reload resumes the session (attempts listed, next index correct). The wake
  lock is requested while a session is active.
- **Clock**: `hostMs` from `performance.timeOrigin + performance.now()`; cube fit via
  `CubeClockFit`, its params saved into `session.json` on every attempt.

**Tests.** Angular unit tests for `SessionService` with `MemorySessionStore` and the fake
cube (one full attempt); one Playwright flow (`?demo=0&speed=20`): the attempt reaches
solved, the displayed time is within 5% of the fixture's duration / 20, eight phases are
shown, the session appears on the Sessions page after reload, export downloads a JSON that
parses. (The full suite is T1.9.)

**Acceptance.**
- [ ] The flow above passes in CI.
- [ ] Visual check by the reviewer on the Pages deploy: it looks like a timer app, not a form.
- [ ] `docs/MANUAL-TESTS.md` T1.6 section is accurate for what was built.
- [ ] No business logic in components: state transitions come from `@cubetrace/core`.

---

## T1.7 — `web`: PWA and device basics

**Goal.** Installable, stays awake, keeps its storage, fits a phone.

**Scope.** `@angular/pwa` (manifest, `ngsw-config.json` caching the app shell and cubing.js's
worker files), `WakeLockService` (request on session start; re-request on
`visibilitychange`; status in the UI), `navigator.storage.persist()` at first session with
the result shown in Settings, responsive layout (phone portrait: scramble, timer, chart
stacked; laptop: two columns), a version string (package version + short commit SHA injected
at build) in the footer, a banner when required APIs are missing (not Chrome).

**Tests.** Lighthouse-style checks are not required; a Playwright test that the manifest
and service worker are served on the built app, and that the layout has no horizontal
overflow at 390×844 and at 1280×800.

**Acceptance.**
- [ ] Installable on Chrome for Android (manual, `docs/MANUAL-TESTS.md` T1.7); manifest `orientation: "any"`.
- [ ] Wake lock requested and visible; storage persistence requested and visible.
- [ ] Both viewport tests pass.

---

## T1.8 — `web`: device probe page

**Goal.** A page the owner opens on each device to learn what the browser can do with its
cameras, encoders, storage and Bluetooth, producing a JSON report for `docs/DEVICES.md`.

**Scope.** `/probe` route; no recording, no dependencies.

**Behaviour.** After camera permission: list `enumerateDevices()` video inputs; for the
selected device open it at 1920×1080 with `frameRate: {ideal: 60}` and show
`getSettings()`, `getCapabilities()` (every key, raw), then measure 10 s of
`requestVideoFrameCallback`: achieved fps, interval p50/p95/max, and the distribution of
`captureTime − performance.now()` and of `mediaTime` deltas; `VideoEncoder.isConfigSupported`
for `avc1.640028` at 1920×1080 at 30 and 60 fps with `prefer-hardware` and
`no-preference`, and for `avc1.4d0028`; `MediaStreamTrackProcessor` and `VideoEncoder`
presence in a worker; `navigator.storage.estimate()` and `persisted()`; `navigator.bluetooth`
and `getDevices`/`watchAdvertisements` presence; user-agent client hints (`platform`,
`model`, `architecture`, `bitness`). A "Copy report" button copies JSON; a "Download"
button saves `probe-<label>-<date>.json`. Every step guarded: a missing API is a row in the
report, not an exception.

**Tests.** A Playwright test with Chrome's fake camera (`--use-fake-device-for-media-stream`,
`--use-fake-ui-for-media-stream`) that the page produces a report with the expected keys.

**Acceptance.**
- [ ] Runs on the desktop fake camera in CI; the report has the sections above.
- [ ] Nothing crashes on a browser without the APIs (a Firefox-like `navigator` in a unit test).

---

## T1.9 — end-to-end suite and export validation

**Goal.** The flows a user does, automated with the fake cube, so every later PR is checked
against them.

**Scope.** `apps/web/e2e/*.spec.ts`; the JSON Schemas from T1.4 used with `ajv` in a test
that validates an exported session.

**Flows.** (1) Full attempt with `?demo=<i>&speed=20` for three fixtures: solved, time within
tolerance, eight phases, the cross face equals the fixture's (compute it with core in the
test). (2) Mis-scramble: a demo mode option that injects one wrong move at scramble move 5:
the undo guidance appears with the inverse, then clears; the attempt arms; the export has
`scrambleCorrected: true` and `scrambleExtraMoves: 2`. (3) DNF via `Esc`, then a new
attempt. (4) Reload mid-session: the session resumes with the right next index. (5) Export
validates against both schemas. (6) Settings: toggling inspection shows the inspection
counter on the next attempt.

**Acceptance.**
- [ ] All flows pass in CI in under 3 minutes.
- [ ] Flaky tests are fixed, not retried into passing.

---

## T1.10 — docs, changelog, `v0.1.0`, manual test round

**Goal.** A first release the owner can use daily.

**Scope.** README (screenshots from the Pages deploy, how to connect, the flag, demo mode),
`docs/CHANGELOG.md` `0.1.0`, statuses in this file, a `v0.1.0` tag by the coordinator after
the owner's manual round, and issues for whatever the round finds.

**Acceptance.**
- [ ] The owner completes `docs/MANUAL-TESTS.md` T1.5–T1.7 on a laptop and on the ThinkPhone, both cubes, and the results are recorded in that file.
- [ ] Every failure is an issue with the device, browser version and steps; blockers are fixed before the tag.

---

## Phase 2 task board — the host's own camera

Same rules as phase 1: one task per PR, branch `task/<id>-<slug>`, the coordinator reviews and
squash-merges, statuses in this table. The measurements behind the choices are in
`docs/DEVICES.md` (both default cameras deliver 30 fps; sensor timestamps are steady while the
callback jitters ±10 ms; `MediaStreamTrackProcessor` is main-thread only; hardware H.264 at
1080p60 on both devices; about 10 GB of local quota) and in the private design (§6 time, §7 the
pipeline, §9 the data model).

| Id | Task | Depends on | Status |
|---|---|---|---|
| T2.0 | `core`: schema 2 (per-attempt clock fit, video and camera entries, `frames.json`), readers for schemas 1 and 2 | — | ✅ #24 |
| T2.1 | `capture`+`web`: camera panel: choose, open, preview, controls, sharpness meter, framing rectangle | — | ✅ #25 |
| T2.2 | `capture`: encoder pipeline in a worker, ring buffer, cuts | — | ✅ #26 |
| T2.3 | `capture`: MP4 muxing (mediabunny) and OPFS clip writing | T2.2 | ✅ #27 |
| T2.4 | `web`: recording in the timer: two clips per attempt, storage meter, clip viewer, downloads | T2.0, T2.1, T2.3 | ✅ #28 |
| T2.5 | `capture`+`web`: clapperboard and per-camera sync residual | T2.4 | ✅ #29 |
| T2.6 | e2e for recording, docs, `v0.2.0`, manual round 2 | T2.5 | ✅ #31 (tag `v0.2.0` after the owner's round 2) |
| T2.7 | `web`: timer layout with the camera always in view, the last 12 solves on the timer, a session history page | T2.4 | ✅ #30 |
| T2.8 | `capture`+`web`: sync check that works on real cameras: event-locked motion detection, changed-area metric, diagnostics download | T2.5 | ✅ #35 |
| T2.9 | `capture`+`core`+`web`: clips clipped, never refused, for a start older than the buffer; the scramble clip's 60 s window; the clock fit restarts with the cube; audio never silently absent | T2.5 | ✅ #37 |
| T2.10 | `capture`+`web`: video quality setting, 4 Mbps by default | T2.4 | ✅ #36 |
| T2.11 | `capture`+`web`: the sync check measures the middle of each turn's motion, with a trimmed spread | T2.8 | ✅ #39 |
| T2.12 | `web`+`core`: the microphone recorded raw, the processing applied kept in the record | T2.9 | ✅ #43 |
| T2.13 | `web`: on a phone, the picture and the scramble in view together: the scramble over the pinned picture | T2.7 | ✅ #41 |
| T2.14 | `capture`+`web`+`core`: camera labels unique per device within a session | T2.1 | ✅ #48 |

Waves: {T2.0, T2.1, T2.2} → T2.3 → T2.4 → {T2.5, T2.7} → T2.6 → {T2.8, T2.9, T2.10} (from the owner's
first recordings, issues #33 and #34; all merged on 2026-09-27). Rules for every phase 2 task: nothing of
the capture code in the initial bundle (lazy chunks; check `ng build`); the worker code is plain
TypeScript in `packages/capture` (no Angular), tested in Node where it is pure and in Playwright
with Chrome's fake camera (`--use-fake-device-for-media-stream`, see `apps/web/e2e/probe.spec.ts`)
where it needs a browser; every new dependency named and justified in the PR (mediabunny is the
one expected); no personal data in fixtures.

Follow-ups found with the owner's first recordings, not scheduled (candidates for tasks after
round 2): (a) the worker's clock against the page's after the machine sleeps: each context has its
own `timeOrigin` and the monotonic clock stops in sleep, so the frame and clip times of a worker
created after a sleep could be off by the sleep, which the sync check's frame-clock self-check
(T2.8) would report as "the frame clock is wrong"; the fix measures the worker–page offset and
corrects frame and clip times; (b) ~~sub-frame onsets in the sync check: the spread is quantized to
frames on top of the cube's Bluetooth jitter (T2.8)~~, moot since T2.11, whose event, the centroid of
a turn's motion, falls between frames; (c) a quality, audio or microphone (T2.12) change
mid-attempt restarts the pipeline and empties the buffer, so that attempt's clips begin late (flagged
`truncatedStart` since T2.9): a guard could defer the restart to the end of the attempt;
(d) crop-at-source (the design's later phase), the biggest lever left on clip size after T2.10;
(e) ~~camera labels unique per device within a session: `cameraLabel` derives `laptop`, `phone-front`
and `phone-rear` from the host and the facing, so two cameras of a laptop (the FaceTime camera and a
USB webcam, issue #40) share `laptop`, `putCamera` replaces the entry and `putCameraClock` the sync
result, and earlier clips then point at the wrong device; a second device under a label should get
`laptop-2`, or the clip should name the device~~, done by T2.14: a second device under a label gets
`laptop-2`.
Found after phase 3 (2026-10-03), also unscheduled: (f) the clip viewer's drag turns cubing.js's camera
orbit, whose latitude stops at the poles and which has no roll, so some orientations of the cube in the
picture cannot be reached by dragging (issue #57; the fix rotates the puzzle itself with a view
quaternion in place of the orbit); (g) ~~after the phone deleted uploaded clips by policy, the queue
re-uploaded `attempt.json` for some 35 old attempts at once (14 KB each, harmless, but every file
counts against the day's quota): the record's re-saves that change nothing the dataset holds should
not re-sign the file~~, done by T4.2a (#63): the deletion saves nothing, the device keeping which
clips it holds in `uploads.json` and the attempts' folders; (h) a diagnostics batch flushed as the
page unloads can be lost (T3.9): a `keepalive` REST write would close it; (i) the other
`settings.changed` events, `wake.lock` and
`storage.persistence` are recorded in effects (T3.9), so a change followed at once by an unload loses
its event (the Diagnostics switch itself settles before the page goes since #59), and a switch toggled
before `AuthService` attaches the account goes to the ring, which a toggle off then clears. (j) ~~The remote camera's picture on the host (T4.1) is the thumbnail at the bottom of the Camera
panel, too far from the host's preview to keep the cube in the phone's frame while solving (issue #60):
T4.3's live preview belongs next to the host's preview on the Timer page, the thumbnail staying in the
Cameras list as the pairing's state~~, done by T4.3 (#65): each phone's live picture is a tile
over the Timer page's preview, a tap swapping it with the main picture, its thumbnail the fallback. (k) ~~The remote clock fit never converged in the first real
pairing (two connections of 12 and 4 minutes on the home Wi-Fi, no `rtc.clock` event; issue #61):
`REMOTE_CLOCK_CONVERGED` was tuned on loopback and simulations; T4.2 was told not to gate the cuts on
`converged` (the current estimate, a padded window, the numbers in the record); T4.3 measures the real
round trips and tunes the criterion~~, done by T4.2b (#64): the fit keeps at least its ten samples of
least round trip of two minutes, converges within 5 ms and is withdrawn by a sample its round trip
cannot explain, the host pings every 500 ms until it converges, and `rtc.clock` says the window's
round trips every minute, converged or not; T4.3 measures the Wi-Fi again. (l) ~~New session right
after a solve lets the paired phone go before its last clips come (T4.2 notes them missing): the host
should hold its `leave` at the session's end while cuts are unanswered, for a bounded time (10–15
s)~~, done by T4.2b (#64): the host keeps the phone until its clips of the ended session are stored,
refused or given up, 15 s at most. (m) ~~A paired phone adds about six diagnostics events per
attempt on the host, so the daily cap of 2,000 (`DAILY_CAP`, T3.9) is reached at about 155 attempts a
day with the owner's cadence of 130–170: raise it (Firestore's cost is nothing at that scale)~~, done by
T4.2a (#63): the cap is 5,000. (n) "attempt N could not be indexed: Missing or insufficient permissions" on the
phone (3 times on 2026-10-03/04): a record re-saved in a later page load rewrote its index document with
`upload` reset to pending, which the rules refuse (`keepsUpload`); #63 removed the main trigger (the re-save
when clips are deleted by policy); a late re-save of an older attempt (a remote clip after a host reload)
still hits the index's per-page-load `created` and the refused `upload`. (o) When core's reader gains a
defaulted field, every older record reads back as a new text and the queue signs its `attempt.json` once
more at the next reload of its session (T3.7 did this once for all earlier records): hash the file as
written, or leave the reader's defaults out of the hash. (p) The peer documents of a call no host page ever took
(`sessions/{id}/peers/{peerId}` with their candidates) are never deleted: the host deletes them when a
connection ends or a call is refused, and the hour's cleanup of the phase 4 design was not built; harmless
at one solver, a Cloud Function or a startup sweep later. (q) The phone's goodbye reads twice ("The host let
this camera go: The host let the camera go: the session ended."); a unit spec asserts the text, so both
change together. (r) An attempt's index document can stay at `upload.state: uploading` although every
file is in the bucket (session 8afffe34, attempts 180 and 183 on 2026-10-04: six objects each in the bucket,
one file each unconfirmed in the index, after the refused index write of (n)); the round report then counts
the attempt as not uploaded (item 3.3.4, 54 of 55). The queue should write the index's `done` again when
`uploads.json` has every file done and the index disagrees, and the report could read the bucket's listing.

(s) **The solves' motion meter is off on the phones** (2026-10-15, the first four-camera session): both
phones turned it off at once (`recording.notice`: 4.7–6.9 ms a frame against T5.3's limit of 3 ms), so the
phones' clips carry no `motionLagMs`; the limit should follow the device (a phone's worker has the
headroom: its encoder is hardware) or the meter run at 96 px on a phone, measured on the ThinkPhone
and the Moto g60. (t) **The clips labelled `laptop-rear`** (71 attempts of 2026-10-15's first
session, 142 clips) are the Moto g60's: the owner had typed "Moto g60" as its name on a build before
T5.6, whose `cameraLabel` made a phone of a name with "phone" in it only; the records say `local:
false` and `remote.label`, so the ML side must tell phones by `local`, never by the label (a note for
cubetrace-ml's dataset tooling); nothing to change in the app since T5.6.

(u) **The sync check's own motion peak is null in the field** (2026-10-16, from the first four-camera
session's events): of the seven checks of 2026-10-15's second session only the two phones' at 19:46
kept a `motionPeakMs` (19.6 and 13.9 ms, with spreads of 119 and 103 ms); the MacBook's three and
the webcam's came out null, so `motionPeakAtCheckMs` has no value and every host clip's `motionLagMs`
is null, although the solve clips' own `motionPeakMs` is there (208 of the host's solve clips; 92
without a clear peak). The anchor should not depend on ten single turns: anchor on the median
`motionPeakMs` of the session's first solves with a clear peak (each camera's), kept with the
check's record, and widen the check estimator's acceptance; the capture latency is on the
`timestamp` basis on every camera of the rig (Chrome gives no `captureTime` for the FaceTime camera,
the C930e or the phones), 0.3–2 ms, so a delay inside a camera is seen by the motion lag alone, which
makes (s) and this the instruments of issue #67. Offline, the raw `motionPeakMs` already gives the
drift within a session (the coordinator's own method), so the recorded data is not lost.

(v) **The webcam's sync check at 60 fps is unreliable, and an implausible lag is accepted** (2026-10-17,
from the session of 10-16: the MacBook with the FaceTime camera, the C930e at 60 fps and the Moto g60,
117 attempts): five of the C930e's six checks failed with "spread over 66 ms at 62 fps" (spreads 67–418
ms over 6–14 turns kept) and the one that passed gave **−99 ms** (±56, 9 of 10 matched), which no camera
can have against the cube's packets, so all 234 `laptop-2` clips of the day carry `syncResidualMs`
−99; the FaceTime camera's own checks were poor too (99 ±69 ms with 5 of 13 kept, then 67 ±59 with 4 of
11) and the Moto's gave −32 and 15 ms. The check should refuse a lag outside a plausible band (say
−40 to +300 ms) with a word on the line, say when fewer than half the turns were kept, and at 60 fps
the motion-centre estimator's spread wants a look (exposure and rolling shutter at 1/60 s; the frames
in pairs?). The ML side must re-estimate each clip's lag from the video ((a), (u)) and never trust
`laptop-2`'s `syncResidualMs` of 2026-10-16. On 2026-10-17 (163 attempts, the same three cameras)
the webcam's three checks all failed (spreads 82–157 ms at 62 fps), so its clips carry no lag that
day, and the FaceTime camera's two passes kept 5 of 10 and 5 of 14 turns with spreads of 79 and 82
ms, at the limit: the check as it is gives the rig little.

### T2.0 — `core`: schema 2, per-attempt clock fit, readers for schemas 1 and 2

**Goal.** The records phase 2 writes, defined before anything writes them, and the clock fit
where the data showed it belongs: per attempt (`docs/DEVICES.md`: the cube's clock runs 0.7% slow
within attempts, both clocks advance equally across pauses, one fit per session drifts by 0.7% of
each pause).

**Scope.** `packages/core/src/{attempt,session,clock,schemas,records}.ts`,
`packages/core/schema/{session,attempt}.schema.json` (now version 2) plus the version 1 files kept
as `*.v1.schema.json`, `docs/DATA-MODEL.md` (schema 2: the changes below, a `frames.json` section,
a "reading older records" paragraph), tests.

**Contracts.**
- `attempt.json` version 2 adds `clock: {a, b, residualP95Ms, samples} | null`: the least-squares
  fit of `hostMs` on `cubeMs` over the attempt's own `packetLast` moves, from its first move to
  `solveEnd` (or the DNF); `null` with fewer than 2 samples. `CubeMoveInput` gains
  `packetLast?: boolean` (default true); `AttemptMachine` keeps one `CubeClockFit` per attempt and
  `toRecord()` fills `clock`.
- `attempt.json.video[]` entries are validated (they were declared empty in version 1):
  `{camera, segment: 'scramble' | 'solve', file, bytes, codec, audio: string | null, width, height,
  crop: {x, y, w, h} | null, fpsNominal, frames, firstFrameHostMs, framesFile, syncResidualMs:
  number | null}`.
- `session.json` version 2: `cameras[]` entries validated: `{label, local: true, facing: 'user' |
  'environment' | 'unknown', deviceLabel, settings, capabilities, constraints, crop, mode: 'full' |
  'crop'}` (`settings`/`capabilities`/`constraints` are the snapshots as JSON, unknown keys
  allowed); `clock.cameras[label] = {offsetMs, rttMs, driftPpm, clapperboardResidualMs,
  clapperboardSamples, samples?: [{moveHostMs, onsetHostMs}]}`; `clock.cube` stays, documented as a
  coarse per-connection summary.
- `frames.json` (per clip): `{schema: 2, camera, segment, t0HostMs, dtMs: number[] (per frame,
  first 0, 0.1 ms resolution, from the frames' own timestamps), keyframes: number[] (indices),
  arrival: {offsetMs, residualP95Ms}}` — see T2.2 for how `t0HostMs` is derived.
- `records.ts`: `parseAttempt(json: unknown): AttemptRecord` and `parseSession(json)` accept
  versions 1 and 2 and return version 2 objects (`clock: null`, `video: []`, `cameras: []` where
  missing); the schemas validate each version by its `schema` field; `SESSION_SCHEMA`/
  `ATTEMPT_SCHEMA` are version 2, `*_V1` exported too. The app (SessionService, the stores) reads
  through `parseAttempt`/`parseSession` and writes version 2.

**Tests.** Fixture replays (all `packetLast`, cube ms as both clocks) give `a ≈ 1`, `b ≈ 0`,
residual 0. **Real-hardware regression:** every attempt of `fixtures/hardware/*.json`, replayed
through the machine with its own `hostMs`/`cubeMs`, gives `clock.a` within 1.0069–1.0072 and
`residualP95Ms` under 20 ms (the numbers in `docs/DEVICES.md`). Version 1 exports in
`fixtures/hardware/` parse, upgrade and validate as version 2; a version 2 record validates;
version 1 records still validate against the v1 schemas.

**Acceptance.**
- [ ] DATA-MODEL says "schema 2" with every change above and a CHANGELOG entry; no stored file is rewritten.
- [ ] The hardware regression test passes on both exports.
- [ ] T1.9's export validation still passes (it validates whatever version the app writes).

### T2.1 — `capture`+`web`: camera panel

**Goal.** A camera the solver can see, judge and adjust before recording: the right device,
1080p, the real frame rate, manual exposure where it exists, a sharpness number, and the
framing rectangle the model will be trained on.

**Scope.** `packages/capture/src/{camera,sharpness,framing}.ts` (plain TS: constraint building
from a chosen `{deviceId, width, height, fps}` and the exposure/focus options, capability and
settings snapshots as JSON, the sharpness metric on a `VideoFrame`/`ImageData`), `apps/web/src/app/camera/*`
(`CameraService` with signals: devices, selected, `MediaStream`, settings, capabilities,
sharpness, framing; a `CameraPanel` on the Timer page below the Cube section), Settings (camera
choices persist per device label).

**Behaviour.** Enumerate cameras after a permission prompt; front/rear labels on phones;
open the chosen one at `{width: {ideal: 1920}, height: {ideal: 1080}, frameRate: {ideal: 60}}`
then read `getSettings()` and show the real values; a preview `<video>` (mirrored on screen for
a front camera, never in the data); controls shown only when the capability exists: exposure
mode auto/manual with exposure time and ISO, focus mode auto/manual with distance, white
balance, zoom (`applyConstraints` with `advanced`), and "Reset to auto"; the sharpness meter:
variance of the Laplacian of the luma of a 320-px-wide downscale of the framing rectangle,
every 10th frame through `requestVideoFrameCallback`, shown as a number and a bar with a
"good / soft" threshold calibrated on the fake camera and adjustable; the framing rectangle
drawn on the preview and dragged/resized (default: full frame; stored per camera label in
Settings; `mode` stays `'full'` in phase 2: the rectangle is metadata for training, not a
crop at the source); Camera on/off; permission and device errors in plain words; the session's
`cameras[]` entry built from all of this (label `laptop` or `phone` from the host label plus
`-front`/`-rear` when known) for T2.4 to store.

**Tests.** Unit: constraint building, capability parsing, the sharpness metric on synthetic
images (flat = 0, edges high), framing maths. Playwright with the fake camera: the panel lists
it, opens it, shows settings, the meter updates, the rectangle persists across a reload.

**Acceptance.**
- [ ] On the fake camera in CI the panel works end to end; on the real devices the owner checks in round 2 that manual exposure appears on the ThinkPhone and not on the MacBook (`docs/DEVICES.md`).
- [ ] Nothing of it in the initial bundle.

### T2.2 — `capture`: encoder pipeline, ring buffer, cuts

**Goal.** Continuous encoding of the camera into memory, from which any interval of the last
90 s can be cut without re-encoding.

**Scope.** `packages/capture/src/{pipeline,protocol,ring-buffer,cut,capture-worker}.ts`, tests.

**Contracts.**
- Main thread: `startCapture(stream: MediaStream, config: CaptureConfig) → CaptureHandle` creates
  `MediaStreamTrackProcessor`s for the video track and the audio track (audio optional), transfers
  their `readable` streams to a module `Worker` (`capture-worker.ts`, its own lazy chunk), and
  exposes `cut(startHostMs, endHostMs): Promise<Cut>`, `stats: signal-free observable of
  {fps, encodedFps, dropped, queue, bufferSeconds, bufferBytes}` (a callback or an
  `EventTarget`), `stop()`. A typed message protocol between window and worker (`protocol.ts`).
- Worker: `VideoEncoder` configured from the track settings: codec `avc1.640028` (High 4.0), else
  `avc1.4d0028` (Main), each tried with `hardwareAcceleration: 'prefer-hardware'` then
  `'no-preference'` through `isConfigSupported`; if no H.264 encoder exists (Chromium in CI has
  none), `vp09.00.40.08` (VP9) so that the pipeline and the tests still run, with the codec recorded
  in the clip; `avc: {format: 'avc'}`; bitrate 8 Mbps at 1080p30 and 12 at 60; `latencyMode:
  'quality'`; a keyframe forced every 1 s (`encode(frame, {keyFrame: true})`); `AudioEncoder` AAC-LC
  `mp4a.40.2` 128 kbps at the track's sample rate, else Opus, else no audio, recorded. Backpressure:
  when `encodeQueueSize` exceeds 8, frames are dropped and counted, never queued without bound.
- **Frame times.** For each `VideoFrame` the worker records `timestamp` (µs, the frame's own
  clock, exact for intervals) and the arrival `hostMs = performance.timeOrigin + performance.now()`
  in the worker (Unix-epoch based, so the same scale as the window's `hostMs`). Per clip, the
  arrival-on-timestamp fit (median offset, residual p95) gives `t0HostMs` for the first frame
  without the ±10 ms callback jitter; `dtMs` comes from `timestamp` deltas. Measure and write in
  `docs/DEVICES.md` what `timestamp` is on the fake camera (from 0 at the first frame? capture time?)
  and leave a note for the owner's round on the real devices.
- **Ring buffer.** Encoded chunks with their metadata (`type`, `timestamp`, `byteLength`, arrival
  hostMs, keyframe flag) in memory, bounded by both 90 s and 160 MB; eviction by whole GOPs so the
  buffer always starts at a keyframe; audio chunks likewise, evicted to the same horizon.
- **Cut.** `cut(start, end)` returns the chunks from the last keyframe at or before `start` to the
  last frame at or before `end`, the audio chunks overlapping that span, and the frames'
  metadata; ArrayBuffers transferred, never copied twice; a cut whose start is older than the
  buffer returns what exists and says `truncatedStart: true`.

**Tests.** Vitest on the ring buffer and the cut (synthetic chunks: keyframe rules, eviction by
GOP, truncation, audio overlap, memory bound). Playwright with the fake camera: the pipeline
starts, `stats` show ~30 fps encoded, a cut of the last 3 s returns chunks beginning with a
keyframe, the codec chosen is reported; measure and print the encoded bitrate.

**Acceptance.**
- [ ] 10 s of the fake camera at 1080p30 encode with 0 drops in CI, and the cut returns within 50 ms.
- [ ] The worker chunk is lazy; the main bundle is unchanged.

### T2.3 — `capture`: MP4 muxing and OPFS clip writing

**Goal.** A cut becomes a file any tool can play, plus its `frames.json`, in the attempt's folder.

**Scope.** `packages/capture/src/{mux,clip-writer}.ts` (run in the worker), `fixtures/media/`
(a tiny encoded sample for the Node tests, generated once from the fake camera and committed,
under 300 kB), tests; dependency **mediabunny** (1.60.0 at the time of writing; MPL-2.0),
justified in the PR and in `docs/TOOLCHAIN.md`.

**Contracts.** `muxClip(cut, meta): Promise<{mp4: ArrayBuffer, frames: FramesJson}>` with
mediabunny: `Output` + `Mp4OutputFormat({fastStart: 'in-memory'})` + `BufferTarget`; the video
packets through `EncodedPacket.fromEncodedChunk`, the audio packets likewise, no re-encoding;
timestamps rebased so the clip starts at 0. `writeClip(root, sessionId, index, camera, segment,
mp4, frames): Promise<VideoClip>` writes `<camera>.<segment>.mp4` and `<camera>.<segment>.frames.json`
into `sessions/<id>/attempts/<index>/` with `FileSystemSyncAccessHandle` in the worker, under a
temporary name moved into place (as T1.11 does), and returns the `video[]` entry (T2.0's shape)
with `bytes`, `codec`, `audio`, `width`, `height`, `frames`, `firstFrameHostMs`, `framesFile`.

**Tests.** Node: muxing the committed sample gives an MP4 whose `ftyp`/`moov` parse (mediabunny
can read it back: track count, duration, codec); a synthetic cut with a truncated start is
rejected with a clear error. Playwright: a clip from the fake camera plays in a `<video>`
(`loadedmetadata`, duration within 10% of the cut length).

**Acceptance.**
- [ ] The clip plays in Chrome and its duration and frame count match `frames.json`.
- [ ] mediabunny is in the worker chunk only.

### T2.4 — `web`: recording in the timer

**Goal.** The first paired data: every attempt gets its two clips, automatically.

**Scope.** `apps/web/src/app/camera/*` (recording state), `session/session-service.ts` (the cut
hooks), `timer/*` (clip badges on the solve list, a clip viewer), `sessions/*` (bytes per session,
download), Settings (Camera on/off, Keep clips), `docs/DATA-MODEL.md` if anything needed
clarifying, `docs/MANUAL-TESTS.md` T2 section started.

**Behaviour.** With the camera on and a session active, the pipeline runs; on `scrambleDone`
the scramble segment `[scrambleStart − 2 s, scrambleDone + 1 s]` is cut (one second after the
event, so the margin exists), muxed and written; on `solveEnd` or DNF the solve segment
`[solveStart − 3 s, end + 1 s]`; the attempt's record is saved again with `video[]` filled
(upsert). Failures never touch the attempt's timing data: a clip that fails is logged in the
session's `notes` and shown once. Storage: a meter in the Camera panel and on the Sessions page
(usage/quota from `navigator.storage.estimate()`); warn at 80%, stop recording (not timing) at
95%. The solve list shows a clip badge per attempt; the viewer plays a clip from OPFS (object URL)
with the attempt's moves listed by time next to it; "Download" gives the two MP4s and the
`attempt.json`. Demo mode with the fake camera works end to end (that is what CI runs).

**Tests.** Unit with a fake pipeline (the cut intervals, the upsert, the failure path, the
storage thresholds). Playwright, fake camera + `?demo=0&speed=20`: after one solve, both clips
exist in OPFS, `video[]` has two valid entries, the viewer plays the solve clip, the export
validates against schema 2.

**Acceptance.**
- [ ] The e2e flow passes in CI under 4 minutes total for the suite.
- [ ] Recording never delays the timer: the solve's `timeMs` in the record is unchanged by the camera (compare with the camera off in the same e2e).

### T2.5 — `capture`+`web`: clapperboard and per-camera sync residual

**Goal.** Know, per session and camera, how far the video lags the cube, so that the training
pipeline can subtract it.

**Scope.** `packages/capture/src/{motion,clapperboard}.ts` (worker-side motion energy per frame
inside the framing rectangle: mean absolute luma difference on a 160-px downscale; onset
detection against a quiet baseline), `apps/web/src/app/camera/*` ("Sync check" at session start
when a camera is on, and on demand), `session.json.clock.cameras[label]` (T2.0's shape),
`attempt.json.video[].syncResidualMs` from then on.

**Behaviour.** The app asks the solver to turn one face, pause, turn it back, five times over
(ten single turns, the cube ends solved; attempt tracking is suspended meanwhile, so the turns
never enter a record) and watches 20 s, or until all ten turns are matched; onsets = frames where the energy rises above 4× the baseline's median
after at least 500 ms of quiet; each onset is matched to the nearest cube move within 500 ms;
offset = median of (onsetHostMs − moveHostMs), spread = p95 − p5; fewer than 4 matches or a
spread over 40 ms (a frame at 30 fps; since T2.8 the onsets are found around each turn on the changed
area of the picture and the limit is 50 ms plus a frame interval) → "Sync check failed: …" with the reason and a Retry; the
result is written to `clock.cameras[label]` with the five pairs, and shown as "camera lags the
cube by X ms (±Y)". Later clips carry `syncResidualMs = offsetMs`.

**Tests.** Unit on synthetic energy series (clean onsets, noise, missing turn, extra motion).
Playwright: the flow with the fake camera and the demo cube reaches a result or the graceful
failure (the fake camera has no onsets; the test asserts the failure text and the Retry).

**Acceptance.**
- [ ] On the owner's devices in round 2 the spread is under the limit (50 ms plus a frame interval since T2.8: 83 ms at 30 fps) and the offset is stable across two checks (recorded in `docs/DEVICES.md`).

### T2.7 — `web`: timer layout, last 12 solves, session history page

**Goal.** Two things the owner saw on the desktop the day the camera panel landed: the solve
list grows without bound and pushes the camera preview below the fold, so the scramble and the
live picture (which is how you know the cube is in frame) are not visible together.

**Scope.** `apps/web/src/app/timer/*` (layout and the solve list), `apps/web/src/app/camera/*`
(the preview split from the controls), `apps/web/src/app/sessions/*` (a session page), routes,
e2e layout checks, `docs/MANUAL-TESTS.md`.

**Behaviour.**
- **Layout.** Wide screens (from 60rem): left column scramble (text, picture, progress, undo)
  then the clock with the **camera preview beside it** (a fixed box of about 16:9 at ~240 px high,
  the preview only: mirrored for a front camera, the framing rectangle drawn on it, the sharpness
  number and the recording status in one line); right column the breakdown, the session stats
  and the **last 12 solves**. The camera's controls (device, resolution, exposure, focus, torch,
  framing editing) move under a "Camera settings" disclosure that is closed by default; the live
  cube net and move log stay in their collapsible Cube section. On a phone (portrait): scramble,
  clock, the preview (same box, full width), breakdown, last solves. No horizontal overflow at
  320 px; nothing under the fold that the solver needs during a solve.
- **Last 12 solves** on the timer, newest first, each with time, phases mini-bar, flags and clip
  badge; a footer line "N solves in this session · See all" linking to the session page.
- **Session page** `/sessions/<id>`: the session's header (date, device, cube, camera, counts, mean,
  best, ao5/ao12/ao100), the full attempt list (all of T2.4's per-attempt actions: viewer,
  download), export and delete; reachable from the Sessions list (each row links to it) and from
  "See all". The current session's page updates live.

**Tests.** Unit for the list slicing and the stats footer; Playwright: at 1280×800 with the fake
camera on and the demo cube, the scramble, the clock and the preview are all within the viewport
while a solve list of 15 attempts exists (seed through the demo at high speed or a fixture store
state), the list shows 12 rows and "15 solves · See all", the session page shows 15; at 390×844
no horizontal overflow and the preview sits under the clock. Screenshots in the PR.

**Acceptance.**
- [ ] Owner's visual check on the MacBook and the ThinkPhone (round 2).
- [ ] The timer page's initial render does not wait for the camera or the list.

### T2.6 — e2e for recording, docs, `v0.2.0`, manual round 2

**Scope.** Any e2e flow the tasks above left out; `docs/MANUAL-TESTS.md` "Round 2" (both devices:
sharpness meter, exposure controls on the phone, 30 minutes of recording: heat, battery, dropped
frames, storage growth, clips play, the sync check twice); README (recording), CHANGELOG 0.2.0,
versions 0.2.0, `docs/DEVICES.md` updated from the round; the coordinator tags after the round.

### T2.9 — `capture`+`core`+`web`: clips never refused for an old start, the scramble clip's window, the clock fit across a reconnection, audio never silently absent

**Goal.** Three defects of attempt 6 of the owner's GAN 356 i3 session (issues #34 and #33,
`fixtures/hardware/2026-09-27-macbook-pro-2021-gan356i3.json`): its scramble clip was refused, since
the scramble's first turn (a sync check's turn that entered the attempt) was 7 minutes older than
the 90 s in memory; its clock fit went through a reconnection of the cube, whose count restarted
(561,080 ms back to 10,977), and recorded a slope of −0.81; and none of the session's clips has an
audio track, although Chrome was given the microphone and no notice said so.

**Scope.** In `packages/capture/src/`: `cut`, `mux`, `ring-buffer`, `capture-worker`, `clip-worker`,
`clip-writer`, `protocol`, `pipeline` and a new `audio-config`; in `packages/core/src/`: `clock`,
`records`, `attempt`, with `packages/core/schema/attempt.schema.json`; in
`apps/web/src/app/camera/`: `recording-service` and `recording-panel`; the solve list, the clip
viewer and the capture lab's counters; the fixture and the tests that read it; `docs/DATA-MODEL.md`
§6 and §7, `docs/DEVICES.md`, `docs/MANUAL-TESTS.md`.

**Behaviour.**
- **A cut whose start is older than the buffer is clipped, not refused.** It begins at the buffer's
  first keyframe; the muxer writes it and says how late it begins (`lateMs`); its `video[]` entry
  says `truncatedStart: true` (optional in the schema, read as false in the files written before);
  the recording saves it as any other clip, with a notice ("Scramble clip of attempt 6 starts
  434.1 s late: the buffer holds 90 s") and a line in the session's notes (`clip truncated: …`); the
  solve lists and the clip viewer mark it "late".
- **The scramble clip's window** runs from `max(scrambleStart − 2 s, scrambleDone − 60 s)` to
  `scrambleDone + 1 s` (`SCRAMBLE_CLIP_MAX_MS`): a scramble takes 10 to 15 s, and a pause inside it
  is not worth minutes of video. The solve clip's is unchanged; a solve longer than the buffer is
  clipped and flagged.
- **The clock fit starts again with the cube's clock**: a sample whose cube time, counted from the
  fit's previous sample, is more than 1 s plus 1% of the host time between them behind its host time
  drops the samples before it (`CLOCK_RESTART_MS`, `CLOCK_RESTART_DRIFT`): a reconnection, which
  restarts the cube's count, and the i3's 16-bit count of a pause over 65.5 s. `samples` counts the
  run since.
- **Audio never silently absent.** The capture worker's counters say where the audio is
  (`audioState`: off, waiting, encoding, stopped; `audioChunks`), and the Recording part says it
  when it is not being encoded; 3 s after the first frame without audio from the microphone, a
  notice says so; the notices of a recording stay together, and each is noted in the session. A clip
  without sound while audio is recorded says why (no audio data, no decoder config, no chunk in the
  clip's span with how far the audio's timestamps are from the frames', the encoder's error), in a
  notice and in the notes. When the encoder's first chunk has no decoder config, one is made from
  its config (for AAC-LC with the AudioSpecificConfig), and the session's notes say so once (`clip
  audio described: …`), so that a clip with its sound still tells which cause it was; when the
  audio's timestamps count on another clock than the frames' (arrival offsets more than 100 ms
  apart), the buffer, the cut and the muxer place it by the arrival offsets, and the clip's notes
  say by how much.

**Tests.** Unit: the cut of a truncated start, the mux of it (`lateMs`), the clip worker's answer
with its report; the restart rule on synthetic samples (a reconnection, a count that falls behind
without going back, the jitter and a slow clock that do not restart it, the boundary); the reader
and the schema on `truncatedStart` (the mutation corpus); the ring buffer and the cut with audio on
another clock; the muxer's reasons for a clip without sound; the AAC decoder config the worker
makes, read back from the MP4; the worker's audio state and its notice after 3 s; the recording's
window, notices and notes; the late marks. The fixture: attempts 1–5 keep their recorded fits;
attempt 6's recorded fit is the bug, its replayed fit the 112 moves after the reconnection. E2E: the
capture lab's clips have their sound (asserted, no longer conditional: Chrome's fake microphone
gives Opus), and a clip asked from before the buffer began is saved, flagged and plays.

**Acceptance.**
- [ ] The owner, on the MacBook: an attempt with a 3-minute pause inside the scramble saves both
  clips.
- [ ] The owner, on the MacBook: a clip plays with sound, or its notice and the session's notes name
  why not.
- [ ] The owner: the panel names the audio state (Camera settings, Recording: the codec while it
  encodes, else where the audio is).
- [ ] A solve after a cube reconnection has a sane `clock` in the export (a slope within 1% of 1).
### T2.10 — `capture`+`web`: video quality setting, 4 Mbps by default

**Goal.** Clips that a laptop's or a phone's storage can hold. The first recordings on the MacBook
(`docs/DEVICES.md`, "First recordings") used all of the 8 Mbps asked for at 1080p30: 35–42 MB per
attempt, 4.5–5.5 GB a day at the owner's cadence, so the ~10 GB local quota fills in two days (CI's
fake camera compresses to about 1.2 Mbps, which hid it). 4 Mbps at 1080p30 is plenty for the hands and
the cube; the rest becomes a setting (issue #33, its bitrate half; the clips' missing audio track is
T2.9).

**Scope.** `packages/capture/src/{bitrate,protocol,capture-worker}.ts` (the rule, the start config's
quality, the counters' bitrate), `apps/web/src/app/settings/*` (the setting),
`apps/web/src/app/camera/*` (the choices' texts, Camera settings, the restart, the recording panel),
the capture lab's counters, e2e, README, `docs/DEVICES.md`, `docs/MANUAL-TESTS.md`, CHANGELOG.

**Behaviour.**
- **Setting** `videoQuality`: `standard` (the default), `high` or `maximum`, kept with the other
  settings; settings stored without it read `standard`. In Settings → Camera and in the Timer's Camera
  settings, next to the resolution and the frame rate; each choice says its bitrate at the resolution
  and frame rate asked for ("Best" counts 30 fps) and about what an attempt's clips take at it (40 s of
  clips): "Standard (4 Mbps, ≈ 20 MB per attempt)", High 8 Mbps and ≈ 40 MB, Maximum 12 and ≈ 60.
- **Bitrate**, `videoBitrate(width, height, fps, quality)` in the capture package: 4, 8 and 12 Mbps at
  1080p30, in proportion to the pixels at other sizes (1280×720: 0.44×), 1.5× above 45 fps. High is
  the rule of the first recordings: 8 Mbps at 1080p30, 12 at 1080p60.
- **Plumbing.** The pipeline's start config carries the quality; the worker configures its encoder
  with it, again when the frames change size; its `stats` carry the configured `bitrate`. A change of
  the setting starts the recording again, as a change of Record audio does: the clips waiting for
  their time are saved first with what the buffer has, and the new buffer starts empty.
- **Recording panel.** The codecs line gives the bitrate ("avc1.640028 at 4 Mbps, mp4a.40.2"); under
  the storage meter, "≈ 20 MB per attempt at this quality", at the bitrate recording, else at the one
  Settings give.

**Tests.** Unit: the rule (the three qualities at 1080p30, a phone's portrait frames, 1280×720, 60 fps,
High equal to the former rule), the worker's encoder configs and counters at a quality and after a
resize, the start config's default, the setting's default, persistence and validation (a stored record
without it reads Standard), the restart, the choices' texts, the panel's lines. Playwright (`encoding`
project): High in Settings, then the Timer with the fake camera recording says "8 Mbps"; Standard in
Camera settings says "4 Mbps", also after a reload; no sideways scroll at 320 px.

**Acceptance.**
- [ ] CI green; the recording's counters say the bitrate of the quality chosen.
- [ ] Settings stored before this change read Standard.
- [ ] Owner: clip sizes at Standard on the MacBook (round 2): a 20 s solve clip about 10 MB, and "4 Mbps" in Camera settings.

### T2.11 — `capture`+`web`: the sync check measures the middle of each turn's motion, with a trimmed spread

**Goal.** A sync check that passes on the owner's MacBook as the owner makes it. The first two
checks of round 2 (issue #38, `fixtures/sync/`: the FaceTime camera at 1080p30, the GAN 356 i3 held
in the air close to the camera with both hands, U and U′ turned with the fingers, the rectangle
around the cube and the hands) found every turn and failed with spreads of 341 and 343 ms: T2.8's
onset, the first frame of a turn's window to rise above its baseline, came from 381 ms before the
move to 8 ms after it, catching the hand getting ready a varying time before the turn, while the
peak of each turn's motion came within 90 ms before and 130 ms after its move. The cube reports a
turn in the middle of the face's motion: the middle of the turn's motion is the event to match.

**Scope.** `packages/capture/src/clapperboard.ts` and its tests, with a new
`clapperboard-hardware.test.ts`; `fixtures/sync/` (the two checks' data files and a README);
`apps/web/src/app/camera/{sync-run,sync-check,sync-report}.ts` and their specs, with a new
`sync-run.spec.ts`; the timer's status line, the capture lab's sync section, the e2e texts; the
comments on the clapperboard's fields in `packages/core/src/session.ts` (the schema is unchanged);
README, `docs/{ARCHITECTURE,TOOLCHAIN,DATA-MODEL,DEVICES,MANUAL-TESTS,CHANGELOG}.md`.

**Behaviour.**
- **The event.** T2.8's window, baseline, peak gate and rise stay; a matched turn's time is
  `eventHostMs`, the centroid of `max(0, changed − baseline)²` over the frames within 150 ms of its
  peak (`EVENT_HALF_WINDOW_MS`), at the frames' own times. The peak is the window's highest frame, or
  an earlier peak whose rise above the baseline is at least 0.8 of the highest's
  (`EARLIER_PEAK_SHARE`): what follows a turn in its window can move the picture as much as the turn
  (the synthetic scene's fidgets; two of the owner's turns, 0.95 and 0.98 as much), while the hand
  getting ready before it moved it at most 0.68 as much. The first rise stays in each turn's analysis
  as `onsetHostMs`, for the diagnostics. One motion per turn: when two turns' peaks are within 150 ms
  of each other, the turn whose move is nearer keeps it and the other takes the peak of its window
  more than 150 ms from it, or is `taken`.
- **The spread.** `offsetMs` is the median of the lags kept: the matched lags less the ⌈20%⌉
  farthest from the median of all (2 of 6 to 10, 1 of 4 or 5, none of fewer than 4, which fail
  anyway); `clapperboardResidualMs` their range, against T2.8's limit (50 ms plus the median frame
  interval); `clapperboardSamples` their count and `samples` the pairs kept, whose `onsetHostMs` is
  the event (the schema is unchanged). The analysis says `estimator: 'motion-centre'`, `kept` and
  `dropped` (the pairs left out, with their lags); a wide spread says "spread over 83 ms at 30 fps
  (91.2 ms over the 8 turns kept of 10)".
- **The instruction.** "Hold the cube still inside the rectangle. With one finger, flick one face;
  keep your other hand and the cube still; after a second, flick it back. Five times." The check
  shows "Hold still…" for its first second, "wait a second before the first turn", and counts no turn
  made then, so that every turn counted has a baseline; the timer's status line says it in short.
- **The diagnostics.** The data file (version 2) and the console line carry the estimator, the turns
  kept and the lags left out, and each turn's event; the capture lab says the spread over the turns
  kept of those matched, and its check ends early once all ten turns are matched and it passes.

**Tests.** Node: the two checks replayed from their files, through a copy of T2.8's estimator (the
day's lags, turn by turn; spreads of 341.4 and 343.5 ms: both fail) and through the new one (38.3 ms
with a spread of 51.2 over 8 turns of 10, and 18.7 ms with 70.9 over 7 of 9: both pass, 20 ms
apart); synthetic series for the centroid and its weights, the trimmed spread and its ties,
`dropped`, the messages, a later motion as strong as the turn and an earlier one weaker, the one
turn per motion, also across the edge of a window; the synthetic film (T2.5's detector matches 0 of
10 turns, the new one all ten, each on its own motion, with a lag of 127 ms and a spread of 20 ms).
App: the second of stillness and the count, the texts, the report, the lab's early end. E2E: the new
texts.

**Acceptance.**
- [ ] CI green; the two checks of issue #38 pass in `clapperboard-hardware.test.ts`, and T2.8's
  estimator fails them there as it did on the day.
- [ ] Owner, on the MacBook: two checks on the FaceTime camera pass and agree within 25 ms.

### T2.12 — `web`+`core`: the microphone recorded raw, the processing applied kept in the record

**Goal.** Clips whose sound has the cube's clicks. The owner's ThinkPhone clips of round 2 (Android
16, Chrome 155) have sound, and a TV's voices came through clearly, but the cube's own sounds were
missing: the recording opened the microphone with `getUserMedia({audio: true})`, so Chrome applied
its voice processing (echo cancellation, noise suppression, automatic gain control; on Android the
platform's voice pipeline too), which takes a turn's click for noise. For the dataset the clicks are
signal (each turn clicks; the sound can time the moves), so the microphone is recorded raw, and the
record says what the browser applied. The MacBook's export of the same round (issue #40) explained
the clips without sound before T2.9, which this task writes down: its microphone's timestamps count
on a clock of their own (`docs/DEVICES.md`, "Audio").

**Scope.** `apps/web/src/app/camera/` (a new `microphone.ts`: the request, the record of what the
browser applied and the texts; `recording-service`, `recording-panel`, Camera settings),
`apps/web/src/app/settings/*` (the setting), the capture lab's request, the fake browser's
microphone; `packages/core/src/{session,records}.ts` and `packages/core/schema/session.schema.json`
(`cameras[].microphone`), with the test records and the tests that read them; e2e; README,
`docs/{DATA-MODEL,DEVICES,MANUAL-TESTS,TOOLCHAIN,CHANGELOG}.md`.

**Behaviour.**
- **Raw by default.** The recording asks for `{audio: {echoCancellation: false, noiseSuppression:
  false, autoGainControl: false, voiceIsolation: false, channelCount: {ideal: 1}, sampleRate: {ideal:
  48000}}}` (`voiceIsolation`, a newer constraint, through a typed extension of TypeScript's DOM lib,
  which lacks it). Should the browser refuse it with an `OverconstrainedError` (booleans and ideals
  never should), it asks again with `{audio: true}`, and a notice says so. The capture lab asks for
  the microphone raw too.
- **Setting** `microphoneProcessing`: `raw`, the default, or `voice`, the browser's defaults (for
  someone who wants speech), kept with the other settings; settings stored without it read `raw`. In
  Settings → Camera and in the Timer's Camera settings, next to Record audio, with one line of help:
  "Raw keeps the cube's clicks; Voice lets the browser suppress noise for speech." A change starts the
  recording again as one of Record audio does, while the sound is recorded (without it, a change
  waits for Record audio).
- **What the browser applied, in the record.** After `getUserMedia`, the track's `getSettings()`:
  `session.cameras[].microphone = {label, processing, echoCancellation, noiseSuppression,
  autoGainControl, voiceIsolation, sampleRate, channelCount}`, `processing` what was asked for, each
  setting null when the browser does not report it, the device's id not kept; null when the camera
  records without a microphone. Optional in the JSON (schema 2 is otherwise unchanged and
  `additionalProperties: false` stays): `parseSession` reads a missing one as null, and `putCamera`
  writes it with the camera's entry.
- **Recording panel.** The codecs line ends with "mic raw" or "mic voice", and with "mic: the browser
  kept processing on" when Raw was asked for and `getSettings()` reports any processing on; a notice
  then names it ("The microphone is not raw: the browser kept its noise suppression on …"), noted
  once in the session as T2.9's notices are.

**Tests.** Unit: the request, raw and voice; the fallback after an `OverconstrainedError`, and none
after another refusal or for Voice; what the record keeps of `getSettings()` (a setting not reported
or not a switch or a count is null; Chrome's echo cancellation modes are on; no device id); the
setting's default, persistence and migration; the restart on a change, only while the sound is
recorded; `putCamera` writing `microphone`; the reader and the schema on it (the mutation corpus:
absent and null valid, wrong types invalid); the panel's texts and the notice. Playwright (`encoding`
project), with Chrome's fake microphone: the codecs line says "mic raw" and the export's
`cameras[0].microphone` says `processing: 'raw'` with every processing off, as the fake device
reports it (at 44.1 kHz in two channels: its own format); Voice in Camera settings starts the
recording again, which says "mic voice", and the export says the processing on; the setting survives
a reload.

**Acceptance.**
- [ ] CI green; the export of a session recorded with Chrome's fake microphone has
  `cameras[0].microphone.processing` `raw` and the processing off.
- [ ] Settings stored before this change read Raw; sessions written before it read with no microphone.
- [ ] Owner, on the ThinkPhone (round 2): cube clicks audible in a ThinkPhone clip, and the panel says
  "mic raw" (`docs/MANUAL-TESTS.md`, T2.12).
- [ ] Owner: each device's `cameras[].microphone` in `docs/DEVICES.md`, "Audio".

### T2.13 — `web`: on a phone, the picture and the scramble in view together: the scramble over the pinned picture

**Goal.** What the owner found solving on the ThinkPhone in portrait: the scramble and the camera's
picture cannot be seen at the same time. T2.7's column puts the picture under the time, so with the
page scrolled to the scramble the picture is out of view, and the hands drift out of the frame
unnoticed. His suggestion: the picture behind the scramble, the scramble on a transparent ground.

**Scope.** `apps/web/src/app/timer/*` (the page's layout, `timer-layout.ts` for its choice, the
scramble over the picture), `apps/web/src/app/camera/camera-preview.ts` (its form over a phone's
page), `apps/web/src/app/settings/*` (one setting), `matchMedia` in `BROWSER_GLOBALS`, e2e
`timer-layout.spec.ts`, README, `docs/{MANUAL-TESTS,CHANGELOG,TOOLCHAIN}.md`.

**Behaviour.**
- **A phone with the camera on** (a window narrower than 60rem, T2.7's breakpoint): one part pinned at
  the top of the window (`position: sticky; top: 0`, over the rest, on the page's background so that
  nothing shows through beside it): the camera's picture from edge to edge at the frames' proportions,
  at most 42% of the window's height (16:9 at 390 px wide is 219 px high; a phone's upright frames
  come between bars), with the framing rectangle, the preview's line over its top left corner on a
  dark ground of its own, and the scramble over its lower part on a dark strip (black at 60%, a thin
  light top edge; the moves white, as large as elsewhere and in the same colours, with a shadow; the
  heading, "Scramble" or "Next scramble", the progress, "0 / 21", and the undo guidance there as
  before, the guidance tinted rather than opaque; no picture of the cube), as tall as its lines. The
  time right under the pinned part, the sync check under the time (out of the pinned part), then the
  breakdown, the last solves and the two sections. While the picture's code loads, a black box of
  16:9 holds its place.
- **A phone with the camera off:** T2.7's column, with the scramble's card pinned the same way and a
  band of the page's background above and under it.
- **Setting** `scrambleOverPicture`, "Scramble over the picture (phone)" in Settings → Timer, on by
  default; settings stored without it read on. Off: T2.7's column, nothing pinned.
- **Wide windows** (from 60rem): unchanged. The header scrolls away as before.

**Tests.** Unit: the layout's choice (`timerLayout`) in every case, and the media query's signal
(it follows `change`, stops with its component, and is false without `matchMedia`); the setting's
default, persistence and the settings stored before it; its switch in Settings → Timer; the scramble
over the picture (no picture of the cube; the progress and the undo guidance); the preview's form over
the page (the frames' proportions, no sync check); the Timer page's elements in each layout, as the
camera, the setting and the window change. Playwright at 390×844 with Chrome's fake camera and the
demo cube: every move of the scramble, the picture and the time in the window after a load; scrolled
until the breakdown and the solves come under the pinned part, the picture and every move still at
the top, and the time gone under them; the strip's ground at least 50% black, its moves white, and at
least 4.5:1 over a mid-grey picture for the moves, the heading and the green of a move made; nothing
wider than the screen at 320 px; the camera off, the scramble's card pinned; with the setting off,
T2.7's assertions (the preview under the time); at 1280×800, T2.7's assertions and nothing pinned.
Screenshots in the PR.

**Acceptance.**
- [ ] CI green; the initial bundle within 2 kB of `main`'s.
- [ ] Settings stored before this change read on.
- [ ] Owner, on the ThinkPhone: the hands stay in view while reading the scramble.

### T2.14 — `capture`+`web`+`core`: camera labels unique per device within a session

**Goal.** Follow-up (e), from the owner's two laptop cameras (issue #40): the FaceTime camera and a
Logitech C930e webcam both get the session label `laptop`, since the label comes from the host and
the facing, not from the device. Within one session, a switch of cameras made `putCamera` replace
the first camera's entry and `putCameraClock` its sync result (the Logitech lags 177 ms, the
FaceTime 19 to 38), and the earlier clips, whose `camera` is `laptop`, then described the wrong
device.

**Scope.** `packages/core/src/session.ts` (`labelFor`, `sameCamera`, `CameraIdentity`),
`packages/capture/src/camera.ts` (`cameraLabel` is a camera's own label),
`apps/web/src/app/session/session-service.ts` (`cameraLabel`, `putCamera`),
`apps/web/src/app/camera/{camera,recording,sync}-service.ts`, e2e `camera-labels.spec.ts` (in the
`encoding` project), README,
`docs/{ARCHITECTURE,DATA-MODEL,DEVICES,CHANGELOG,TOOLCHAIN,MANUAL-TESTS}.md`.

**Behaviour.**
- **The rule** (`labelFor(cameras, camera)`, pure, in core): a camera's own label is the host's and
  the facing's (`cameraLabel`: `laptop`, `phone-front`); in a session it is that of the entry of the
  same device when the session has one, else its own label when no entry has it, else the first free
  `<label>-2`, `<label>-3`, …. Two cameras are the same device when the browser names them alike
  (`deviceLabel`) and, when both ids are known, gives them the same device id. The records never
  keep the id (an identifier of the browser's installation): the session service knows the ids of
  the cameras put since the page loaded, so after a reload a camera of a shared name takes the first
  label of that name. A new session starts again from the own label.
- **The session decides.** `SessionService.cameraLabel(identity)` is a camera's label in the current
  session; `putCamera(camera, audio, deviceId)` stores the camera under it, replacing the entry of
  the same device, and returns the entry, whose label the recording gives the camera's clips
  (`video[].camera`, `<label>.<segment>.mp4`). The recording puts the entry again when a pipeline
  starts, so that a new run never cuts clips under the previous camera's label, and a clip saved
  after a switch keeps the framing of its own camera (devices compared, not labels).
- **What is keyed by label follows:** `clock.cameras[label]` (the sync check labels its result by
  the session's label for the device: a camera switched to that has no check in the session is due
  one, one switched back to finds its own, and the Timer's line under the picture says the check of
  the camera that is on), `attachClip`'s `syncResidualMs`, the index documents' `device.cameras` and
  the session page's cameras. Settings' choices per camera (the camera picked on a host, the manual
  controls, the framing rectangles) are keyed by the browser's name for the device already, and
  stay.

**Tests.** Unit: `labelFor` (a session without cameras; a second device under `laptop` gets
`laptop-2`, a third `laptop-3`, a free number first; each device its label back through switches; a
device whose own label changed keeps its entry's; two cameras of one name told apart by their ids)
and `sameCamera`; the session service (labels per device, the same device's entry replaced, the ids
per session and never in the record, a new session starting again, a resumed session's labels by
name); the camera service's identity; the recording (a switch and back: two entries; across switches
the clips, their files, their lags and the index documents, valid against the schemas; a switch in
the middle of an attempt: the scramble clip the first camera's, the solve clip the second's, each
with its framing); the sync check per camera and the Timer's sync line. Playwright with Chromium's
`device-count=3` (its `fake_device_1` sends Y16 frames that the encoder refuses, so the test uses
`fake_device_0` and `fake_device_2`): a solve with each camera, then with the first again; the
export has the two entries, `laptop` and `laptop-2`, each attempt's clips are named after its camera
in its folder, and the session page names both.

**Acceptance.**
- [ ] CI green; the initial bundle unchanged (264.63 kB raw, as `main`'s: the services that label
  the cameras are in lazy chunks).
- [ ] Owner, on a laptop with two cameras (the FaceTime camera and the Logitech webcam): one
  session, a solve and a sync check with each camera; the export has `laptop` and `laptop-2`, each
  with its lag in `clock.cameras`, and each attempt's clips under the label of the camera that
  recorded them (`docs/MANUAL-TESTS.md`, T2.14).

## Phase 3 task board — cloud

Prerequisites, all done on 2026-09-27: the Firebase project `cubetrace-cacd9` (Blaze on a Google
Cloud free-trial billing account with R$ 1,761 of credit until 2026-12-27, Google sign-in, Firestore
in `nam5`, a web app registered, `shermam.github.io` authorized) and the bucket decision: **Google
Cloud Storage during the trial, Cloudflare R2 as the later option**, both by configuration
(`docs/USER-ACTIONS.md`). The coordinator deploys with a service-account
key held only by the coordinator session; a GitHub Actions workflow deploys on merge with a
second key. Phase 3 starts after T2.4, because it changes the same `SessionService`.

| Id | Task | Depends on | Status |
|---|---|---|---|
| T3.0 | `web`: Firebase in the app: config, Google sign-in, `users/{uid}`, Firestore rules with emulator tests, deploy workflow | T2.4 | ✅ #42 (rules deployed by the coordinator on 2026-10-01; the workflow waits for the `FIREBASE_SERVICE_ACCOUNT` secret) |
| T3.1 | `web`: Firestore session index; the Sessions page merges local and cloud sessions; QA view | T3.0 | ✅ #45 |
| T3.2 | `functions`: `signUpload` and `confirmUpload` with presigned URLs for R2 (S3 SigV4) or GCS by configuration, quotas, secrets, bucket CORS | T3.0 | ✅ #44 (deployed 2026-10-01: rules, functions, bucket `cubetrace-data`) |
| T3.3 | `upload`: the upload queue: per attempt JSON and clips, resumable, retried, throttled, persistent; local clips deleted after confirmation by policy | T3.1, T3.2 | ✅ #46 |
| T3.4 | `web`: cube MAC addresses synced per user (issue #21) | T3.0 | ✅ #47 |
| T3.5 | e2e against the emulators, docs, `v0.3.0`, manual round 3 (two devices, one dataset, `rclone ls` on the training machine) | T3.3, T3.4 | ✅ #49 |
| T3.6 | `web`: the app installed on Android signs in with the popup; the redirect flow removed (issue #50) | T3.0 | ✅ #51 (2026-10-02; confirmed by the owner on the ThinkPhone the same day: the installed app signs in, issue #50 closed) |
| T3.7 | `gan`, `core`, `storage`, `upload`, `functions`, `web`: the cube's whole record — the gyroscope stream in a `gyro.json` per attempt, each move's counter and packet flag, a resync log, the battery readings and the production date, and the app's version and commit in every file it writes (found by the owner in the first downloads) | T3.5 | ✅ #52 (2026-10-02; the gyro rate of the owner's cubes is measured by the first capture: `docs/DEVICES.md`) |
| T3.8 | `web`: a 3D cube in the clip viewer that follows the video: its orientation from `gyro.json`, its turns from the moves, the camera's lag applied; no live 3D cube on the timer page (the owner's decision: the solver watches the real cube, and WebGL would compete with the capture) | T3.7 | ✅ #54 (2026-10-02; the frame mapping did not match exactly at the owner's first look, issue #55: T3.10) |
| T3.10 | `web`, `core`, `firebase`: the viewer's cube under the video, seen straight on; viewpoint presets and drag (the player's camera orbit), a mirror switch, the choice saved per camera on the device and in `users/{uid}.viewer` (issue #55) | T3.8 | ✅ #56 (2026-10-02; the owner calibrates on a real clip: "After T3.10") |
| T3.9 | `web`, `core`, `firebase`, `scripts`: diagnostics events in the account (`users/{uid}/events`, create-only by the owner, nothing while signed out): evidence for the manual rounds' items without the owner writing them up, a Settings switch, and a report script the coordinator runs with the service-account key to tick the rounds' checklists | T3.1 | ✅ #53 (2026-10-02; 35 kinds, 92 of the 110 checklist items with event evidence; the coordinator runs `npm run round-report`) |

Waves: T3.0 → {T3.1, T3.2, T3.4} → T3.3 → T3.5.

### T3.0 — Firebase in the app

`firebase` (12.19 at the time of writing; modular `firebase/app`, `firebase/auth`,
`firebase/firestore`) as a dependency of `apps/web`; `apps/web/src/environments/firebase.ts` with
the project's public web config (the owner pastes it; it is public by design; the file is
committed); `AuthService` (Google provider; popup on desktop, redirect in the installed app on
Android; the header shows the account and Sign in / Sign out; the app works signed out exactly as
today); `users/{uid}` (created on first sign-in: `createdMs`, `displayName`, `devices: {label:
lastSeenMs}`); Firestore rules in `firebase/firestore.rules` (a user reads and writes only
`users/{uid}` and sessions whose `owner` is the uid; attempts under them; nothing public) with
`@firebase/rules-unit-testing` against the Firestore emulator in CI (`actions/setup-java`,
`firebase emulators:exec`); `firebase.json`, `.firebaserc`; `.github/workflows/firebase.yml`
deploying rules (and later functions) on merge with the `FIREBASE_SERVICE_ACCOUNT` secret.
Owner actions: add `shermam.github.io` to Authentication → Settings → Authorized domains; paste
the web config; create the two keys (`docs/USER-ACTIONS.md`).

**Outcome (2026-10-01, PR #42).** Firebase 12.19.0, modular, in one lazy chunk
(`firebase-sdk-<hash>.js`, 619 kB raw, 157 kB transferred) behind `ACCOUNT_LOADER`: loaded on Sign
in, or as the app starts when `localStorage` remembers a sign-in (`cubetrace.account`); the service
worker leaves it out of the prefetched shell (a lazy `account` group, told apart by `namedChunks`,
whose longer chunk names add 64 bytes to the initial bundle, 264.53 kB raw against 264.46; its code
is unchanged). `AuthService`: a popup, or a redirect in the app installed on Android, whose outcome
the next start reads (a redirect that comes back without an account says so); `user`, `status`,
`error`, and `recordError` for `users/{uid}`, which is merged at each sign-in and at each start
signed in, never awaited, through Firestore's persistent cache. `createdMs` is Firebase
Authentication's creation time of the account, the same on every device, so that the merge needs no
read and the rules can keep it unchanged. The rules also keep the client to the record's fields
(T3.2's quota will be out of its reach) and create an attempt only under a session of the same
owner; for T3.1, attempts carry `owner` too, and queries must ask `where('owner', '==', uid)`. The
Firebase CLI runs through npx, pinned (15.32.1), not as a devDependency. The question left for
manual round 3, whether the redirect completes in the installed app on the ThinkPhone, was answered
there on 2026-10-02: it does not (issue #50; Chrome's partitioned third-party storage cuts the
outcome off, as feared), and T3.6 below made the popup the one flow.

### T3.1 — Firestore session index and the merged Sessions page

When signed in, every `saveSession` also writes `sessions/{id}` (the record plus `owner`) and
every `saveAttempt` writes `sessions/{id}/attempts/{index}` (the record without `moves`, plus
`upload: {state: 'pending' | 'uploading' | 'done' | 'failed', files: {path: {bytes, doneMs}}}` and
`device`); Firestore's persistent local cache queues writes offline; demo sessions (`cube.hardware
=== 'simulated'`) never sync. The Sessions page merges OPFS and cloud sessions by id with badges
(this device, cloud, both) and a device filter; a QA view lists attempts per day per device with
bytes uploaded and pending.

**Outcome (2026-10-01, PR #45).** The documents are §10 of `docs/DATA-MODEL.md`: a session's is its
session.json with `owner`; an attempt's its attempt.json without `moves`, with `owner`, `device`
(its session's host label and camera labels) and `upload` (written once, when the document is
created: `pending`, the files of its folder the device has then, by name with their sizes, `doneMs`
null; then the functions' alone, T3.2, which the rules hold the app to), both of the records' schema
version, 2, with JSON Schemas (`cloud-session.schema.json`, `cloud-attempt.schema.json`) and readers
(`parseCloudSession`, `parseCloudAttempt`) in `packages/core`; `{index}` is the folder's zero-padded
index. `SessionIndexService` wraps `SessionService`'s store: after each local save, with an account
signed in, the document goes through Firestore's persistent cache (`set` with `merge`), never
awaited; Delete last deletes the attempt's document; deleting a session keeps its documents (the
device's copy is staging, the index the dataset's). A save without an account (signed out, or before
a remembered one has loaded) takes the session off the device's list of indexed sessions, kept per
account in `localStorage` (`cubetrace.sessionIndex`), and the catch-up, at a sign-in and at each
start signed in, writes the sessions not on it, the oldest first, each with its attempts in one
batch, at most 300 documents a run, after asking the index which of their attempts are there (those
are written without `upload`, the others created with it). A refusal is said once per session and
page load (the console, the Sessions page, a `cloud: …` line in the session's notes), and the
session goes back to the catch-up. `AccountBackend` gained `saveSessionIndex(session, attempts?)`,
`saveAttemptIndex`, `deleteAttemptIndex`, `listSessions(uid, limit)`, `getSession(id)` and
`listAttempts(uid, sessionId)`: the attempts' query takes the uid too, since the rules want
`where('owner', '==', uid)` on every query; the listings give each document's `pending` and the
query's `fromCache`. The sessions query needs a composite index (`owner` ascending, `createdMs`
descending, `firebase/firestore.indexes.json`), which the emulator does not and which the workflow
does not deploy yet (`--only firestore:rules,functions`): `firebase deploy --only firestore:indexes`
with the rules. The QA view's "last sync" is this device's: when the server last confirmed one of
its index writes (kept per account), with what still waits to be sent; another device's is not
stored. The initial bundle gained the `/qa` route (104 bytes) and nothing else; Firebase's chunk 18
kB raw (4 kB transferred). An attempt's document is created when the attempt ends, before its clips
are cut, so its `upload.files` names `attempt.json` alone, and the clips' files come with their
signatures (T3.2); the QA view counts the clips that `upload.files` does not name yet as pending, at
their `video[].bytes`.

### T3.2 — `functions`: signed uploads

`functions/` (Node 22, TypeScript, `firebase-functions` v7 `onCall`, auth required):
`signUpload({sessionId, attemptIndex, files: [{path, bytes, contentType}]})` checks ownership and
the user's daily quota (`users/{uid}.quota`, bytes and files), records the intent on the attempt
document and returns `[{path, url, headers, expiresAt}]` with presigned `PUT` URLs (15 minutes):
provider `r2` through the S3 SigV4 presigner (`@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`
against `https://<account>.r2.cloudflarestorage.com`), provider `gcs` through
`@google-cloud/storage` v4 signed URLs; `BUCKET_PROVIDER` (`gcs` first), bucket name and account id as
parameters, the R2 keys as secrets (`defineSecret`) only when the provider is `r2`; object keys `users/{uid}/sessions/{id}/attempts/{index}/<file>`;
`confirmUpload({sessionId, attemptIndex, files})` verifies each object's size with the SDK and
marks the attempt `upload.state = 'done'`. `bucket/cors.json` for R2 (PUT and GET from
`https://shermam.github.io` and `http://localhost:4200`); a `functions/README.md` for deploying; the
coordinator deploys first with the session key, the workflow thereafter.

**Outcome (2026-10-01, PR #44).** `functions/` is a workspace (ES modules, Node 22): firebase-functions
7.4, firebase-admin 14.5, `@google-cloud/storage` 8.2, the AWS SDK 3.1145, pinned exactly because Cloud
Build installs `functions/package.json` without the lockfile. The API as written, plus: the attempt's
document id, and the `{index}` of its objects, is its folder's name (`0001`), which T3.1 must use;
`session.json` rides with an attempt (a `files[].path`, recorded on that attempt, its object the
session's); each URL binds the content type and the exact size (GCS `x-goog-content-length-range`, R2
`content-length`), so the bucket never holds more than the quota counted; the quota counts every
signature, a file signed again included (`users/{uid}.quota = {day, bytes, files}`, UTC, 6 GB and 1,200
files; a call that does not fit is refused whole, with `resetsAtMs`); the attempt is checked before
anything is signed, and the URLs are signed before the quota is counted, so a bucket that cannot sign
records and counts nothing; `confirmUpload` answers
`{state, confirmed, pending}`. The parameters are in `functions/.env`, committed, because a deploy
without prompts needs a value for each (the CLI does not take the defaults then), and the R2 secrets
are declared only when that file says `r2`, because a declared secret must exist in Secret Manager for
any deploy. The rules keep the quota the functions': readable, never written by the client, and a
record that holds one cannot be deleted. For T3.1: that id, and `upload` written only when the attempt
is created (`{state: 'pending', files: {}}`), never again, or a later `saveAttempt` overwrites the
functions' intent. For T3.3: sign once Firestore has sent the documents (`waitForPendingWrites`), else
`not-found`; `PUT` a `Blob` with exactly the headers returned. The first deploy takes `--force` once,
for Artifact Registry's cleanup policy (`functions/README.md`); the bucket, its CORS and the functions'
account's roles are in `bucket/README.md` and `docs/USER-ACTIONS.md`.

### T3.3 — the upload queue

`packages/upload` (plain TS over `SessionStore`, a `signUpload` port and a `fetch`/`XMLHttpRequest`
port): per attempt, `attempt.json`, the clips and their `frames.json`, plus `session.json` once per
session and again when it changes; two uploads at a time; retries with exponential backoff;
progress per file (`XMLHttpRequest` for upload progress); the queue state in OPFS (`uploads.json`)
so a reload resumes; a "Wi-Fi only" setting on devices that expose `navigator.connection`; after
`confirmUpload`, local clips are deleted by policy: "Keep local copies" on (default on laptops)
or off (default on phones), and in any case oldest uploaded clips first when storage passes 70%.
UI: a queue panel on the Sessions page (pending, uploading with progress, done, failed with
Retry) and a header indicator.

**Outcome (2026-10-02, PR #46).** `packages/upload` is the queue over three ports, tested in Node with
fakes (46 tests): the device (`UploadSource`, whose OPFS implementation reads the session store, the
attempts' files and `uploads.json`, and deletes a clip once its record says so), the cloud
(`UploadCloud`: the index's `upload`, `waitForPendingWrites`, `signUpload`, `confirmUpload`) and the PUT
(`XMLHttpRequest`, for progress), with the clock, storage, network and Web Lock beside them; its rules
are `docs/ARCHITECTURE.md` "Uploads", its state `docs/DATA-MODEL.md` §10. Three refinements of the
contract: `session.json` goes again once it has stayed the same for two minutes (every attempt changes
its summary; each upload of it is a file of the 400-a-day quota), not with every attempt; 408 and 429,
which say to come back, are tried again as a 5xx; a quota pause lasts at least a minute, whatever
`resetsAtMs` says, so that a device whose clock runs ahead does not ask again and again. A reload asks
the index about every attempt `uploads.json` does not show as all done: a page that goes away takes
its last write of the file with it (the e2e met it: the next page, holding the lock, read the file
before the old page's write landed), so the state is written 100 ms after a change and at once on
`pagehide`, and what the index confirmed with the same size is not sent again. `video[].local` (false
once a clip's MP4 left the device) is an optional field of version 2, in both attempt schemas and the
reader; the rules check no field of `video`, so none changed (a test writes such an attempt again over
an upload the functions marked done). In the app, `UploadService` loads the queue from its own lazy
chunk (`upload-runtime-<hash>.js`, 27.2 kB raw, a lazy group of the service worker) once an account is
signed in with uploads on; it injects what the queue needs (`SessionService`, the index, the store)
rather than an `Injector`, which `main` would have had to export, and only the header's indicator, a
nested deferred block that a signed-in account loads, makes it on every page; `main` is byte for byte
the same but for the build's commit and the lazy chunks' hashes (the initial bundle 264.63 kB raw, as
before; the CLI's estimate of its transfer moves by a few tens of bytes with the hashes). `SessionChanges` turns the store's writes into events (after the
index's), `ClipsInFlight` holds an attempt back while the recording has a clip of it to save, and
`SessionService.markClipsGone` saves `local: false` before a clip is deleted. Firebase's chunk gains
`firebase/functions` (646.8 kB raw, 637.3 before). The e2e fake of Firebase plays the two functions
over its index and a bucket that the test runs (a route on the app's own origin keeps each PUT's
bytes, `exposeFunction` lets the fake `confirmUpload` ask for a size); T3.5 replaces it with the
emulators. Open for the manual round (`docs/MANUAL-TESTS.md`, T3.3): GCS's CORS and signatures with
`XMLHttpRequest` on both devices, Wi-Fi only on the ThinkPhone, and the 70% rule on a phone's quota.

### T3.4 — cube MAC addresses synced per user

Issue #21: `users/{uid}/cubes/{name}` mirrors Settings' cube list; union on sign-in, newest
`updatedAt` wins; never in exports or uploads.

**Outcome (2026-10-02, PR #47).** `users/{uid}/cubes/{name}` is `{schema: 1, name, mac, updatedMs,
device}` (§10 of `docs/DATA-MODEL.md`: `schema` beside the contract's fields, as every document
there says its version), with `cloud-cube.schema.json`, `cloudCube`, `isCubeDocumentName` and
`parseCloudCube` in core, and rules that open the cubes to their account alone and hold each
document whole and valid after every write (22 tests in a block of their own). `CubeSyncService`
(`apps/web/src/app/cloud/`), made by the header's controls on every page (the lazy chunk of
`AccountControl`; `main` byte for byte the same but for the build's commit and the lazy chunks'
hashes), merges Settings' list with the account's at each sign-in and each start signed in, then
writes or deletes a document at every change of the list, never awaited. The merge (`cube-merge.ts`,
pure functions): the union by name ignoring case; of two copies the later `updatedMs`, both ways
(equal times: the account's); the deletions carried both ways without tombstones, by what the device
knows the server holds (per account, each document's `updatedMs` as last read from the server or
confirmed, `localStorage` `cubetrace.cubeSync`): an entry missing on one side in a version the
server held was deleted there; a listing from the cache never deletes. Settings' entries have
`updatedMs` (the stored settings are version 2; 0.2.0's entries get the time of their first read,
written back at once; an edit is dated after the copy it replaces, even one from a clock ahead). The
writes on their way are kept per account across a sign-out, as Firestore keeps them; a name that
cannot be a document's id stays on its device. No record holds an address, so neither an export nor
an upload nor the index does (`session-macs.spec.ts`, `cube-macs.spec.ts`). The e2e fake of Firebase
gained a cloud that two browser contexts share, two devices of one account. The production rules
must be deployed for the merge's read to work (until then Settings says the cubes could not be
read); open for the manual round (`docs/MANUAL-TESTS.md`, T3.4): the ThinkPhone's typed address on
the MacBook.

### T3.5 — e2e, docs, `v0.3.0`, manual round 3

Playwright against the Auth and Firestore emulators in CI and a local `PUT` sink for uploads
(`BUCKET_PROVIDER=local` in the emulated function returning URLs to a test server started by the
e2e config); `docs/MANUAL-TESTS.md` "Round 3" (sign in on both devices, record on both, one merged
list, uploads reach R2, `rclone ls` from the training machine); README; CHANGELOG 0.3.0.

**Outcome (2026-10-02, PR #49).** `npm run e2e:cloud` builds the functions and runs Playwright's
project `cloud` inside `firebase emulators:exec --only auth,firestore,functions --project
demo-cubetrace`, in CI after `npm run e2e`; the config has that project, and the bucket sink in
place of the production build, only when `FIREBASE_EMULATOR_HUB` says the emulators run, so
`npm run e2e` keeps its 73 tests, and `firebase.json` names the Auth emulator, which the CLI does
not start otherwise. The app is the dev server's with the real Firebase chunk: in development builds
`ACCOUNT_LOADER` reads `window.cubetraceE2eEmulators`, and `connectFirebase` starts the app under
the emulators' project and connects Authentication (without its banner), Firestore and the functions
to them; Sign in is then `signInWithCredential` with a Google ID token of unsigned claims, which the
Auth emulator's Google provider takes: no window, the provider and the account's name kept, and the
same `sub` the same uid in a second browser context (a custom token, or an email and password, were
the other ways). The functions gained `BUCKET_PROVIDER=local` (`local.ts`): URLs
`http://127.0.0.1:4600/<key>` that carry the type, the exact size and the expiry, with GCS's
headers, and sizes by `HEAD`, every call failing unless `FUNCTIONS_EMULATOR` is `true`;
`functions/.env.demo-cubetrace` gives it to the emulators' project alone, the server's address a
variable rather than a parameter, so that the production `.env` and the deploy's parameters are
unchanged (and `firebase.json` keeps the file out of the deployed source). The sink
(`apps/web/e2e/helpers/bucket-sink.mts`) holds each PUT to what its URL says and answers the
preflights from `bucket/cors.json`; the tests read the emulators through their REST APIs. Three
specs, an account each: the account and `users/{uid}` through the rules; a session recorded with the
fake camera, indexed, its six files in the sink and confirmed, the quota, the Sessions page, the
session's page and the QA view; two browser contexts of one account (the session as "cloud", the
cube's MAC address). The one request off the machine is Firestore's network probe
(`www.google.com/images/cleardot.gif`, after a connection error of its transport), which the
account's flow allows. The cloud project takes 37 to 43 s locally (57 to 62 s with the build and the
emulators) and 45 s in CI (31 s of tests), where the whole job took 7 min 47 s (7 min 52 s before
it); `main` is unchanged but for its stamps, and Firebase's chunk is 3.7 kB larger. Open: the round
(`docs/MANUAL-TESTS.md`, "Round 3"), then the `v0.3.0` release from the GitHub UI; and the daily
quota, 400 files, at most 80 attempts with their clips, below the design's cadence (raised to 6 GB and 1,200 files a day by the coordinator on 2026-10-02)
(`functions/.env`).

### T3.6 — Sign-in in the installed app on Android (issue #50)

The first sign-in from the app installed on the ThinkPhone (Chrome's WebAPK, display mode
`standalone`) ended with "Signing in did not finish: Google sent the page back without an account":
T3.0's redirect, whose outcome comes back through Firebase's helper frame on
`cubetrace-cacd9.firebaseapp.com`, a third party to the app on `shermam.github.io`, which Chrome's
partitioned third-party storage keeps from the app. Contract: one sign-in flow, the popup, in the
installed app too (Chrome opens it there as a Custom Tab over the app, which closes itself when
Google is done); the redirect flow removed from `AuthService`, `AccountBackend`, `firebase-sdk.ts`
and both fakes; a `redirect` value of `cubetrace.account` left by 0.3.0 read as nothing and removed
at start, never an error; in the installed app, a popup blocked or closed before Google is done
says to sign in once in Chrome itself, at the app's address, and to open the installed app again
(Chrome's installed apps share the site's storage with its tabs); the messages in a tab unchanged;
no version bump, no change to the workflow, the Firebase configuration or the dependencies.

**Outcome (2026-10-02, PR #51).** `signInWithPopup` everywhere: `SignInFlow`, `signInFlow()`, the
redirect branches of `signIn()` and `resume()`, `RedirectLostError` and the `redirect` value of
`cubetrace.account` are gone, with `signInWithRedirect` and `redirectResult` from `AccountBackend`,
`firebase-sdk.ts` (which keeps `browserPopupRedirectResolver`, passed per call so that a remembered
start opens no iframe) and both fakes; `installedApp()` (display mode `standalone`) is what is left
of the choice, and `AuthService` hands it to `authErrorMessage` as an `AuthErrorContext`, so that
`auth/popup-blocked`, `auth/popup-closed-by-user` and `auth/cancelled-popup-request` say, in the
installed app alone, "Google's window did not finish signing in from the installed app. Open the
app's address in Chrome itself and sign in there once: the installed app shares its storage with
Chrome, so that signs it in too. Then open the installed app again." Why the popup should work where
the redirect did not: its outcome goes from Google's window to the app's by messages, not through
the helper frame's storage, and the owner's laptop, the same Chrome with the same partitioning,
signs in with it already. Why the helper on the app's own domain (Firebase's other options: the
app's domain as `authDomain`, a reverse proxy of `/__/auth/`, the helper's files served with the
app) is not the fix here: each needs the app's host to serve or proxy those paths, which GitHub
Pages cannot. In `auth-service.spec.ts`, six tests in place of the three redirect ones (the
installed app on Android signs in with the popup; a stale `redirect` forgotten at start, signed out,
nothing said, Firebase not loaded; the three codes' installed-app message, and a Chrome tab's
sign-in reaching the installed app's next start; the other messages unchanged there) and two in
place of five for `installedApp()` (the user agent no longer matters); the e2e fakes lost their
redirect members and no end-to-end test changed. Left for the owner on the ThinkPhone, after the
deploy: Sign in from the installed app, the Custom Tab, and whether the app comes back signed in
(`docs/MANUAL-TESTS.md`, round 3); if the Custom Tab does not come back signed in either, plan B is
Google Identity Services giving an ID token to `signInWithCredential`, without Firebase's helper at
all, which needs the app's origin among the OAuth client's authorized JavaScript origins in the
Google Cloud console.

### T3.7 — the cube's whole record: `gyro.json` per attempt, move counters, resyncs, battery, the app's build in every file

The owner downloaded an attempt's files and found no gyroscope data, and no app version or commit
in them: the driver decoded the cube's gyro packets and the app used them for the pickup event
only, and `attempt.json` and the frames files named no build, although a session can outlive an
update. Contract: everything the cube provides is kept now, to be trimmed later if useless, and
every file says which build wrote it, so that the data of a buggy or an older version can be
excluded or repaired later. (1) `gyro.json`, one per attempt, next to `attempt.json` (schema 1:
`t0HostMs`, `dtMs` in the frames files' convention, `q` flat to 5 decimals, `v` the Gen2 velocity's
raw integers or null, `truncatedStart`), the window from 2 s before `scrambleStart` to 1 s after the
end, from a ring buffer of the connection's gyro events in typed arrays sized by time (the last 10
minutes), written once per attempt when the record is written after its end margin, with or without
a camera; no file for a cube without a gyro or an attempt without samples; the pickup detection as it
was; `CubeGyroEvent` gains `v`. (2) `attempt.json` (schema 2, the new fields optional): `app`,
`gyro` (the file's summary or null), `resyncs` (the states adopted after moves went unseen), each
move's `serial` and `packetLast`; the frames files gain `app`. (3) `session.json`:
`cube.productDate`, `battery` (every report, consecutive equal levels coalesced). (4) The cloud: the
index copies the new fields; the rules, the cloud schemas and `cloud.ts` follow. (5) The upload:
`gyro.json` the attempt's sixth file, in the functions' allow-list, counted by the quota, kept on the
device when the clips go; the clip viewer's Download includes it; the QA view counts the attempts
with one and says their median rate. (6) The fake cube gains a gyroscope option for the e2e suite
and the demo. (7) The docs. (8) Nothing on the per-event path allocates or stringifies. (9) No
version bump, no workflow change, no new dependency.

**Outcome (2026-10-02, PR #52).** As contracted, with these choices. The ring buffer
(`GyroBuffer`, `packages/core/src/gyro.ts`) is the page's rather than a connection's: the host
clock runs on across the cube's reconnections, so an attempt that spans one keeps its samples from
before it (a gap in `dtMs`), and nothing of another cube can reach a window, since a different cube
starts a new session seconds later; its capacity is 10 minutes at 100 Hz (60,000 samples, 1.6 MB of
typed arrays), evicted by time as well, so a slower cube keeps 10 minutes too. The file is written
by `SessionService` 1 s + 250 ms after the end (`GYRO_TAIL_MS` + `GYRO_SETTLE_MS`, the latter the
time the recording gives the encoder), through a `write` on `ATTEMPT_FILES` over the storage
package's new `writeAttemptFile` (one step, as the records), then `attachGyro` saves the record
with `gyro`; `ClipsInFlight` holds the attempt for the upload meanwhile, so the record goes once;
a failure is noted (`gyro failed: attempt <i>: …`) and the record keeps `gyro` null. A window older
than the buffer begins at its oldest sample with `truncatedStart` (the first attempt of a page whose
cube connected a moment before its scramble). `v` is null when no sample of the window has a
velocity (a Gen3 cube has no gyro at all; the Gen2 and Gen4 cubes always send one). `resyncs[].state`
is the attempt's state when the report came, during which the moves went unseen. The battery event
gained its host time; a session begins with the connection's latest report, and the report that
arrives right after the hardware event that began a session saves it once more. The frames file's
`app` travels with the clip's request (`SaveClipParams.app`) through the capture worker to the clip
worker, so the muxer and its tests are unchanged. The rules check the new fields' shape where a
document has them (the catch-up writes older records without them). The e2e: `?gyro=1` gives the
demo cube a gyroscope (a 30°/s turn about its white axis while a replay turns, at 50 Hz, velocity
`[0, 0, 2]`); one new recording test checks the file's span, the record, the download of six files and
the export, with the camera off and on; the cloud e2e now records with the gyro on and sees the sixth
file reach the sink (seven signatures with `session.json`). Size: about 46 bytes a sample, 92 KiB for
a 20 s solve at 50 Hz (2,049 samples over a 41 s window) and 183 KiB at 100 Hz. `main` is unchanged
in size (264.63 kB raw initial). Left for the owner: the gyro rate of each cube from the first capture
(`docs/DEVICES.md`), and the item of `docs/MANUAL-TESTS.md` "After T3.7".

### T3.9 — diagnostics events in the account: evidence for the manual rounds without the owner writing it up, and a report script for the coordinator

`docs/MANUAL-TESTS.md` asks the owner to go through checklists on each device and write the results
into issues; the owner has no time for that and uses the app daily (130 to 150 attempts a day on a
laptop and an Android phone, signed in). Contract: (1) events `users/{uid}/events/{eventId}`
(schema 1; `tsMs`, `kind` ≤ 64, `app`, `device` {label, platform, installed}, `session` and
`attempt` when they belong to one, `data` of at most 32 facts, texts ≤ 500 characters, one level of
nesting; never a MAC address, an email, a file's contents, a user agent or another uid), created by
the client in batches, never updated or deleted (rules, tests, a JSON Schema and a parser in core);
(2) a `DiagnosticsService` with `record(kind, data, scope?)`, cheap, never throwing, batching every
5 s, at 20, and when the page hides or goes away, Firestore's cache carrying the batch offline; only
signed in and with the setting on, the events raised signed out kept in a ring of the last 500 and
written at a sign-in during the page's life; a cap of 2,000 a local day (5,000 since T4.2a), then
`error.*` alone;
Settings → Account → Diagnostics, on by default, off after one last `settings.changed`; (3) a
catalogue derived from the checklists, each item mapped to the kinds that are its evidence, in
`docs/DIAGNOSTICS.md`; (4) a Diagnostics section of the QA view over the last 500 events; (5)
`round-report`, for the coordinator, reading every account's events with a key named by
`GOOGLE_APPLICATION_CREDENTIALS` and printing the counts per device and day, the checklists with
✅ ⬜ ❗ and the facts, and the last 20 failures, its table logic unit-tested over a fixture; (6)
tests for all of it, one end-to-end flow with the fake account and the events seen by the cloud
project; (7) the docs; (8) the costs measured; (9) no version bump, no workflow change, no new
runtime dependency.

**Outcome (2026-10-02).** As contracted, with these choices. `DiagnosticsService` is a sink the
services write into, with no dependency on them (no cycle): `AuthService` hands it the account
(`attach`) and records the sign-ins; `SessionService` keeps the session and attempt under way on it,
and records `attempt.done` only once the attempt's clips and gyro file are in (`ClipsInFlight`, at
most 15 s), so that one event counts them; `CubeService` records how the address came, never which,
and a failure's kind, never its message (which may name the address typed); `UploadService` diffs
the queue's views into `upload.state` once per state reached; the service itself watches the settings the
checklists name, the wake lock, the storage's persistence and the network, and records the pages
from the router (injected optionally, so the services' unit tests need none). `cloudEvent` in core
sanitizes every event (a list reads as one text) and scrubs MAC addresses and emails out of every
text, which the end-to-end flow checks on a run's events. The rules check the id's shape too. The
catalogue has 35 kinds; the checklists' 110 items map to them in `docs/DIAGNOSTICS.md`, whose table
the report's own list generates and the report's test holds to the doc, and every kind named to the
shape core asks (the type of `record`'s kind asks for the dot too): 92 items have an event as
evidence, 18 have none (the layouts, the colours, the camera's controls, the net, the lab, signed-out
states, the files searched for an address) and stay the owner's with the round, and 58 of the 92
keep something for the owner's eyes beside their evidence. The script lives under `functions/scripts/`
(firebase-admin is the functions' dependency; the deploy ignores the folder), runs on Node 22 as it
is, reads each account's events in turn rather than a collection group (no index to deploy), and
names an account by its uid's first characters. Measured in the end-to-end flows (annotated
`events per attempt`): 3 events per attempt without uploads (`attempt.done` and two `clip.saved`),
6 with them (three `upload.state`); the demo flow's steady-state attempt shows 7, four of them the
demo cube's reconnection at each replay, which a real cube does not do. So about 1,000 a day at
150 attempts, under the cap and far under Firestore's 20,000 free writes.
Found on the way: a batch flushed at `pagehide` is not sure to reach the SDK's cache when the page
unloads at once (a reload, a closed tab), so the last seconds of events before one can be lost
(`docs/DIAGNOSTICS.md`; the cloud e2e awaits the attempt's events on the timer page for that reason);
and the kind `download` had no dot, so `cloudEvent` refused it in silence until the type of
`record`'s kind asked for one (it is `files.downloaded`). The QA view reads the events beside the
index (one more read). The initial bundle is 264.57 kB raw
against `main`'s 264.63 (its transfer estimate within a few tens of bytes of 72.6 kB, as before):
the same code but for the minifier's names; the writer rides in the chunk of `SettingsService` and
the services, which every page loads
right after the first render, 68.7 kB raw against 57.7 (21.3 kB transferred against 18.2), and the
QA page grows by its section, 16.2 kB raw against 9.5.

### T3.8 — `web`: a 3D cube in the clip viewer that follows the video: its orientation from `gyro.json`, its turns from the moves, the camera's lag applied

Since T3.7 each attempt of a cube with a gyroscope has a `gyro.json` beside its clips. The owner
wants to see, in the clip viewer, a 3D cube beside the video that tilts and rotates as the real one
did and turns with the moves, in time with the picture; no live 3D cube on the Timer page (the
solver watches the real cube, and WebGL would compete with the capture pipeline). Contract: (1)
cubing.js's `<twisty-player>` in the viewer's body beside the video, 3D, no control panel, no drag
input, transparent background, hint facelets off, from the scramble view's lazy chunk
(`TWISTY_LOADER`), as tall as the video on a laptop and under it on a phone; shown whenever a local
clip plays, and when the attempt has no gyro file the cube still turns with the moves and a line
says the orientation is not recorded. (2) Time: the video's `t` shows the world at host time
`firstFrameHostMs + t·1000 − lag`, `lag` the clip's `syncResidualMs` (0 when null); the cube's state
then is the record's moves at or before it on the segment's starting state (the scramble as the
setup alg for the solve clip, solved for the scramble clip, a mis-scramble's corrections included);
its orientation the gyro sample then (slerp between neighbours; the first or last sample beyond the
span; nothing before a truncated file's first sample); the moves list applies the same lag. (3)
Following: every frame while it plays (`requestVideoFrameCallback`, else `requestAnimationFrame`) and
on `seeked`, `timeupdate` and pause; the next move added with `experimentalAddMove` so that it
animates, at a tempo that completes a turn in about 100 ms; after a seek, or when more than one move
passed since the last frame, the state rebuilt without animation; the orientation set on the
puzzle's `Object3D` through `experimentalCurrentThreeJSPuzzleObject()` and rendered through the
vantages, only when it changed; nothing while the dialog is closed, everything released when it
closes. (4) Frames: the cube's +X red, +Y blue, +Z white; cubing.js's +X R, +Y U, +Z F; `(x, y, z) →
(x, z, −y)`, a rotation of −90° about X, `q → r·q·r⁻¹`, in a pure module with the slerp (shorter
arc), the interpolation (binary search) and the reference; by default relative to the clip's first
sample (`conj(q_ref)·q`), "Re-zero" takes the current time, "Raw" shows the samples as they are; a
manual item ("After T3.8") checks the mapping on a real recording, the mapping in one constant. (5)
`gyro.json` read through `ATTEMPT_FILES` and `parseGyro`, failures shown in one line. (6) Tests: unit
for the pure module, the time mapping with and without lag, the interpolation, the moves-so-far and
the rebuild-versus-animate decision; component tests of the viewer with `TWISTY_LOADER` replaced;
one end-to-end flow with `?gyro=1` and the camera on, watching the puzzle object's quaternion and
the highlighted move while a clip plays, and the line of a clip without a gyro file. (7) Docs. (8)
The lazy chunk's size before and after, and the per-frame cost. (9) Nothing else: no version bump, no
workflow change, no new dependency.

**Outcome (2026-10-02).** As contracted, with these choices. The maths live in `packages/core`
(`orientation.ts`: a `[x, y, z, w]` tuple type, `multiply`, `conjugate`,
`slerp` along the shorter arc with a linear fallback for near-equal orientations, `orientationAt`
over a `GyroTrack` whose sample times are the file's intervals summed in tenths of a millisecond,
`referenceAt`, `shownOrientation`, `toPlayerFrame` with the constant `CUBE_TO_PLAYER = (−√½, 0, 0,
√½)`, and `cubeStep`; `clip.ts`: a clip's time on the host clock with the camera's lag, `clipHostMs`
and `clipSeconds`), so that the end-to-end flow computes from the gyro file the app wrote what the
viewer must show, and the player's driving in `clip-cube.ts` (`ClipCube` over a `CubePlayer`
interface of the six members used: `alg`, `experimentalSetupAlg`, `timestamp`,
`experimentalAddMove`, `experimentalCurrentThreeJSPuzzleObject`, `experimentalCurrentVantages`,
which the compiler checks against cubing.js's `TwistyPlayer` in the spec), so that the viewer's tests
run on a fake `<twisty-player>` defined in jsdom and never load cubing.js. The player's alg is the
moves shown so far and its setup the segment's start: a move on is `experimentalAddMove` (no
cancellation, so the alg stays the record's moves, one per turn), whose catch-up animation cubing.js
runs over 500 ms divided by `tempoScale`, set to 5; a rebuild sets `alg` to the moves up to the time
and `timestamp` to `end`. The orientation compares as `1 − |a·b| < 1e-9` (q and −q alike, a hundredth
of a degree) before a render. The reference is the sample at the host time of the clip's first frame
(the lag applied), or the file's first sample when the clip begins before a truncated file; before
a truncated file's first sample the cube is shown upright and the line says from when the
orientation is recorded. Sizing is by CSS alone: on a laptop the body's columns are the video, the
cube and the 9rem moves list, the cube's column the share `height / (width + height)` of the clip's
frames of what the video and the cube have (`--cube-share`), which makes the square as tall as the
16:9 picture; on a phone the cube is 12rem under the video. `session-page.spec.ts` now replaces
`TWISTY_LOADER` too, since the viewer would load cubing.js in jsdom. The known limitation of round 2
("the highlighted move can lead the picture by the sync check's lag") is closed. Found on the way:
the demo's gyroscope starts over at each replay (`replayDemo` connects a new fake cube, its angle
from 0) while the page's gyro buffer keeps the previous cube's samples, so a demo attempt's file
begins with the previous cube's orientation and jumps to the new one's: the viewer's reference is
then the previous cube's, and the solve's turn runs from about 37° away back towards it, which an
early version of the end-to-end check, polling the quaternion while the video played, caught only
when a poll fell in that second (it failed under the full suite's load); the check now seeks to
the solve's middle, plays to the end and seeks back, and compares the quaternion, the alg and the
highlighted move with what core computes from the file at those moments. Sizes
(`ng build`, against `main` at 4be2a6d): the initial bundle is unchanged (264.57 kB raw); the
viewer's lazy chunk (`clip-viewer-<hash>.js`, the pages' `@defer`) is 18.5 kB raw, 6.4 kB gzipped,
against 11.4 and 4.2 (the cube's driving, the controls and the styles); the chunk of core and the
services, which every page loads after its first render, is 71.1 kB raw against 68.7 (the CLI's
transfer estimate 22.1 kB against 21.2: the orientation maths, the clip's time mapping and
`parseGyro`'s reader); the scramble view's chunk (`cubing/twisty`, 116.5 kB raw, 32.8 kB gzipped) is
unchanged and shared, `TWISTY_LOADER` now in a module of its own (`twisty-loader.ts`, a 163-byte
chunk; the Timer page's chunk is 31.2 kB as before), so that the viewer does not pull the scramble
view in; cubing.js's 3D code, `twisty-dynamic-3d` (509.2 kB raw, 131.9 kB gzipped; the CLI's estimate
108.9 kB), was already emitted and prefetched by the service worker and is now loaded, by cubing.js
itself, the first time a clip is opened; all the scripts together 3,540.7 kB raw against 3,531.1
(1,010.5 kB gzipped against 1,007.1). Per frame: one scan
of the segment's moves (at most a few hundred), one binary search over the samples, one slerp, one
`quaternion.set` and one `scheduleRender` when the orientation changed, plus cubing.js's own render
of a move in progress. Left for the owner: the frame mapping on a real recording
(`docs/MANUAL-TESTS.md`, "After T3.8"), since the driver's documentation of the gyro's axes is all
it rests on. The owner's first look at a real clip (issue #55, 2026-10-02, a screen capture) liked
the cube but found its tilt not matching the hands' exactly, which two things in the viewer kept
from a fair comparison — cubing.js's camera looks at the puzzle from above and to the right by
default, so an upright cube already looked tilted, and the reference is the clip's first frame,
where the cube is held at any angle — and asked for the cube under the video and for controls of the
view; T3.10 below answers with the straight-on view, the presets, the drag and the mirror, kept per
camera.

### T3.10 — `web`, `core`, `firebase`: the clip viewer's cube under the video, seen straight on, with viewpoint presets, drag, a mirror switch and the choice saved per camera (issue #55)

The owner's first look at the 3D cube on a real clip (issue #55) asked for three things: the cube
under the video, not beside it; a view from which its tilt can be compared with the hands' (the
default view of cubing.js looks from above and to the right, and the reference frame is wherever the
cube was held at the clip's first frame); and controls to set the view by hand, since cameras in
other places are coming (a phone behind the cube while the laptop films from the front), so that the
face a video shows and the side a tilt goes differ per camera. The frame mapping (`CUBE_TO_PLAYER`,
`(x, y, z) → (x, z, −y)`, the orientation relative to a reference as `conj(ref)·q`) matches the
driver author's own three.js sample (`new THREE.Quaternion(qx, qz, -qy, qw)`, premultiplied by the
conjugate of the first sample), so it stays the default. Contract: (1) layout: the cube under the
video, as wide as it and about half its height on a laptop (the dialog `min(56rem, calc(100vw −
2·gutter))` wide, the moves beside the player's column as before; on a phone the video, the cube,
the moves), its controls under it in one or two rows, the segment buttons above the video. (2) A
straight-on view by default: cubing.js's camera latitude 0 and longitude 0, so that "upright" is
drawn upright and a tilt to the right shows to the right. (3) Presets and drag: "Turn ◀ / ▶" (90° of
longitude), "Tilt ▲ / ▼" (90° of latitude, within what the camera allows), "Behind" (longitude 180°),
"Reset view" (0, 0), and a drag with the mouse or a finger through cubing.js's own drag input (a
click adds no move), the orbit read back after a drag so that it can be saved. (4) Mirror: a select
under the cube, none | left–right | up–down | front–back | all, applied to the orientation shown
(`orientation.ts`, pure, tested): a reflection across a plane turns a rotation about an axis `n` by
`θ` into one about the reflected axis by `−θ`, so `(x, y, z, w)` becomes `(x, −y, −z, w)` across the
plane normal to X, `(−x, y, −z, w)` for Y, `(−x, −y, z, w)` for Z, and the conjugate for all three,
applied to the relative orientation in cubing.js's axes. (5) Saved per camera label (the clip's
`camera`): in `SettingsService` (`localStorage`, a map by label) and, signed in, as a `viewer` map
on `users/{uid}` (`{[label]: {latitude, longitude, mirror}}`, `docs/DATA-MODEL.md` §10, the
record's schema, the rules' allow-list and a shape check with tests), written with a merge when the
user changes it, read once at sign-in (`AccountBackend` gains a read of the record) and merged with
the device's (the account's wins for a label the device has not set); "Re-zero" and "Raw" per clip,
not saved; a clip of a camera with no saved choice uses the defaults. (6) One line of help under the
controls. (7) Tests: the mirrors, the per-label merge, the record's `viewer` (parse, schema, rules),
the viewer's controls, and T3.8's component and end-to-end tests updated for the layout, with the
saved viewpoint restored on a second open. (8) Docs. (9) Nothing else: no version bump, no workflow
change, no new dependency, no live 3D cube on the Timer page, the frame-mapping constant unchanged.

**Outcome (2026-10-02).** As contracted, with these choices. The player's camera: the attributes
`camera-latitude="0"`, `camera-longitude="0"`, `camera-latitude-limit="90"` and
`camera-distance="5"` give the first render the straight-on view (cubing.js's defaults are 35° and
30°, its latitude limit 35°, its distance 6; at 5 the cube is a fifth larger and its space diagonal,
0.87 from the centre, still fits the 20° of vertical field, 0.88 at that distance, so no tilt clips a
corner); every later view is one request of the model,
`experimentalModel.twistySceneModel.orbitCoordinatesRequest.set({latitude, longitude})`, both
angles at once, since the two setters would make the model report an intermediate orbit; and the
orbit is read back through `orbitCoordinates.addFreshListener`, which reports once at first and
then at each change, the drags and their inertia included. `ClipCube` keeps the orbit reported, the
orbit requested and whether the model has echoed it: a report before the echo (the model's own
default orbit, racing the first request) is not a drag, the echo opens the gate, and what follows is
the user's; a view is not requested when the camera is within a tenth of a degree of it (the orbit a
drag leaves is saved rounded to a tenth, and asking for it again would move nothing), and the
presets build on `target`, the request on its way when there is one, so that two quick clicks add up.
cubing.js keeps the longitude in (−180, 180], as the choice does, so "Behind" reads 180 on both
sides, and `sameOrbit` takes −180 and 180 for one longitude all the same. The mirror is applied after the frame change, in cubing.js's axes (reflecting the relative
orientation before the frame change across the corresponding plane of the cube's frame gives the
same, which a test shows). The choice is normalized (tenths of a degree) and compared by what it
shows; the defaults for a camera without an entry are never stored (so a drag back to the front, or
Reset view on a fresh camera, leaves nothing), while Reset view on a camera with an entry keeps the
defaults in it; at most 8 cameras, the oldest dropped first. The rules check each entry of `viewer`
by its place in the map's list of values (the rules language cannot loop): 16 entries exceeded the
engine's budget of 1,000 expressions per request in the emulator (both the create and the update
statements are evaluated), 8 fit with room, so the cap is 8 in the rules, the schema and the device;
Firestore itself refuses an empty label before the rules see it. The sync (`ViewerSyncService`,
made by the header's controls as the cube sync is): the record read once per sign-in or start signed
in, the merge as contracted, then the account written the device's choices that differ from or are
missing in it, and from then on each change a second after the last (a drag is one write), the
cameras changed in one merge, against what the account is known to hold; a write lost with the page
is made up by the next start's merge; nothing is written at sign-in when the device has no choice, so
the account's record stays exactly the sign-in's (the cloud end-to-end test of T3.5 still holds). The
drag's `touch-action: none` keeps a finger on the cube from scrolling the dialog. A slice move (M, S,
E) is a check of the orientation (the owner's second look at the capture): the cube reports a slice as
two opposite outer-layer turns relative to its core (`docs/DATA-MODEL.md` §2) while the core itself
rotates with the middle layer, which the gyro records, so that shown together the two turns and the
core's rotation reproduce the middle layer turning in space; outer layers that seem to turn mean the
orientation shown is off (or lags the turns' animation), which the "After T3.10" item says. Sizes
(`ng build`, against `main` at e6c9942): the initial bundle is unchanged (264.57 kB raw, `main`
261.5 kB byte for byte the same but for the lazy chunks' hashes); the viewer's lazy chunk
(`clip-viewer-<hash>.js`) is 23.7 kB raw, 7.8 kB gzipped, against 18.5 and 6.4 (the controls, the
orbit's driving and the styles); the header's controls chunk, which every page loads after its first
render, 5.7 kB raw, 2.4 kB gzipped, against 2.7 and 1.2 (`ViewerSyncService`); the chunk of core and
the services 73.3 kB raw, 25.1 kB gzipped, against 71.1 and 24.4 (the mirrors, the choice's model
and Settings' map); the Settings page's chunk unchanged; all the scripts together 3,551.2 kB raw
against 3,540.7 (1,018.0 kB gzipped against 1,014.7). Per frame nothing was added to T3.8's loop but
the mirror's four sign changes; a drag costs, per report, a settings write (one JSON of a few
kilobytes in `localStorage`) and, signed in, nothing until a second after the last one.
Found on the way: the fake of the player's model first kept the longitude in [−180, 180), as
cubing.js's `modIntoRange(v, 180, −180)` reads at a glance, and the real player, in the end-to-end
run, reported a view from behind as 180: the fake now does as the player does, and the orbit's
comparison took ±180 for one longitude from the start, so nothing in the viewer depended on it; the
clip viewer's spec, the sync's and the settings' each caught a test written against a stale
assumption (the lag of the fake clip in an expected angle, two preset clicks before the model's
report, the defaults rule); the component's dialog scrolls on a short laptop screen (a
16:9 video at the column's width plus half of it again exceed 790 px of viewport), which the video's
and the cube's maximum heights limit. Left for the owner: the calibration on a real recording
(`docs/MANUAL-TESTS.md`, "After T3.10"), the drag with a finger on the ThinkPhone, and whether the
straight-on view and a mirror make the tilt match; a mapping that no mirror fixes is still
`CUBE_TO_PLAYER` alone.

## Phase 4 task board — remote cameras

**What phase 4 delivers.** The desk rig: the laptop hosts the session (the cube, the timer, the
attempt's assembly, the upload) while one or two phones film it from other angles, each phone
recording its own camera at full quality and handing the host two clips per attempt, so that an
attempt's folder holds `laptop.solve.mp4`, `phone-rear.solve.mp4`, their scramble clips and frames
files, all on the host clock, uploaded as today. The private design's §3, §4, §6 and §7 are the
reference; the decisions below are its decisions made concrete against the code as it is after
phase 3 (T2.0–T2.14, T3.0–T3.10).

**Decisions.**

- **Same app, two roles.** The device that opens a session is the *host*; a phone that joins it is a
  *camera device*: the same build, on a page of its own (`/camera`), running the capture pipeline
  of phase 2 (`packages/capture`: WebCodecs in a worker, the ring buffer, the cuts, the MP4s) and
  nothing of the timer. Both devices are signed in to the same account (phase 3): the pairing's
  documents live under the account's own data, and the rules let no one else read or write them.
  A LAN-only pairing without the account is v2 (design §13.13).
- **Stream for control, record locally for data** (design §4). The connection carries the clock
  pings, the cut commands, the camera's state, a preview the host can frame by, and finally the
  finished clip files, over one reliable ordered data channel; a low-bitrate video track for the
  live preview comes in T4.3 and is never data. Nothing is transcoded on the host.
- **Transport and signaling.** `RTCPeerConnection` with Google's public STUN server and no TURN:
  the home Wi-Fi connects the two directly, a guest or office network with client isolation does
  not, and the office rig stays the laptop's own webcam (design §4). Signaling is the FirebaseRTC
  pattern on the modular SDK: `sessions/{id}/peers/{peerId}` holds the offer and the answer, with
  `callerCandidates` and `calleeCandidates` under it; owner-only rules with shape checks; the host
  deletes a peer's documents when its connection ends or its call is refused (the hour's cleanup of
this design was not built: follow-up (p)). The QR the host shows is the app's URL
  with the session id and a one-time pairing token (`/camera?session=<id>&token=<t>`; the token is
  also typed by hand); the host accepts the first peer that presents it and refuses the token again.
- **Time.** The dataset stays on the host clock. The phone keeps its own (`performance.timeOrigin +
  performance.now()`); the host measures the offset over the data channel (the host sends `t1`, the
  phone answers with `t1, t2, t3`, the host receives at `t4`; the offset from the samples of least
  round trip, a linear drift fit over the session: design §6), converts the phone's frame times to
  the host clock when it stores a clip (`t0HostMs` converted, the phone's own `t0RemoteMs` kept
  beside it in the frames file), and records the fit in `session.json` as
  `clock.cameras[label].remote = {offsetMs, driftPpm, rttMs, samples, residualP95Ms}`. The
  clapperboard sync check (T2.8, T2.11) then measures the phone camera's own lag, as it does for the
  laptop's, and `syncResidualMs` means the same thing for every clip.
- **Cuts and transfer.** The host decides the windows (the margins of T2.4 and T2.9) and sends each
  `cut` in the phone's clock at the moment it cuts its own camera (`milestones$`: `armed`, `ended`,
  `dropped`); the phone cuts from its ring buffer, muxes, stages the MP4 and the frames file in its
  OPFS, and sends them in messages of 16–64 KB paced by `bufferedAmountLowThreshold`, resumable by
  offset after a reconnection, acknowledged by the host, then deleted on the phone. The host writes
  them into the attempt's folder under the camera's label, attaches them to the record
  (`attachClip`), and the upload queue sends them with the attempt (`ClipsInFlight` holds the attempt
  until the remote clips are in, up to a limit; a clip that comes later is uploaded as an addition).
- **Labels and records.** A remote camera is a camera of the session like any other
  (`session.cameras[]`, `labelFor`: `phone-rear`, `phone-front`, a second phone `phone-rear-2`), with
  a `remote` field naming the device (its host label and platform); its clips are `video[]` entries
  with the same fields, their `camera` the label; a sync check's result is `clock.cameras[label]` as
  today. Schemas stay at version 2 with the new fields optional, like T3.7's.
- **The host arms as today.** Remote cameras are additive: an attempt never waits for a phone to
  be framed, synced or connected; what a phone misses is a missing clip, noted in the session's
  notes, never a lost attempt.
- **Tests without hardware.** `packages/rtc` keeps the transport and the signaling behind
  interfaces with in-memory fakes, so that the unit tests and the fast end-to-end suite run
  without WebRTC; the end-to-end suite pairs two pages of one browser through a fake signaling on
  a `BroadcastChannel` and the real `RTCPeerConnection` on the loopback interface; the cloud suite
  signals through the Firestore emulator.
- **Decisions of earlier phases that hold:** the bucket provider is a configuration; audio is
  recorded by default, on the phones too; the `cubing.js`, mediabunny and Firebase choices stand.

| Id | Task | Depends on | Status |
|---|---|---|---|
| T4.0 | `rtc`: the data-channel protocol, chunked transfer with backpressure and resume, the clock sync maths, Firestore signaling with rules and the pairing token, in-memory fakes | T3.5 | ✅ #58 (2026-10-03) |
| T4.1 | `web`: the Camera page (join by QR or token, preview, framing, sharpness, state) and the host's Cameras panel (Add camera, the list, thumbnails); the connection's lifecycle; the clock sync running; the camera registered in the session | T4.0 | ✅ #59 (2026-10-03) |
| T4.2 | `web`, `capture`, `upload`: remote cuts and clip transfer into the attempt's folder and record; the upload of remote clips, late clips as additions; diagnostics events | T4.1 | ✅ #62 (2026-10-04) |
| T4.2a | `upload`, `web`: deleting an uploaded clip leaves its record as uploaded (no `attempt.json` re-signed; `local` from the folder); the diagnostics daily cap 5,000; the clock record's effect on `session.json` measured | T4.2 | ✅ #63 (2026-10-04) |
| T4.2b | `core`, `rtc`, `web`: the clock fit keeps its ten least round trips (two-minute window, 5 ms spread, a clock-jump check), 500 ms pings until converged, `rtc.clock` with the link's distribution; the first call retries, the host's hello second (a lost-hello bug); the leave at New session held for the last clips (15 s) | T4.2a | ✅ #64 (2026-10-04) |
| T4.3 | `web`, `capture`: the sync check on a remote camera; frame times converted with the drift fit; the live preview track; measurements in `docs/DEVICES.md` | T4.2 | ✅ #65 (2026-10-04) |
| T4.4 | the desk rig: docs, "After T4" items, the round report's checklist, `0.4.0` | T4.3 | ✅ #66 (2026-10-04) |

Waves: T4.0 → T4.1 → T4.2 → T4.3 → T4.4, one agent at a time.

### T4.0 — `rtc`: protocol, transfer, clock sync, signaling

**Goal.** Everything of the connection that needs no browser: a new workspace package
`packages/rtc` with the typed messages of the data channel, the chunked file transfer, the clock
sync maths, the signaling over Firestore, and the fakes the tests of T4.1–T4.3 drive.

**Scope.** `packages/rtc/src/`: `protocol.ts` (the messages, versioned: `hello` with the device's
host label, platform, build and camera capabilities; `ping`/`pong` with `t1, t2, t3`; `state`
(the camera's framing, sharpness, recording, battery and thermal hints, pending clips); `thumbnail`
(a JPEG of at most 320 px, every 2 s); `cut` (attempt, segment, from and to in the phone's clock,
the window's reason) and `cut-done`/`cut-failed`; `file-begin` (name, bytes, kind), `file-chunk`
(offset, bytes), `file-ack` (offset), `file-done`, `file-resume` (name, offset); `leave`), encoded
as JSON control frames and binary chunk frames; `transfer.ts` (the sender paced by
`bufferedAmountLowThreshold`, 16–64 KB chunks, resume from the last acknowledged offset, the
receiver assembling into a writable, integrity by length and a rolling checksum); `clock.ts` in
`packages/core` (`RemoteClockFit`: the offset from the least-round-trip samples of a sliding
window, a linear drift fit once the span allows, `toHostMs(remoteMs)`, `toRemoteMs(hostMs)`, the
fit's record for `clock.cameras[label].remote`, converged when the offset's spread is under 3 ms
over ten samples); `signaling.ts` (the `Signaling` interface: create an offer document, answer,
exchange candidates, close; `FirestoreSignaling` on the account backend, `MemorySignaling` for the
tests); `transport.ts` (the `Transport` interface over a data channel: send a frame, receive
frames, `bufferedAmount` and its low event, close; `MemoryTransport`, a pair joined in memory with
an optional delay and loss for the tests; `WebRtcTransport` on `RTCPeerConnection`, with ICE
restart on failure and the public STUN server); the pairing token (`pairing.ts`: 8 base32
characters, the URL for the QR, parse). Firestore: `sessions/{id}/peers/{peerId}` with `offer`,
`answer`, `callerCandidates/{id}`, `calleeCandidates/{id}`, the token's hash in the session's
`pairing` field written by the host; rules: the owner only, shapes checked, no reads by others;
tests in `firebase/rules.test.ts`. `AccountBackend` gains the few calls the signaling needs
(write and watch a peer document and its candidate collections), implemented in `firebase-sdk.ts`
and both fakes. Docs: `docs/DATA-MODEL.md` §6 (`clock.cameras[label].remote`, `cameras[].remote`),
§10 (the peer documents), a new `docs/RTC.md` (the protocol, the transfer, the clock sync, the
failure modes), `docs/ARCHITECTURE.md` (the package), `docs/TOOLCHAIN.md`.

**Acceptance.** Unit tests: the protocol's encoding both ways; the transfer of a 40 MB blob over
a `MemoryTransport` with a 200 ms delay and 1% loss in under what the pacing allows, resumed after a
cut in the middle, the checksum refusing a corrupted chunk; the clock fit's offset within 1 ms of a
simulated truth under 5–40 ms round trips with jitter, the drift fit within 10 ppm over a simulated
hour, convergence declared and withdrawn correctly; the signaling's offer–answer–candidates
sequence over `MemorySignaling`; the rules accepting the owner's documents and refusing everyone
else's and every wrong shape. No change to the app's pages; the bundle's initial size unchanged.

**Outcome (2026-10-03).** As contracted, with these choices. The protocol (`docs/RTC.md` §1) gained
`file-abort`, so that either side can give a file up with a reason (the sender after three refused
checksums, the receiver for a chunk that leaves a gap or a store with no room); the file messages
carry an `id` the sender numbers in `file-begin` beside the file's `name`, and the binary chunk
header is the id and the offset (13 bytes); `file-ack` says `done` once the file is complete and
checked, so that a periodic ack at the file's size is never taken for the end; a reader ignores the
fields it does not know within a version. The receiver never gives a file up on a checksum: it
discards and asks for it again from 0, and the sender counts (`MAX_CHECKSUM_RETRIES`, 2). The
`Transport` reports frames and state through callbacks (`onFrame`, `onBufferedAmountLow`,
`onStateChange`) rather than an async iterable, which the data channel's events map onto directly;
`MemoryTransport.pair` models the network as a reliable channel over a lossy link (a lost frame
arrives late and holds back those behind it, never drops), with a bandwidth and jitter, so that the
pacing has something to wait for; the clock the tests drive is `FakeTimers`, with `run(promise)`.
The `Signaling` interface is one peer connection's path for one role (`sendDescription`,
`sendCandidate`, `onDescription`, `onCandidate`, `onClosed`, `close`); `FirestoreSignaling` is a
session's for either device over a `SignalingBackend` of nine calls, which `AccountBackend`
extends (a type-only import of the package in the app; the bundle unchanged); `MemorySignaling` joins
a host and a phone over `MemorySignalingBackend`, and the unit-test fake of the account delegates to
one, so that T4.1's services pair in memory. The peer document carries `tokenHash`, so that the host
can check the token a peer presents against its pairing; `watchPeers` takes the account's uid for
`where('owner', '==', uid)`; the candidates, which carry no owner, are opened by the rules to the
session's owner (one `get` of the session's document per request), only under a peer that exists;
and a get of a deleted peer document is the owner's too, so that the phone's watcher sees the
deletion rather than a refusal. The token is Crockford's base32 (no I, L, O, U; the lookalikes read
as 1 and 0 when typed) and the pairing lasts 10 minutes by default; `checkPairing` reads the session
document's `pairing` alone, so that a record of another version still pairs. `RemoteClockFit`
measures the convergence spread on the residuals from the estimate (the line, once there is one), so
that a drift does not withdraw it; its `samples` are the kept ones and `since` the oldest of them.
The numbers (the simulations in `remote-clock.test.ts` and `transfer.test.ts`): the offset within
1 ms at round trips of 5, 20 and 40 ms with 1, 2 and 3 ms of exponential jitter per leg; the drift
fitted to 0.8 ppm over an hour; on a busy network (40 ms, 30 ms of jitter) the offset within 2 ms but
not converged, which the 3 ms rule makes a requirement on the Wi-Fi (a phone in power saving will not
converge: for T4.3 to measure); 40 MB over 200 ms at 20 MB/s with 1% loss in 2.9 s (14.5 MB/s; the
wire 2.1 s, the three retransmissions 1.8 s; at most 262,242 bytes queued: the threshold and one
chunk), the resume after a cut sending only the bytes left, a flipped bit caught and the file sent
again. `CameraInfo.local` is a boolean now (a remote camera's `remote` required exactly when it is
false, in the schema by `if`/`then` and in the readers); `parseCameraInfo` reads a camera alone, for
the phone's `hello`. The rules' tests grew from 135 to 180; the bundle's initial size is 264.57 kB
raw, as on `main`.

### T4.1 — the Camera page and the host's Cameras panel

**Goal.** A phone joins a session and is seen by the host: the connection's whole life, without
cuts yet.

**Scope.** `apps/web/src/app/camera-device/`: the `/camera` page, reached from the QR's URL or by
typing the token; it asks for the camera (the phone's rear camera by default, the controls of
T2.1), starts the capture pipeline with recording on (the ring buffer runs from the start), shows
its preview with the framing guide and the sharpness meter, the host's name, the connection's state
(joining, connected, reconnecting, left), the clock sync's state (syncing, converged, the round
trip), the battery and a thermal hint when the frame rate drops, and a Leave button; it holds the
wake lock and asks the user to keep the screen on and the phone plugged in; it reconnects by
itself (ICE restart, then a new offer) and resumes. The host (`apps/web/src/app/camera/`): a
Cameras section of the camera panel with Add camera (the QR and the URL), the list of remote
cameras (name, state, the latest thumbnail, the sync state, the sharpness), Remove; the remote
camera registered in the session (`putCamera` with `remote`, `labelFor`), its clock fit kept by a
`RemoteCamerasService` that owns the peers, the pings every 2 s and the fits. Settings: nothing new
beyond the phone's camera choice, which the Camera page keeps per device. Diagnostics: `rtc.paired`,
`rtc.connected`, `rtc.disconnected` (with the reason and the duration), `rtc.clock` (the offset and
the round trip at convergence) on both devices. Docs: `docs/ARCHITECTURE.md` ("Remote cameras"),
`docs/RTC.md`, `README.md`, `docs/MANUAL-TESTS.md` ("After T4.1": pair the ThinkPhone with the
MacBook on the home Wi-Fi, read the round trip and the offset, walk away and back, lock and unlock
the phone), `docs/DIAGNOSTICS.md`.

**Acceptance.** Unit tests of the services with the fakes; an end-to-end test with two pages of one
browser (the host with the fake cube and a fake camera, the camera device with a fake camera),
paired through a `BroadcastChannel` signaling and the real `RTCPeerConnection` on loopback: the host
lists the phone's camera with a thumbnail within 5 s, the sync converges, the camera is in
`session.json`'s `cameras[]` with `remote`, Leave removes it; the cloud suite pairs through the
Firestore emulator. Nothing changes for a session without remote cameras.

**Outcome (2026-10-03).** As contracted, with these choices. **The host.** `RemoteCamerasService`
(`apps/web/src/app/camera/`) owns the pairing and the peers; the Cameras section (`RemoteCameras`)
loads behind `@defer (when addRequests() > 0)` from a placeholder's Add camera in Camera settings, so
that a session without remote cameras downloads nothing of `@cubetrace/rtc` (one lazy chunk of
42.7 kB raw with the QR encoder; the initial bundle 265.96 kB raw against 264.57 kB on `main`, the
framework's deferred-block runtime); not `on interaction`, which rendered the block in the click's
own dispatch under `ng serve` and lost the press. The pairing lives in the session's document, so
Add camera needs the account and a session under way, and `SessionIndexService.indexForPairing`
writes a demo session's document too (this once and at its later saves; its attempts never): the
end-to-end suite pairs demo sessions, and the owner can try the rig without a cube. The QR code is
drawn by the app (`qr-code.ts`: byte mode, level M, versions 1–10, 250 lines; its test reads the
codes back with `jsqr`, a devDependency), the token shown under it as two halves. The first peer that
presents the token is answered and the pairing closed; a camera whose connection ended without a
`leave` stays listed as reconnecting for five minutes, during which its token is taken again (only
then: a second phone shown the same code cannot take a connected camera's place); a stale or wrong
offer has its documents deleted, which ends the phone's call at once. `hello` is answered within
10 s or the peer is sent away (another protocol version too). The camera's entry goes into the
session with `local: false` and `remote`, under the label the session gives it (`phone-rear`,
`phone-rear-2`: two phones told apart by their host labels), and the fit's record into
`clock.cameras[label].remote` at convergence and every minute after, the clapperboard fields at 0
until T4.3. **The phone.** `CameraDeviceService` and `CameraDeviceCapture`
(`apps/web/src/app/camera-device/`): the pipeline runs from the moment the page opens, through
`microphone.ts`'s `openMicrophone` (taken out of `RecordingService`, which the page does not use: it
follows the host's session and cube and would bring the timer onto the phone); `CameraService` gained
a role, the camera device's with a camera choice of its own and the rear camera by default
(`CameraChoice.facing`); a code typed without its link finds the session among the account's newest
20 by the token's hash; the page keeps a code across the sign-in; the reconnection calls again every
3 s for five minutes (each call fails after `WebRtcTransport`'s 30 s), then says the host is gone.
**Both sides** send `leave` and close the connection 250 ms later (`RTCPeerConnection.close` drops
what the channel holds; the word was lost in the first tests) and, on `pagehide`, send it and leave
the connection to the browser. The protocol gained `clock` (host to phone: `converged`, `offsetMs`,
`rttMs`), additive within version 1. **The clock fit** keeps a trip 3 ms over the least when that
is more than 1.5× it (`REMOTE_CLOCK_RTT_ALLOWANCE_MS`): between two pages of one browser the least
trip is 1.1 ms and 1.5× it kept 4 of 31 trips in a minute (the main threads encode video and measure
sharpness), so the fit never converged; the allowance keeps about half, is stricter than the factor
from a 6 ms trip up, and changes nothing on a Wi-Fi. The `FramingEditor` and the `SharpnessMeter`
left `CameraPanel` as components, reused on the Camera page. **Diagnostics:** `rtc.paired`,
`rtc.connected`, `rtc.disconnected`, `rtc.clock`, `rtc.failed`, and the "After T4.1" checklist (8
items) in `docs/DIAGNOSTICS.md` and the round report. **Tests:** the services with the account fake's
memory signaling, a memory connector that plays the SDP dance (`rtc-testing.ts`) and the harness's
fake clock (the host's 13, the phone's 15, the capture's 4, the two components' 10, the QR encoder's
9); the end-to-end pair over a `BroadcastChannel` signaling (`e2e/helpers/signaling.ts`) and the real
`RTCPeerConnection` on the machine's interface, in the encoding project, and the cloud pair through
the Firestore emulator. Counts and sizes in the pull request (#59).

### T4.2 — remote cuts and clip transfer

**Goal.** The attempt's folder gets the phone's two clips, named after the phone's camera, uploaded
with the attempt.

**Scope.** The host's `RecordingService` (or a `RemoteCutsService` beside it) sends `cut` for every
remote camera at the moments it cuts its own (`armed` → the scramble clip, `ended` → the solve clip,
`dropped` → nothing), the window in the phone's clock through the fit, and marks the attempt in
`ClipsInFlight` per expected remote clip; the phone cuts, muxes and stages (the clip worker of
phase 2, the files named `<label>.<segment>.*`), then transfers both files (the frames file first);
the host writes them into the attempt's folder (`writeAttemptFile`/the clip writer's atomic move),
converts the frames file's times to the host clock (`t0HostMs` from `t0RemoteMs` through the fit,
the fit's values in the file's `arrival` or a `remote` field), attaches the clip (`attachClip`:
`camera`, `firstFrameHostMs`, `truncatedStart`, the sizes) and acknowledges; the phone deletes its
copy once acknowledged and keeps it otherwise (a reconnection resumes the transfer; a phone that
rejoins the same session offers its pending clips first). A limit on the wait (120 s after the
attempt's end): after it the attempt goes to the upload queue without the clip and the session's
notes say which camera's clip is missing; a clip that arrives later is attached and uploaded as an
addition (`packages/upload`: an attempt whose files grew is signed again for the new files only).
Settings: "Record remote cameras" on by default. The QA view counts clips per camera label.
Diagnostics: `remote.cut` (sent, done, failed, with the window and the delay), `remote.clip`
(received, bytes, transfer time, throughput), `remote.clip.late`, `remote.clip.missing`. Docs:
`docs/DATA-MODEL.md` §5 (the files of several cameras), §7, §9 (`t0RemoteMs`), `docs/RTC.md`,
`docs/ARCHITECTURE.md`, `docs/MANUAL-TESTS.md` ("After T4.2": three solves with the phone paired,
the attempts' folders with four clips, the viewer switching cameras, the bucket's listing),
`docs/DIAGNOSTICS.md`.

**Acceptance.** The end-to-end pair records a demo attempt with the camera on both pages: the
attempt's folder on the host has the laptop's and the phone's clips, `attempt.json` lists four
clips with the right labels, the frames file of a remote clip has `t0RemoteMs` and a `t0HostMs`
that differs by the fake transport's offset, the upload (fake signer) sends nine files; a transfer
cut by closing the channel mid-file resumes after the reconnection; a phone that never answers
leaves a note and an attempt uploaded on time. Unit tests of the wait, the late addition and the
conversion.

**Outcome (2026-10-03).** As contracted, with these choices. **The clock estimate, a decision taken
on the coordinator's instruction:** the first real hardware test found that the remote clock fit
never converged on the home Wi-Fi, so nothing of T4.2 depends on `RemoteClockFit.converged`. The
cuts and the conversions use `clockEstimate` (`apps/web/src/app/camera/remote-estimate.ts`): the
fit's own estimate from 3 kept samples, before that the offset of the window's least-round-trip
sample (core's fit gained `least` and `rttP95Ms`); a cut waits only for the sync's first answer (10 s
at most). The window is widened on each side by the kept trips' 95th percentile plus the residuals',
and by 500 ms at least (`CUT_MARGIN_MS`: half a round trip is a symmetric path's worst error, Wi-Fi
power saving's 100–300 ms bursts are covered several times over, for about a second more video per
clip); the host trims nothing. The records say what each relied on: the frames file's `remote`
(`converged`, `samples`, `rttMs`, `residualP95Ms`, `offsetMs`, `driftPpm`, `since`, `takenMs`), each
`remote.cut` event (`converged`, `marginMs`), and a first cut writes the estimate into
`clock.cameras[label].remote` with `converged: false` when there is none (convergence overwrites it,
with `converged: true`). `REMOTE_CLOCK_CONVERGED` and the keep rule are unchanged. **The host.**
`RemoteCutsService` beside `RecordingService`, on the same milestones and windows (`clip-windows.ts`,
taken out of `RecordingService`); one `ClipsInFlight` entry per clip expected, released when it is
stored or given up 120 s after the attempt's end (`REMOTE_CLIP_WAIT_MS`); the files into the page's
memory, not OPFS (a clip is a few MB, and the page that holds the bytes is the one a reconnection
resumes into); the frames file converted by core's new `remoteFrames` (read by the new `parseFrames`)
and written before the MP4, the clip attached, then the new `clip-ack`. A clip given up is still
taken when it comes, noted late and uploaded as an addition; a phone that left (or was let go) gives
its clips up at once, a host page that goes gives up nothing. **The phone.** `CameraDeviceClips`
saves each cut through the capture's clip worker into `camera-clips/` (`SaveClipParams.staging`),
with an index (`clip-staging.ts`), offers its staged clips first over every connection to the session
until the host's `clip-ack`, stored or not, and deletes other sessions' clips when it joins one and
those older than a day when the Camera page opens. **The protocol** stays at version 1: `cut` gained
`camera` and `scrambleShown`, `cut-done` the capture's facts (`clip`) and `scrambleShown`,
`cut-failed` `scrambleShown`, and `clip-ack` is new, all additive (no build before cuts). **The
records:** `frames.json` keeps schema 2 with `t0RemoteMs` and `remote`, each requiring the other; the
remote clock record may say `converged`; a remote camera's clock entry before its sync check gives its
clips no `syncResidualMs`. The upload queue needed no change (a test shows an attempt held for a
remote clip, sent without it once released, and the late clip signed alone with `attempt.json`). The
QA view counts clips per camera label, the viewer names each clip's camera, "Record remote cameras" is
on by default in the Cameras section, and the round report has six "After T4.2" items. **Measured:**
the initial bundle 264.96 kB raw as on `main`; the Cameras section's chunk 40.45 kB against 26.72 kB,
the Camera page's 41.74 kB against 31.97 kB, the shared `@cubetrace/rtc` chunk 24.30 kB against
17.19 kB (the file transfer). `npm test` 1,349 package tests and 810 app tests; the end-to-end suite 79
in 7.9 min, the two tests of `remote-clips.spec.ts` 36 s and 40 s (a phone's clock 5 s ahead, read
back within 20 ms; a transfer cut past 100 kB and resumed); the cloud suite 4. **Left for later:** New
session right after a solve lets the phone go before its last clips come (they are noted missing); a
host page that reloads in the middle of a transfer starts that file again from 0 with the next
pairing; a phone adds about six events per attempt on the host, so a day with a phone reaches the
diagnostics' daily cap of 2,000 at about 155 attempts (5,000 since T4.2a); the convergence criterion
itself is T4.3's. PR
#62.

**After CI's runs of the PR** (each of its two runs failed one test of `remote-clips.spec.ts` in the
pair's fixture, never in the clips): the fixture waited for 4 samples on the host's sync line, which
counts the trips the clock fit keeps (`params.samples`: those within the band, 1.5 times the least
round trip or 3 ms over it), not the pings answered. Between two pages of one browser that both
encode, every ping is answered (16 of 16 in 30 s in a probe, and still with both pages' CPU
throttled 4, 12 and 25 times) but the fit's round trips have medians of 17 to 18 ms against a least
of 2 to 3 ms, so the band keeps 1 to 4: the e2e pair's kept count is low under load because of the
band, not because pings go unanswered (the fit's retuning is its own task, with issue #61's Wi-Fi).
The fixture now waits for what the tests need (the phone connected, an answer of the clock sync, whose
least-round-trip estimate places the clock within a few ms on loopback, and 6 s connected, for the
next attempt's lead and margin in the phone's buffer), a failed precondition prints the phone's pill
and problem line and the host's state and sync lines, and CI prints every failed test's
`error-context.md`. The first run's refusal (the phone joining for about 11 s, then refused) did not
reproduce here, even at 25 times; its timing is one of the two 10 s hello waits, the only deadlines of
that length on the path (the phone's first call does not retry, and the host's wait closes the
signaling under a phone still connecting), which a starved runner can miss, and the clock bend
touches neither; the next failure prints its reason.

### T4.2a — the record unchanged when its clips leave the device; the diagnostics' daily cap

**Goal.** Follow-ups (g) and (m), from the owner's account on 2026-10-03 (1,199 files signed against
the cap of 1,200, 228 of them `attempt.json` alone, in bursts after `storage.deleted`): deleting
uploaded clips by policy signs nothing again, and a day of solves with a paired phone stays within
the diagnostics' daily cap. Also: what the remote clock fit's record, written into `session.json`
every minute (T4.1), does to the queue.

**What changed.** (g) The deletion saved the whole record again only to set `video[].local` false
(`SessionService.markClipsGone`), and the save reached the queue as any other. The queue's hash leaves
`local` out, so a save from the timer's own copy signed nothing; but for any session but the current
one the record was read back through core's reader, which writes the defaults of the fields added
since the file was written (`truncatedStart`, `gyro`, `resyncs`), and any copy not byte for byte the
uploaded one is a new text to the queue: `attempt.json` again, alone. The re-save also rewrote the
attempt's index document, which, in a later page load than the one that created it, carries `upload`
all pending, which the rules refuse (`keepsUpload`): a note in the session, and its `session.json`
again. Now `releaseClips` (was `markClipsGone`) checks that the attempt is still there and has the
timer's copy of the current session say the clips are gone, in memory, and saves nothing;
`uploads.json` keeps `local` false; the queue keeps an MP4 missing from its folder done when
`uploads.json` (or the index, when that is lost) has it done; `clipsOnDevice`, around
`SessionService`'s store, sets `local` false on read from the attempts' folders (`AttemptFiles.list`)
and saves attempts without it, so that neither the record nor its index document holds device state.
Records written before keep their `local`, read as before. (m) `DAILY_CAP` is 5,000 (2,000 before).

**Outcome (2026-10-04).** As above. Measured: a record the store reads back otherwise than it was
uploaded, deleted by policy, is signed twice with the earlier release and once now (`queue.test.ts`,
and a check against the earlier hook by hand); the end-to-end flow (one page, records this build
wrote) signed `attempt.json` once before the change too, while its deletion wrote the attempt's index
document again (2 writes of it against 1, its `upload` reset to pending in the fake index) and the
device's `attempt.json` changed; now the file is unchanged byte for byte, the document not written,
and `attempt.json` signed once by the end of the test. Not changed: a reader that gains a defaulted
field gives every older record a new text, which the queue signs once more the next time it reads
that record's session from the device (at a start, or its 10-minute look at a session not settled):
by the code, T3.7's reader did so once for every record written before it. **The clock fit's record
every minute** (item 3): each write restarts the queue's two minutes of quiet for `session.json`
(`SESSION_QUIET_MS`), so it is not signed at all while a converged phone stays connected: in a
two-hour simulation (171 attempts, 1,026 files, a 10-minute pause), `session.json` is signed twice
without a phone (in the pause, and 1.7 min after the last attempt), never with the phone connected
throughout, and once, 2.1 min after its last record, when the phone leaves at 120 min; a host page
closed meanwhile sends it at its next start. Acceptable, and unchanged: it costs no quota and loses
nothing (the index has the session's document as it changes); writing the fit every 10 minutes
instead would let `session.json` go after each quiet window, up to six times an hour. PR #63.

### T4.2b — the remote clock fit retuned for real links, the pairing hardened, the leave held at New session

**Goal.** Follow-ups (k) and (l), and PR #62's one refusal at pairing, before T4.3 builds on the
clock sync: the fit converges on the owner's home Wi-Fi and between the end-to-end pair's loaded
pages, a pairing survives a missed deadline, and New session right after a solve keeps the phone's
last clips (issue #61, addressed; T4.3 measures the Wi-Fi again and may tune further).

**What changed.** (A) The clock fit (`packages/core/src/remote-clock.ts`, `docs/RTC.md` §4): the
band of the least round trip (1.5 times it, or 3 ms over it) kept 2 to 14 samples of 60 at the 36
cuts of the owner's 20.7-minute pairing on 2026-10-04 (the least trip 5.4 to 8.5 ms; those kept
agreed, their residuals' 95th percentile 0.7 to 1.7 ms), the count flapped around the ten that
convergence asks for, and 10 of the 36 cuts went converged; between two loaded pages of one browser
(CI) it kept 1 to 4 of 16. The estimate now stands on the band and on at least the 10 samples of
least round trip of the window, as a clock filter takes them (`REMOTE_CLOCK_MIN_KEPT`; the lower
half of a window of fewer than 20). The window is the last two minutes (`REMOTE_CLOCK_WINDOW_MS`; at
most 240 samples), not the last 60, so that the drift fit has its minute whatever the pings' rate.
Converged needs, as before, ten kept samples over ten seconds, their residuals spreading by less
than 5 ms (3 ms before), and now also no sample of the window farther from the estimate than half
its round trip and those 5 ms: a sample's offset is off by at most half its round trip whatever the
network did, so one farther off says that a clock moved (a phone that slept), and the sync is
withdrawn at that sample. `ClockPinger` pings every 500 ms until an answer leaves the fit converged,
or for a minute at most, then every 2 s. The `rtc.clock` event goes once a minute of the connection,
converged or not (`syncing` before convergence), with the window's round trips (`rttP50Ms`,
`rttP95Ms`, `windowSamples`, `keptShare`). (B) The pairing: the phone makes a first call that fails
again with the same token every 3 s until the pairing's ten minutes from its check are up (joining,
with why), and the host keeps the camera it took the token for listed as connecting, answering its
calls, until the pairing's ten minutes from the take are up; each side's hello wait is 15 s (10 s
before) and ends when the connection closes first; a late failure of a call that a newer one
replaced no longer touches the newer one; and the host says its hello once the phone's came: it
spoke first, the moment its channel opened, and that hello now and then never reached the phone's
page (7 of about 115 hello exchanges in the end-to-end runs while this was tested, the host's later
frames received; it had gone out before the phone's page had its channel open, as far as the clocks
tell), most likely what refused PR #62's first CI run rather than a starved runner. (C) At the
session's end, a camera connected with clips of the session still to come stays, listed as "waiting
for the phone's last clips (n)", until they are stored, refused or given up, or 15 s
(`FINISH_WAIT_MS`), then is let go as before; each remote camera belongs to the session it was
paired in, so that its clips go into that session's attempts and it is asked for nothing of the
next. The end-to-end reads of an attempt's files try again when they find no file (the app moves a
new file over the old, and a poll that hit that instant ended at once, once in the New session
test's runs).

**Decisions where the brief left room.** At least ten samples of least round trip, a count rather
than the suggested quarter of the window: with the faster first pings a quarter of a window of 120
samples keeps trips far over the least, and in the simulations it converged later and flapped more
(the home Wi-Fi: 18 s and 0 to 2 withdrawals in 20 minutes with a 5 ms spread, against 12 s and
none; two loaded pages: 2 to 15 withdrawals in 10 minutes against 1 to 3). A spread of 5 ms rather
than one relative to the kept trips' spread: a relative one let the busy network (40 ms, 30 ms of
jitter) converge, which must not; the check of each sample against its own round trip is what
catches a clock that moved, at once (after a simulated sleep, the phone's clock 100 ms back, the
band's rule claimed convergence 100 ms off for 53 samples in 11 of 20 pairings, T4.2b for 1). A
window of two minutes in time, which is the 60 samples of before at 2 s. The host's reservation of a
taken token lasts the pairing's ten minutes from the take, and the phone's retries the same from its
check, which comes first, so that a retry is always answered (no API change for the pairing's
expiry). Hello waits of 15 s. The host speaking second, rather than both sides at once with the
retry to catch a lost hello (18 s more for such a pairing). The leave a turn after the last clip's
acknowledgement, so that the phone hears `file-ack` before `leave`; a camera whose connection ends
while it waits for its last clips is let go at once (no offer of its session is watched any more).
The end-to-end test of New session lets the host wait 60 s rather than 15 (`finishWaitMs`), so that
a slow runner's transfer is not taken for the bound, which the unit tests hold.

**Outcome (2026-10-04).** As above, PR #64. Measured, the simulations (`remote-clock.test.ts`; the
band alone pinged every 2 s, T4.2b as `ClockPinger` pings): on the home Wi-Fi's (seeds 1 to 3, 20
minutes; least trip 5.4 to 8.5 ms, median 12 to 15) the band kept 3 to 26 of 60 (10 to 12 at the
median), converged after 98 to 104 s and was withdrawn 13 to 15 times; T4.2b converges after 10.5 to
12 s, is never withdrawn, its offset within 1.1 to 1.5 ms of the truth at the 99th percentile while
converged (2.3 ms at worst, two samples of one pairing) and 0.7 ms at the end, the drift 3 to 16 ppm
at the end for a true 5; between two loaded pages (5 minutes) the band converged after 130 s once
and never twice, T4.2b after 13.5 to 22 s, withdrawn 1 to 5 times, within 1.9 ms; the simulations of
T4.0 give their numbers as before; a phone's clock 100 ms back (20 pairings): the band's rule
claimed convergence 100 ms off for 53 samples in 11 pairings, T4.2b for 1. The end-to-end pair
(`remote-camera.spec.ts` three times each, on the development machine): converged 11.1 s after the
phone connected, the test 21.2 to 21.4 s; with `main`, 22.3, 42.5 and 78.7 s, the test 32.6 to 89.6
s. The host's hello was lost in 7 of about 115 exchanges of the end-to-end runs while it spoke
first, in none of 76 since. Bundle: the initial 264.96 kB unchanged; the Cameras section's chunk
42.91 kB (40.45 before), the Camera page's 42.07 kB (41.74), the `@cubetrace/rtc` chunk 24.88 kB
(24.30), core's shared chunk 80.29 kB (79.62). Tests: 1,356 package and 824 app unit tests (1,351
and 813 before), 80 end-to-end (79), 4 cloud.

### T4.3 — the sync check on a remote camera, the drift fit applied, the live preview

**Goal.** A remote clip's `syncResidualMs` means the same as a local one's, and the host frames the
phone by a live picture.

**Scope.** The clapperboard for a remote camera: the host runs the check as today (hold still, the
countdown, ten single turns) and sends the turns' host times, in the phone's clock, to the phone,
which runs the capture's clapperboard analysis on its own frames (`packages/capture`'s
`clapperboard.ts`, the changed-area metric, the centroid estimator and the trimmed spread of T2.11)
and answers with the offset and the spread; the host stores `clock.cameras[label]` with `remote`
beside it and applies the result to the phone's later clips as T2.8 does for the laptop's. The
frame times of remote clips converted with the drift fit at the clip's time, not the offset at
pairing. The live preview: the phone adds a video track from its camera stream, sent at a fifth of
the resolution and at most 300 kbps (`RTCRtpSender.setParameters`), shown beside the host's own
preview in the Timer page's always-visible preview area (a small tile per remote camera, tappable to
swap with the main picture; issue #60: the thumbnail at the bottom of the Camera panel was too far
from the host's preview to keep the cube in the phone's frame), the thumbnail kept in the Cameras
list as the pairing's state and as the fallback when the track does not flow; measured on the
ThinkPhone: the encoder's extra cost, the frame rate of the recording with and without it. Settings
→ Cameras: "Live preview from phones" on by default. `docs/DEVICES.md`: the "Remote cameras" table
(seeded by T4.2b) completed from the owner's pairings with T4.2b's `rtc.clock` fields (the window's
sample count, the kept share, the round trips' p50 and p95), the clock sync's spread, the data
channel's throughput, the transfer time of an attempt's clips, the sync residual of the phone's camera,
the phone's temperature after 20 minutes; `REMOTE_CLOCK_*` tuned again only if those numbers say so
(issue #61 closes when a pairing stays converged for 20 minutes on the home Wi-Fi). `docs/MANUAL-TESTS.md` ("After T4.3": a sync check on the paired phone, the residual
and the spread; the preview; twenty minutes of solves on the rig).

**Acceptance.** The end-to-end pair runs a sync check on the remote camera with the fake cube's
turns and a synthetic motion on the phone page's fake camera, the result stored and applied; the
preview track's presence asserted; unit tests of the conversion with drift.

**Outcome (2026-10-04).** As contracted, PR #65, with these choices. **The remote check's division
of labour**, as the coordinator's guidance preferred rather than the scope's letter: the phone
measures and the host matches. On `sync-start` the phone's capture worker measures each frame's
motion inside the phone's framing rectangle (the meter of the host's own check) and the phone sends
the series every 250 ms (`sync-motion`, `sync-meter`, `sync-error`; `sync-stop` ends it), each
frame's arrival and reception on its clock; the host converts them with the clock estimate of each
batch and runs the same `SyncRun` and `detectClapperboard` on the cube's turns, which never leave
the host clock: one code path, one `sync.check` shape (with `remote: true`, the phone and the clock
sync that placed the frames), one "Download check data". A phone's check starts from its own line
under the Timer page's preview, is never due by itself (the laptop's is), asks for the framing on
the phone while the phone's rectangle is wide (Start anyway), and ends as failed when the phone
cannot measure (its recording stopped included), leaves or loses its connection. **The result**:
`offsetMs` of a remote camera is the lag of its frames behind the cube on the host clock once
converted (`docs/DATA-MODEL.md` §6: the camera's latency and the phone's delivery, plus the clock
estimate's error during the check), kept in `clock.cameras[label]` beside the clock sync's record,
which its later records keep; `withSyncResidual` gives the phone's later clips their
`syncResidualMs`. **The drift at the clip's time**: the estimate is a line frozen when taken
(`RemoteClockFit.line()`, `RemoteClockLine`), taken with each cut and applied at the clip's first
frame when its files come; the frames file's `remote.offsetMs` is the offset applied there. **The
live preview**: a send-only video transceiver in the phone's first offer (no renegotiation; the
offer 2,740 characters with it, 458 without), capped by `PREVIEW_ENCODING` (a fifth of the
resolution, 300 kbps, 15 fps) and toggled with `replaceTrack` and `setParameters` at the host's
`preview` word ("Live preview from phones", Camera settings → Cameras, on by default); on the Timer
page, a tile per phone in the top right corner of the host's preview (`RemotePreviews`, deferred
until a phone is listed), the live video while the receiving track is unmuted, the thumbnail
otherwise, a tap to swap with the main picture, the first phone's picture the main one without a
camera of the host's own; the Timer page reaches the phones through `RemoteCameraRegistry`, without
the `rtc` chunk. **The measurement**: `preview.started` (the recording over the span without the
preview) and `preview.stopped` (the encoder's frames, rate, bitrate, ms per frame, implementation,
quality limitation and CPU share, and the recording over the span with it); the round report's
"After T4.3" items (4.3.1–4.3.5) read them with the check's and the clips' events (`remote.clip` now
says the lag its clip took). **The e2e**: the phone's page films a synthetic camera (the test
replaces `getUserMedia` with a 640 × 360 canvas whose square flips when told, so nothing enters the
app) and the test turns the demo cube through the dev server's `ng` API. Measured: the e2e found 122
to 148 ms in 13 runs for a synthetic lag of 120 ms (136 at the median; the flips 118 to 128 ms after
their turns as the pages' timers made them; the spread 2 to 42 ms); the preview in the e2e 128 × 72
at 15 fps, 4 kbps, 0.36 ms a frame (`libvpx`), the recording at 30.2 fps meanwhile; the conversion
in the simulations: a clip 10 minutes into a session with 50 ppm of drift within 1 ms (29 ms with
the offset at pairing), 20 minutes of the home Wi-Fi's clips within 0.64 to 0.89 ms at worst, a clip
after a five-minute sleep within 1 ms (five minutes off with the estimate when its files came).
Bundle: the initial 264.96 kB unchanged; the phone's Camera page chunk 48.85 kB (42.07 before), the
Cameras section's 45.91 kB (42.91), the `@cubetrace/rtc` chunk 28.08 kB (24.88), the sync check's
19.89 kB (15.09), core's shared chunk 81.21 kB (80.29), and the new `remote-previews` chunk 7.12 kB,
loaded once a phone is listed. Tests: 1,384 package and 841 app unit tests (1,356 and 824 before),
81 end-to-end (80), 4 cloud (4). Found on the way and fixed: the pipeline ends a motion watch
silently when it stops (the phone now says `sync-error`); the pair's fixture took "connected for 6
s" for 6 s of the phone's buffer, and its "recording" checks matched "not recording" (the phone's
capture has its first frames 2.2 to 3.3 s after its camera opens, after the connection, with the
preview or without it: it now waits for 6 s of the phone's recording); `uploads.spec.ts` read
`uploads.json` while the queue replaced it (`NotReadableError`, now read again); a unit test counted
a hello's wait to the half second after a real `crypto.subtle` hash (now waits for the call). Left
for later: the measured cells of `docs/DEVICES.md`'s Remote cameras table and its new table of the
preview's cost (the method is there, cell by cell from the events), the ThinkPhone's numbers with
and without the preview, and any retuning of `REMOTE_CLOCK_*`, which waits for them; issues #60 and
#61 for the coordinator to close.

### T4.4 — the desk rig, docs, `0.4.0`

**Goal.** Phase 4 usable at the owner's desk, documented, released.

**Scope.** `README.md` (the rig: how to pair, where to put the phones, the lamp, what to expect),
`docs/ARCHITECTURE.md` and `docs/DATA-MODEL.md` read through for phase 4, `docs/MANUAL-TESTS.md`
("After T4": the whole rig once, two phones if the second one is at hand), the round report's
checklist (`functions/scripts/report.mts`: the T4 items with their events), `docs/CHANGELOG.md`
(`## 0.4.0`, the Unreleased section of T3.6–T3.10 and T4.0–T4.3 folded in), the versions `0.4.0`
everywhere, `docs/USER-ACTIONS.md` (the release from the GitHub UI). No new behaviour unless the
rounds of T4.1–T4.3 found something small.

**Acceptance.** Everything green; the owner creates the release.

**Outcome (2026-10-04).** As contracted, PR #66. `README.md` has "The desk rig" (pairing, the
phone's place and framing, the lamp, the sync checks with the lags measured so far, what an attempt
and a session's end bring, a second phone, the records) and "Known limitations" (follow-ups (a),
(c), (d), (f), (h), (i), (n), (o), #61, the cells of `docs/DEVICES.md`). The read-through against
the code fixed `docs/DATA-MODEL.md` (the clock record's `samples` are the band and at least the ten
least round trips since T4.2b, not "within 1.5× the least"; nothing deletes the peer documents
"after an hour"; the example of a session with a phone's camera; ten files with a phone's clips),
`docs/ARCHITECTURE.md` (phase 4's events in the diagnostics' diagram, `files.downloaded`, the clip
converted at its cut, the uploads with a phone's clips, the cloud project's pairing), `docs/RTC.md`
(a second phone is `phone-rear-2`; the decisions above still say `phone-rear-2` and "after an
hour") and the quota of before 2026-10-03 in the README and round 3. `docs/MANUAL-TESTS.md` "After
T4" (ten items, a second phone if at hand) with items 4.4.1–4.4.10 in the round report and
`docs/DIAGNOSTICS.md`; the CHANGELOG's 0.4.0 (T3.6 was in 0.3.0); versions 0.4.0 and the lockfile;
the release and the round in `docs/USER-ACTIONS.md`. One change to the app: the clip viewer's
Download line counted four clips as "both clips".

## Phase 5 task board — the rig's eyes and hands

**What phase 5 delivers.** The owner runs the desk rig alone, the phone on a tripod out of reach:
everything he needs to see of the phone (its picture at full size, its sharpness, its frame rate, its
battery, whether it is hot) is on the Timer page in front of him, and everything he needs to change on
it (focus, exposure, white balance, zoom, the torch) is changed from the laptop. The two sessions of
2026-10-09 are the brief: a phone whose focus went manual by itself at solve 31 blurred twenty solves
before it was seen in a tile the size of a stamp; a phone that ran hot; and, found in the data
afterwards, the laptop's own capture latency rising by 75 ms from attempt 38 on in both sessions with no
sign in the app (issue #67).

**Decisions.**

- **Same protocol version.** New messages and fields are additive within version 1, as T4.2's and
  T4.3's were (`docs/RTC.md` §1): a phone on an older build drops what it does not know (`onError`),
  and the host says so where a control is missing.
- **The phone keeps its own controls panel; the host's is the same component over messages.** The
  truth about a phone's controls is its track (`getCapabilities()`, `getSettings()`): the host shows
  what the phone reports and sends what to change; the phone applies it through `CameraService`
  exactly as its own panel does (persisted per camera as today), and reports the outcome. A mode the
  camera changes on its own (the focus of 2026-10-09) is a *drift*: seen on both devices and undone
  by the device that owns the camera.
- **The picture first.** A phone's live preview is shown at the host's own picture's size by default
  ("Pictures from phones", Camera settings → Cameras: same size, or small tiles; a phone host keeps
  tiles), and under it a status line that is the twin of the host's own, from the `state` messages.
- **No temperature API exists in the web platform.** The app reports what the browser gives: the
  Battery Status API (level, charging; already in `state`), the Compute Pressure API's state where the
  browser has it (`PressureObserver`, launched in Chrome 125; the sources `cpu` and, where listed,
  `thermals`; feature-detected, null elsewhere), and the frame-rate drop the phone already detects.
  These are the phone's "health" on the host: in the status line and in the events.
- **The host's capture latency is measured, not assumed.** A latency meter in the pipeline and a
  per-attempt lag estimate from the motion around the cube's moves, recorded per clip beside the sync
  check's number, with a warning when they drift (issue #67).

| Id | Task | Depends on | Status |
|---|---|---|---|
| T5.1 | `web`, `rtc`: the phone's picture at the host's picture's size on the Timer page, with its status line (frame rate, sharpness, recording, battery, pressure or thermal, connection) and the layout setting; the Compute Pressure state in the phone's `state` and in the minute's `rtc.clock` event | T4.4 | ✅ 2026-10-09 (#68) |
| T5.2 | `rtc`, `capture`, `web`: remote camera controls from the host: the phone's capabilities and values reported, the host's panel per phone, apply and Reset to auto over the channel, a watchdog that reports and undoes a mode the camera changed on its own; events; docs | T5.1 | ✅ 2026-10-09 (#69) |
| T5.2a | `web`, `capture`: the watchdog's baseline is what the camera reports after applying (the Moto g60 reports `none` for a manual exposure and `1/x` for a focus distance `x`: 37 false drifts and 4 give-ups on 2026-10-10 to 10-12); the panel shows what the app applied; the evidence in `docs/DEVICES.md` | T5.2 | ✅ 2026-10-15 (#71) |
| T5.3 | `capture`, `core`, `web`: the host's capture latency (issue #67): a latency meter in the pipeline, a per-attempt lag estimate from the motion per camera, both recorded per clip; a warning on the preview; the cause found and fixed or mitigated | T5.1 | ✅ 2026-10-15 (#70) |
| T5.6 | `rtc`, `web`: every phone's clips: a phone is identified by an installation id, not by its name (two phones named "Android phone" with "camera 0, facing back" were one camera to the session: one label, one cut, one phone's clips); the phone's default name is its model; the round report tells the phones apart | T5.2a | ✅ 2026-10-15 (#72) |
| T5.5 | `web`, `capture`, `functions`: the host's cameras, more than one: every camera of the laptop turned on (the built-in one and a USB webcam) records its own clips of every attempt, with its own framing, controls, sharpness, sync check, picture and status line; the upload's files per attempt and the daily cap | T5.6 | ✅ 2026-10-15 (#73) |
| T5.4 | docs, "After T5" items, the round report's checklist, `0.5.0`; the e2e:cloud flake | T5.2a, T5.5, T5.6 | ✅ 2026-10-15 (#74) |

Waves: T5.1 → T5.2 → T5.3 → T5.2a → T5.6 → T5.5 → T5.4, one agent at a time (T5.2a added on 2026-10-15 from the first week's events; T5.5 and T5.6 the same day from the owner's asks: the USB webcam beside the built-in camera, and the second phone's clips).

### T5.1 — the phone's picture at full size, and its status line

**Goal.** On the Timer page the host sees a phone's picture as large as its own, and under it what the
phone reports, so that a soft focus, a dropped frame rate, a low battery or a hot phone is seen at a
glance, not in Camera settings.

**Scope.** (1) **The layout.** `RemotePreviews` (T4.3) gains a second layout, `equal`: the host's own
picture and each phone's in a cell of its own, each cell the size the single picture has today (16:9, a
phone's upright frames between bars, the framing rectangle drawn), stacked under one another at the
preview's width in the Timer page's `columns` layout (the clock beside the stack), side by side when
the window is wide enough for two cells beside the clock (the agent measures and picks the breakpoint;
`timer-page.ts`'s `app-camera-preview` width rules and the `live` container query adjusted); T4.3's
tiles with the tap-to-swap stay as the layout `tiles`. The setting "Pictures from phones" (Camera
settings → Cameras, `SettingsService`): "same size as mine" (the default on a host that is not a phone)
or "small tiles" (the default on a phone host; the only layout in T2.13's overlay). A `settings.changed`
event names it. (2) **The status line.** Under each phone's picture (and in its tile's caption, in short),
the twin of `CameraPreview`'s line, from the phone's last `state`: the frame rate (`fpsText`), the
sharpness with the host's threshold and the same good (green) and soft (amber) colouring, the recording
word (recording, not recording, in the host's `rec` style), the battery (`83%`, `charging`; amber under
20% and not charging, red under 10%), the health word (T4.1's `hot: the frame rate dropped` in amber; the
pressure state when the phone reports one: `pressure fair` in amber, `serious` and `critical` in red),
the connection when it is not plainly connected (`reconnecting…`, `clock syncing…`), and `no report for
10 s` in red when the state messages stop while connected. (3) **The pressure.** The phone's `state`
gains `pressure: 'nominal' | 'fair' | 'serious' | 'critical' | null` and `pressureSource: 'cpu' |
'thermals' | null`, from a `PressureObserver` (the source `thermals` when `PressureObserver.knownSources`
lists it, else `cpu`; `sampleInterval` 2 s; feature-detected; null where the browser has none or
refuses); `protocol.ts`'s decoding takes a `state` without them (an older build's); the phone's own
page shows the state beside the thermal hint ("the phone is under serious pressure: it may be hot").
(4) **The events.** The host's minute `rtc.clock` event of each phone (T4.2b) gains `report: {fps,
sharpness, battery, thermal, pressure}` from the phone's last state, so that the round report and
`docs/DEVICES.md` have a phone's health over a session; `docs/DIAGNOSTICS.md` says so, and the round
report's "After T5.1" items read them (the status line's facts beside the item). (5) **Docs.**
`docs/RTC.md` §1 (`state`'s new fields) and §10 (the layout); `docs/USER-ACTIONS.md`; `README.md`'s rig
section; `docs/MANUAL-TESTS.md` "After T5.1": the equal layout on the MacBook with the ThinkPhone and
with the Moto g60 (the two pictures the same size; the window narrowed: stacked), the line's words when
the phone's focus is set to manual on its own panel (sharpness soft), when the phone is unplugged and
low, when it is hot (after twenty minutes: the pressure word, if the phone's Chrome has the API: write
`'PressureObserver' in window` from the phone's console if unsure), tiles chosen and back.

**Acceptance.** Unit tests: the layout decision (host or phone, the setting, the width), the status
line's words and colours from a `state` (the battery levels, the pressure states, the thermal hint, a
stale report, a reconnecting phone), the `state`'s encoding and decoding with and without the new
fields, the pressure observer behind a fake (`PressureObserver` absent, present with `cpu` only, with
`thermals`, refusing). The e2e pair: in the equal layout two pictures of the same size (their bounding
boxes within 2 px), the phone's line reads its fake camera's state, the setting switches to tiles and
back, the preview's encoding parameters are T4.3's (the picture's size on the host changes nothing on
the phone). Lint, unit and e2e green; the bundle's chunks noted in the Outcome.

**Outcome (2026-10-09).** As contracted, PR #68, with these choices. **The breakpoint for two
pictures beside the clock is a `live` column of 72rem**, measured with the dev server: the clock's
section at its narrowest (its time at 3rem holds "1:02.34" from 236 px; its four buttons take four
rows under 270 px, three from 270, two from 300) is 17.17rem (275 px) beside two cells of 53.83rem
and their gap, and then about as tall as the two pictures with their lines (277 against 262 px). The
Timer page's 80rem can never hold that column (55rem at most), so `app.scss` lets the page widen to
120rem from a 97rem (1,552 px) window when two pictures or more are in cells; narrower, the pictures
stand one under the other beside the clock (the owner's MacBook window: one under the other up to
1,551 px, side by side from 1,552). "Pictures from phones" defaults by device (`SettingsService.isPhone`:
tiles on a phone, same size elsewhere, stored as null until chosen, as `wifiOnly` does), not by the
Timer layout of the moment, which the window's width would change under the user; `remotePicturesLayout`
forces tiles in the overlay. The status line is `remoteStatusLine(input, form)` (`remote-status.ts`:
the form `line` for the Timer page, `list` for the Cameras section; `shortParts` for a tile's caption,
which says only what is wrong); the battery's amber and red hold only while the phone is unplugged (a
plugged-in phone is plain at any level); "no report for N s" counts from a reconnection's start, so a
phone just back from a drop is not red at once. The pressure observer (`pressure.ts`, with its fake)
observes `thermals` where `knownSources` lists it and falls back on `cpu` when that source is refused;
null only when every source is refused, none is listed or there is no observer; the phone's page says
`fair (thermals)` beside its thermal hint. The minute's `rtc.clock` `report` is flat (an event's facts
nest one level only: `batteryLevel`, `batteryCharging`, plus `soft` by the host's threshold, `recording`,
`pressureSource`, `ageMs`). Tests: 1,390 package tests (1,386 before) and 870 app tests (841); the e2e
pair measures the two boxes at 426.66 × 239.98 px, one under the other at 1,280 px and side by side at
1,700 px, within 2 px, the line's words from a planted battery (15%, unplugged) and pressure (fair,
thermals), tiles and back, T4.3's preview caps unchanged (scale 5, 300 kbps, 15 fps). Bundle (raw):
initial 265.11 kB (264.96 before), `remote-previews` 10.04 kB (7.12), a new shared chunk of 5.58 kB
with the status line, `remote-cameras` 47.40 kB (45.91), `camera-device-page` 51.36 kB (48.85),
`timer-page` 31.66 kB (31.22). **Open:** whether the ThinkPhone's and the Moto g60's Chrome have
`PressureObserver` ("After T5.1" says how to check: `'PressureObserver' in window` and
`PressureObserver.knownSources` through `chrome://inspect`); 71rem would put the pictures side by side
from 1,536 px at the cost of a fourth row of buttons; the overlay's pinned picture keeps the 427 px
`max-width` in a laptop window of 427–960 px (before this PR too).

### T5.2 — remote camera controls

**Goal.** The phone's exposure, focus, white balance, zoom and torch are set from the laptop while the
phone sits on its tripod, and a mode the phone's camera changes on its own is seen and undone.

**Scope.** (1) **`rtc`**, three messages, additive within version 1 (`docs/RTC.md` §1, and a §11): `controls`
from the phone: `controls` (`@cubetrace/capture`'s `CameraControls` as `controlsOf` gives them: the
modes and the ranges), `values` (`ControlValues`: what the track's settings say now), `applied`
(`ControlValues`: what the app last set, the persisted ones included), `drift` (below; an empty list
otherwise), `remoteMs`; sent after `hello` (and again with a new hello when the camera changes), after
each `set-controls` it applied, and whenever the watchdog sees a change; `set-controls` from the host:
`values` (the `ControlValues` to change; one or several), or `reset: true` (Reset to auto); `controls-failed`
from the phone: `message`, when applying throws (a value the camera refuses, a camera gone). Bounds and
`decode` checks as the others'. (2) **The phone.** `CameraDeviceService` answers `set-controls` through
`CameraService.setControl` and `resetControls` (the same path as its own panel: persisted per camera
label in Settings as today), then sends `controls`. **The watchdog** (`ControlsWatch`, in `web`, used by
both roles): every 2 s while the camera is on and no slider is being moved, the track's `getSettings()`
modes and values against what the app applied (or against the automatic mode of each group where
nothing was applied); a difference that holds for two readings is a drift, `{name, expected, actual}`
per control, reported (`controls` with `drift`, and the phone's page: "the camera set the focus to manual
by itself"); with the setting "Keep the camera's modes" (Settings → Camera, on by default, both roles)
the device re-applies its values once per drift and counts it; a drift that returns after three
re-applications within a minute is left alone and said ("the camera keeps setting the focus to manual:
set it by hand"). (3) **The host.** `CameraControls` (T2.1) made a view over a `ControlsSource`
(the open camera's `CameraService` today; a `RemoteControlsSource` per phone over its last `controls` and
`set-controls`), shown under each phone in the Cameras section (Camera settings → Cameras) with "Reset
to auto"; a change in flight (sent, the `controls` answer not yet in, 3 s at most, then "the phone did
not answer") disables the group; a phone that never sends `controls` shows "this phone's build has no
remote controls"; a drift on a phone on its status line of the Timer page (T5.1: "focus went manual on
the phone" in red, with Reset, which sends `set-controls` with the automatic modes) and in the Cameras
list. (4) **Diagnostics.** `remote.controls` (the host: `camera`, `peer`, `set` (the names), `outcome`
`ok`, `failed`, `no-answer`), `controls.drift` (either side: `camera`, `drift`, `reapplied`, `gaveUp`),
in `docs/DIAGNOSTICS.md`; the round report's "After T5.2" items. (5) **Docs.** `docs/RTC.md` §1 and §11;
`docs/USER-ACTIONS.md`; `docs/MANUAL-TESTS.md` "After T5.2": from the MacBook, the Moto g60's focus set to
manual and a distance chosen, back to auto, the zoom, the torch; the drift provoked (the focus set to
manual on the phone's own panel while Keep the camera's modes is on: undone within 4 s and said on both
devices; then off: said and left); the same on the ThinkPhone; the host's own camera's watchdog with its
own panel.

**Acceptance.** Unit tests: the messages' encode and decode and their bounds; the phone's handling
(`set-controls` → `setControl` calls → the `controls` answer; `reset`; a throw → `controls-failed`); the
watchdog (a drift after two readings, not one; none while a slider moves; the re-application; the give-up
after three in a minute; the setting off); the host's source (the panel's groups from a `controls`
message, a change sent and in flight, the timeout, Reset). The e2e pair: the fake camera's track gains
`getCapabilities()` with focus modes and a focus distance and `applyConstraints` bookkeeping (the e2e's
synthetic camera of T4.3); the host sets manual focus and a distance, the phone's page shows them; Reset
to auto; a drift injected on the phone is undone and shown on the host. Lint, unit and e2e green.

**Outcome (2026-10-09).** As contracted, PR #69, with these choices. The three messages are the
contract's, in `@cubetrace/capture`'s vocabulary (`rtc` now depends on the workspace package `capture`
for the types and the checks; no npm dependency); `decode` bounds the modes, the ranges (a finite `min`
under `max`, a step above 0), the drift list and the message (500 characters). **The watchdog's
baseline, where nothing was applied, is the mode the camera opened in, not the automatic mode**: Chrome's
fake camera opens in manual and would otherwise be "corrected" forever; the owner's phones open in
continuous. Numbers agree within 5% or one step of the range (cameras round what they are given); an
expected single-shot accepts manual; the torch is never held; the watchdog never reopens the camera; a
held slider pauses it (`ControlsSource.adjusting()`). `CameraService` exposes its source as
`controlsSource` (its `error` means something else) and `setControl` now returns the camera's refusal;
a change in flight disables the whole panel, one change at a time (the messages have no request id;
answers are matched by order). "This phone's build has no remote controls" shows when no `controls` come
within 5 s of the hellos. "Keep the camera's modes" is also a switch on the phone's Camera page and in
Camera settings. The Reset beside a phone's line on the Timer page shows in the "Same size as mine"
layout only. `controls.drift` stores the drift as a flat map and carries `controls`, `keep`, `role` and
`deviceLabel`. The manual test provokes the drift from the phone's console through `chrome://inspect`
(a change made on the app's own panel is what the app applied, so it is not a drift). Tests: 1,421
package tests (1,390 before; the round report's included) and 909 app tests (870); the e2e pair
`remote-controls.spec.ts` (the synthetic camera's track gained `getCapabilities`, `getSettings` and
`applyConstraints` bookkeeping): the host sets manual focus and a distance, the phone's page shows them,
Reset to auto, an injected drift undone and shown on the host. Bundle (raw): initial unchanged (265.11
kB), `camera-device-page` 54.15 kB (51.36), `remote-cameras` 52.08 kB (47.40), the shared chunk with
`CameraService` and the watchdog 32.60 kB (24.72), the `rtc` chunk 29.52 kB (27.56); all JS +20.8 kB.
**Open:** whether real phones report a mode their camera changed by itself and whether re-applying it
takes (the owner's "After T5.2" round); a drift set back shows on the host for about 2 s only (the phone's
page keeps it a minute); a request id if answers by order ever mismatch. **CI's e2e:cloud flake**
(`remote-camera.cloud.spec.ts:33`: the peer document `offered` with no answer right after both pages
connected; main at 2bf67b5 and PR #69's first attempt, never before 2026-10-09, green on a re-run) is
open, for T5.4.

### T5.2a — the watchdog against the camera's own readings

**Goal.** A control the app applied and the camera holds is never called a drift, whatever unit or
mode name the camera reports it in; a control the camera really changed by itself still is.

**The evidence (the events of 2026-10-10 to 10-12, the Moto g60 as the phone and the ThinkPhone as a
host).** 37 `controls.drift` events, 4 of them `gaveUp`, all after a `set-controls` or a change on the
device's own panel, none a change the camera made on its own: (1) **`exposureMode: manual → none`**,
over and over, on both phones (the Moto's rear camera as the camera device, 10-10 13:04 and 10-12
12:44–12:46; the ThinkPhone's front camera as the host, 10-10 21:59–22:04): a manual exposure
(`exposureMode: manual` with an `exposureTime`) is reported by Chrome for Android as `none` (the
automatic exposure off), so the watchdog re-applied `manual` three times and gave up, each time the
owner set it; (2) **`focusDistance: 0.10 → 10`, `0.12 → 8.33`, `0.13 → 7.69`** (the Moto's rear
camera): the camera reports the reciprocal of the value applied (the constraint and the setting
disagree on the unit: metres in one, dioptres in the other), so every focus distance set from the
MacBook was re-applied three times and given up; (3) **the torch** (10-11 21:32:14): setting it reset
the other groups (`focusMode`, `whiteBalanceMode` back to `continuous`, `focusDistance` to the default,
`colorTemperature` to 0), and the watchdog restored them, which is right. None of the 37 was the
focus that went manual by itself on 2026-10-09, the case the watchdog is for.

**Scope.** (1) **The baseline is the camera's own reading.** After the app applies a group (the
device's panel, a `set-controls`, the re-application at the camera's opening, the watchdog's own
re-application), `ControlsWatch` takes the track's `getSettings()` once the apply has resolved (and
again at the next reading, two readings agreeing) as the expected values of that group: a value the
camera renders differently (rounded, in another unit, a mode mapped to another name) is thereby what
is expected, and only a later change from it is a drift. `expectedValues` keeps the automatic mode of
a group nothing was applied to, with `manual` and `none` both counted as "not automatic" against
`continuous`/`single-shot` (a drift is a change of kind: automatic ↔ not, or a value that moved from
the reading). (2) **The panel shows what the app applied**, beside the camera's reading where the two
disagree in more than the tolerance ("set 0.12 m, the camera reports 8.33"), so that a slider does
not jump to a number the user did not choose; the `controls` message carries both as today
(`applied`, `values`). (3) **The events**: `controls.drift` gains `baseline: 'reading' | 'applied'`
(how the expected value was taken), and the give-up word on the phone's page and the host's line says
which control. (4) **Docs**: `docs/DEVICES.md` (the Moto g60's and the ThinkPhone's control quirks,
from the events above: the exposure mode reported as `none`, the focus distance's reciprocal, the
torch resetting the groups), `docs/RTC.md` §11, `docs/MANUAL-TESTS.md` "After T5.2a" (the focus set
from the MacBook on the Moto g60 and held for two minutes without a drift event; the manual exposure
the same; the torch on and off with the focus kept; the real drift provoked from the console still
caught), `docs/CHANGELOG.md`.

**Acceptance.** Unit tests of the watchdog with a camera that reports `none` for `manual` exposure,
a camera that reports `1/x` for a focus distance `x`, a camera that resets the other groups at the
torch, and a camera that really changes its focus mode (still a drift after two readings); the e2e's
synthetic camera given the reciprocal quirk, the host sets a focus distance and no `controls.drift`
follows in 10 s, then a provoked drift is caught. Lint, unit and e2e green.

**Outcome (2026-10-15).** As contracted, PR #71, with these choices. `ControlsWatch.applied(names)`
takes the camera's `getSettings()` right after an apply resolves (the device's own panel, a
`set-controls`, the kept controls applied as the camera opens) and holds the group to it once the
next reading agrees; until then the group is not judged and what was counted of it is forgotten; a
group nothing was applied to keeps the mode it opened in; a mode drifts only when it changes kind
(automatic against not, `isAutomaticMode` in `capture`), so the Moto's `none` for a manual exposure
and its `1/x` for a focus distance are what is expected, while a focus going manual by itself is
still a drift after two readings. **The watchdog's own re-application takes no new reading** (a
change from the contract): a reading after it can be the drift come straight back or a refusal, and
taking either as the baseline would mean the give-up after three never came (a unit test holds it).
A change to `applied` the watch was not told of is learnt from the next readings as an announced
apply is. The panel shows the applied value, with "the camera reports 8.33" beside it when the
reading differs beyond the tolerance, and a manual exposure the camera calls `none` as Manual; the
Reset beside a phone's line sends the applied zoom, not the camera's reading. `controls.drift` gains
`baseline` (`reading` | `applied`), one event per outcome and baseline; the give-up word names the
control ("The camera keeps setting the exposure to none: left as it is"); the line's tooltip says
"(it held X)". The e2e's synthetic camera reads a distance as its reciprocal: a distance set from the
host holds 10 s with no drift, then a real change is caught; with T5.2's rule put back the test fails
at the hold. `docs/DEVICES.md` "Control quirks" (the exposure mode reported as `none`, the focus
distance's reciprocal, the torch resetting the groups), `docs/RTC.md` §11, `docs/MANUAL-TESTS.md` and
`docs/USER-ACTIONS.md` "After T5.2a", the round report's items 5.2a.1–5.2a.4. Tests: 1,475 package
tests (1,472 before) and 941 app tests (930); the e2e 83 in 9.9 min; the initial bundle unchanged
(265.11 kB). **Open**: whether Chrome for Android refreshes `getSettings()` for a change the camera
makes on its own (every drift of the first week came after an apply); the unit of the Moto's focus
range; `setControl` reopens the camera only when the reading is `manual`, so a camera that names its
manual exposure `none` and refuses Auto would not be reopened (not seen in the events).

### T5.3 — the host's capture latency, measured per attempt (issue #67)

**Goal.** The lag of the host's own camera is known for every attempt and not only at the sync check,
the latency growth of 2026-10-09 is seen as it happens, and its cause is found and fixed, or
mitigated.

**Scope.** (1) **The evidence** is issue #67's: the MacBook's frames arrived about 75 ms later relative
to the cube from attempt 38 on in both sessions of the day (the lag 58 → 133 ms, the frame cadence 30.3
→ 29.3 fps, no gaps, no event), and recovered once in the evening when the phone's sync checks ran; the
phones' frames were unaffected; the same effect probably sits in the 2026-10-05 session. (2) **A latency
meter** in the capture pipeline (`packages/capture`): per frame, the delay from the camera's own timestamp
(`VideoFrame.timestamp`) to the host time the pipeline stamps the frame with, and from that to its encode;
their p50 and p95 per attempt in the clip's `video[]` entry (`captureLatencyMs: {p50, p95}`,
`encodeLatencyMs`; schema 2, additive, `docs/DATA-MODEL.md`) and in `clip.saved`; a `recording.latency`
event when the p50 drifts by more than 30 ms from its value at the camera's last sync check, and the word
`latency +75 ms` in amber on the preview's status line (the phone's own pipeline the same, reported in
`state`'s `latencyMs`, shown on the host's line of T5.1). (3) **A lag estimate from the motion, per attempt
and camera**: the capture worker measures each frame's motion inside the framing rectangle for the sync
check already (T4.3's meter); for every solve the host runs the same estimator over the solve's turns
(the cube's moves are the clapperboard: `clapperboard.ts`'s centroid estimator and trimmed spread of
T2.11 over all of them, or the motion-energy peak around the onsets if the estimator wants more
separated turns) and records `motionLagMs` and its spread in the clip's entry, for the laptop's clips in
this task and for a phone's where its `sync-motion` series over the solve is cheap enough (else noted
as a follow-up); the Timer page says when a camera's `motionLagMs` sits more than 30 ms from its
`syncResidualMs`. (4) **The cause**, as far as the meter on the MacBook shows it over forty attempts
(the ring buffer's eviction, the encoder's queue, the OPFS writes of an attempt's files, the remote
clips' transfer, GC): the fix if it is in the app (a bounded queue that drops a frame rather than
delays it; a stage moved off the capture worker), or a mitigation (a restart of the pipeline between
attempts when the latency has drifted, said on the status line), with the measurement in the Outcome.
(5) **Docs.** `docs/DATA-MODEL.md`, `docs/DIAGNOSTICS.md`, `docs/DEVICES.md` (the MacBook's latency over a
session, once measured), `docs/MANUAL-TESTS.md` "After T5.3": forty solves on the rig with the meter,
the words on the line, the recorded `motionLagMs` against the sync check's number.

**Acceptance.** Unit tests of the meter's statistics and the drift rule, and of the motion estimator on
synthetic frames with a known delay (a planted motion a known number of frames after each turn); the
e2e's recording has the fields; the forty-attempt run is the owner's, in the "After T5" round (T5.4).

**Outcome (2026-10-15).** As contracted, PR #70 (`Refs #67`: the cause is not found; the
instruments are in), with these choices. The work was begun by an agent cut off on 2026-10-10 (the
Opus weekly limit) with its 1,270 lines uncommitted, and finished by a second one from the same
worktree five days later; the inherited design was kept. **The meter** (`latency.ts`): per frame,
from its capture to its arrival in the capture worker (the host time the clips' frame times come
from) and from the arrival to its encoded chunk; the capture time is `VideoFrame.metadata().
captureTime` where Chrome fills it (`basis: 'capture-time'`), else the frame's `timestamp` measured
beyond the lowest `arrival − timestamp` seen on the track (`basis: 'timestamp'`), kept across pipeline
restarts so that a restart cannot hide a drift; p50/p95 in the per-second counters, in each clip's
entry (`captureLatencyMs`, `encodeLatencyMs`), in `clip.saved` and `remote.clip`; the counters also
say how many frames were already waiting when read, the encoder's queue and the page thread's delay
(`mainDelayMs`), so that a drift's place is read from them. **The drift**: the 10 s running median
more than 30 ms from its value at the camera's last check (`captureLatencyAtCheckMs`, in
`clock.cameras`) for 5 s: `recording.latency`, and `latency +75 ms` in amber on the line until it
returns. **The lag per clip** (`motion-lag.ts`): the motion of the frames averaged around all of the
solve's moves (10 ms bins from −150 to +300 ms, baseline and spread by median and MAD, a clear peak
at 3 spreads, refined by a parabola), `motionPeakMs` and `motionSpreadMs` per solve clip, anchored
to the check by the same estimator run on the check's own turns (`motionPeakAtCheckMs`):
`motionLagMs = offsetMs + motionPeakMs − motionPeakAtCheckMs`; the phone's solve motion travels with
its `cut-done` (at most 3,600 frames, about 60 kB), so the phones' clips get it too; the line says
`motion lag 133 ms (check 58)` in amber when it sits more than 30 ms from the check's. The solve
meter turns itself off above 3 ms per frame (a setting on the capture's config); it starts afresh
after a sync check. **The mitigation**: "Restart the recording when its latency drifts" (Settings →
Camera, on by default) restarts the pipeline once per drift, after the solve clip of an attempt the
drift held through (`recording.restarted`, a session note, `restarted` on the line); it restarts on
the meter's drift only, not on the motion lag, since a pipeline restart does not reopen the camera.
**The e2e's planted lag**: the check found 127.8 ms for 120 planted (the peak 123.3; the capture
latency 0.6 ms: the fake camera's delay is in the picture, so the meter rightly saw nothing); a solve
with 75 ms more came out at `motionLagMs` 220.3 and the word in amber, the next at 140.9 with none;
the difference 79.4 ms (73.2 in an earlier run); capture latency p50 0.8 ms on the timestamp basis
(the fake camera gives no capture time), encode p50 5 ms, no frame waiting, the encoder's queue empty.
**The suspects, as the code shows them**: the ring buffer's eviction, the cut, the encoder's queue,
the OPFS writes, the clips' transfer and the uploads all run after the arrival is stamped or on other
threads, so they can only delay frames before the worker if the stream passes through the page's
thread, which `mainDelayMs` and the waiting share would show; the 2026-10-09 cadence fell from 30.3
to 29.3 fps by the frames' own timestamps, which points at or before the timestamps, inside the
camera or the OS, where only the motion lag can see it; the phone's sync checks have no code path
into the host's pipeline (they paused the attempts for two minutes). The owner's round decides it:
`latency …` with the drift means after the timestamps (the counters say where; the restart clears
it); `motion lag …` without `latency …` means the camera, and "After T5.3" asks for the camera
turned off and on. **Bugs fixed on the way**: `clip.saved`'s `syncResidualMs` was always null (item
2.5.6 could never tick); a phone's minute clock record dropped the check's anchors. Tests: 1,472
package tests (1,421 before) and 930 app tests (909); the e2e 83 passed in 9.6 min. Bundle (raw):
initial unchanged (265.11 kB), `camera-device-page` 55.58 kB (54.15), `remote-cameras` 53.77 kB
(52.08), the shared chunk with `CameraService`/`RecordingService` 38.27 kB (32.60), `rtc` 30.49 kB
(29.52), the capture worker 26.93 kB, the clip worker 128.28 kB. **Open**: whether Chrome fills
`captureTime` for the FaceTime camera (`basis` in `clip.saved` will say); a restart cuts the next
attempt's scramble clip short when that scramble starts within a few seconds of the solve's end
(marked, noted, once per drift); if the round shows the delay inside the camera, the mitigation
should reopen the camera (not built); the MacBook's row in `docs/DEVICES.md` "Capture latency over a
session" waits for the round; the round report's items 5.3.1–5.3.5 came with this task.

### T5.6 — every phone's clips: a phone is who it is, not what it is called

**Goal.** Two or more phones paired in one session, whatever their names, each get a label of their
own, their own line and picture, and clips of their own for every attempt.

**The evidence (the owner, 2026-10-15).** "While I can connect two phones at the same time and see the
live feed on the laptop app, only the videos from the first phone are captured as the clips for the
solve and scramble." The code: the host puts a phone's camera into the session with the identity
`remote:<the phone's host label>` and the camera's browser name (`RemoteCamerasService`,
`SessionService.putCamera`, `@cubetrace/core`'s `labelFor` and `sameCamera`); the ThinkPhone and the
Moto g60 both say "Android phone" (the default host label of a phone) and "camera 0, facing back", so
they are one camera to the session: one label, `phone-rear`, and `RemoteCutsService` groups the cuts
by label and asks one phone. The diagnostics merge the two phones into one device "Android phone" for
the same reason (the round report of 2026-10-15 lists one phone with three builds).

**Scope.** (1) **`rtc`**: `DeviceInfo` (in `hello`, both roles) gains `id`, an installation id (a UUID
v4 made once per browser installation and kept in Settings; never in a record), and `model`, the
device's model where Chrome gives it (`navigator.userAgentData.getHighEntropyValues(['model'])` on
Android; null elsewhere); both additive within protocol version 1: a phone on an older build has
neither and is identified by its label as today, said in the Cameras section ("named only; update the
phone"). (2) **The host** identifies a phone's camera by `remote:<id>` (its label when there is no
id), so that `labelFor` gives a second phone `phone-rear-2` and a phone paired again in the session
gets its label back; the Cameras section, the pictures' captions and status lines, the clip viewer's
buttons and the session page name the phone by its label and model ("phone-rear-2 · moto g60");
`RemoteCutsService` asks every phone (one cut per label, as today, which is now one per phone). (3)
**The phone's default name** (Settings → This device) is its model when Chrome gives it ("moto g60",
"ThinkPhone by motorola"), else "Android phone" as today; the typed name still wins; the phone's
Camera page says its label in the session ("you are phone-rear-2 here"). (4) **The diagnostics**: the
events carry the installation id's first eight characters as `installation`, and the round report
tells devices apart by it (the Events table one row per phone, the items' facts the same); `docs/
DIAGNOSTICS.md`. (5) **Docs**: `docs/RTC.md` §1 (`hello`), `docs/DATA-MODEL.md` §6 (`cameras[].remote`
gains `model`; no id in any record), `docs/MANUAL-TESTS.md` "After T5.6": the two phones paired with
their default names, two pictures and two lines on the MacBook, four remote clips in every attempt,
the clip viewer's six buttons, the round report with two phones; `docs/CHANGELOG.md`.

**Acceptance.** Unit tests: two phones of one name and one camera name get `phone-rear` and
`phone-rear-2`, the same phone paired again gets its label back, a phone without an id is labelled by
its name; the cuts of an attempt go to both phones and both clips are stored under their labels; the
default name from the model. The e2e pair with two phone pages of the same default name (the fake
signaling and the synthetic camera, `remote-clips.spec.ts`): an attempt with four remote clips, the
two labels in the attempt's record and in the session's `cameras`, the two pictures in the grid.
Lint, unit and e2e green.

**Outcome (2026-10-15).** As contracted, PR #72, with these choices. `DeviceInfo` carries `id` (the
installation's UUID, `SettingsService.installationId`, made once and never in a record) and `model`
(`userAgentData.getHighEntropyValues(['model'])`; a phone's first call waits for it, 2 s at most, so
that every `hello` carries it); the host identifies a phone's camera by `remote:<id>`, so that two
phones named alike get `phone-rear` and `phone-rear-2` and each is cut and stored on its own.
**Labels survive a reload of the host's page**, where the ids are gone from memory: `identityName`
and `labelIn` in `session-service.ts` match, in order, the same installation known on the page and
the same camera name; else the same camera name and model; else, for remote cameras only, the same
name where one side has no model (sessions before T5.6); else a new label (`labelFor` in core is
unchanged; two phones of one model with no typed name can still swap after a reload: a typed name
on either avoids it). A camera's own label is a phone's by platform (`isPhone`), not by the word
"phone" in its name (the "moto g60" default would have made `laptop-rear`). Settings keep the model,
so the default name flips once per phone, from "Android phone" to its model, moving the camera picks
saved under the old name. A host-to-phone `label` message lets the phone's page say "you are
phone-rear-2 here". Events carry `installation` (the first eight characters) and `model`; the host's
`rtc.paired`/`rtc.connected` add `peerInstallation` and `peerModel`, `rtc.clock` and `remote.controls`
`peerInstallation`; the rules and the cloud-event schema allow them (an event from the new build
written before the rules deploy is refused once and dropped); the round report keys devices by label
and installation and prints the model. Found on the way: two phone pages in one e2e browser context
wrote the same staging index at once ("A FileSystemHandle cannot be moved to a destination which is
locked"), so one phone's clips were never staged: a development-only hook,
`cubetraceE2eRemote.stagingFolder`, gives each page its own folder (production builds ignore it).
Tests: 1,494 package tests (1,475 before) and 962 app tests (941); the e2e 84 in 10.1 min, the new
two-phone pair three runs in a row. Bundle (raw): initial 265.22 kB (265.11), `camera-device-page`
56.27 kB (55.57), `remote-cameras` 54.86 kB (53.79), `settings-page` 26.05 kB (25.43), core's
records chunk 85.42 kB (83.09); all JS +6.7 kB. **Open**: the model string Chrome gives for the
ThinkPhone (the docs guess "ThinkPhone by motorola"; the "After T5.6" round will say); the host's
reload with two phones of one model.

### T5.5 — the host's cameras, more than one

**Goal.** Every camera of the laptop that the owner turns on records clips of every attempt: the
built-in camera and a USB webcam together, and more if there are more; with the phones, four cameras
or more in every attempt.

**Scope.** (1) **`web`: one camera service per camera.** `CameraService` (one device, one stream, the
controls source, the framing, the sharpness meter, T5.2's watchdog) becomes the class of one open
camera, `HostCamera`, and a `HostCamerasService` keeps the list: Camera settings shows every video
device of the laptop with a switch of its own instead of the single selection (the first device on
by default, as today's choice; the resolution and the frame rate per device, persisted per device
label as the framings and the controls are), and the services that took the one camera
(`RecordingService`, `SyncService`, `CameraPreview`, the framing editor, the controls panel, the
sharpness meter, T5.3's meters) take each of them: a recording pipeline per open camera (its own
worker, ring buffer and encoder; its clips per attempt under the label the session gives the device:
`laptop`, `laptop-2`, by the browser's device id, as `labelFor` already does; the microphone with the
first camera's clips only, the others' clips without sound, `audio: false`, said once); a sync check
per camera (its own "Sync check" under its picture, its own entry in `clock.cameras`); a cell per
camera in T5.1's grid with its status line (host cameras first, then the phones; tiles on a phone
host as today); the camera device page (a phone) keeps one camera. (2) **The records** need no new
field: `cameras[]`, `video[]` and `clock.cameras` are per label, the file names by label (`laptop-2.
solve.mp4`); the clip viewer's buttons per clip as today (eight with two phones); the session page's
counts. (3) **The upload**: the files per attempt grow (a camera adds two clips and two frames
files: four cameras are 19 files with `gyro.json`); the functions' daily cap (3,000 files and 15 GB)
is raised to 8,000 files and 40 GB (confirmed by the owner on 2026-10-15: the storage may grow as
fast as the rig records, the bound being the GCP trial's US$ 300 credit; the bucket held 54 GB on
2026-10-15 after 13 days, growing 9.6–12.7 GB a day on the days with two cameras: 8.9 MB per laptop
clip, 12.4 MB per phone clip, about 43 MB per attempt; with four cameras about 85 MB per attempt),
the message naming the count; `docs/USER-ACTIONS.md` (the cap, the cost per month at the Standard
class, US$ 0.02 per GB-month in us-central1, and the lifecycle rule worth setting on the bucket by
the owner once the features are extracted from a session's clips: Nearline after 30 days, half the price). (4) **The load**: the stats of every pipeline on
its line; a notice once when a camera's measured frame rate stays under 80% of its nominal for 10 s
("two cameras may be more than this laptop encodes: turn one off or lower its resolution");
`docs/DEVICES.md` gets the MacBook's figures with two cameras once the owner measured them. (5)
**The e2e**: Chrome's fake camera flag with two devices (`--use-fake-device-for-media-stream=
device-count=2`, which lists `fake_device_0` and `fake_device_1`): both turned on, an attempt with
four local clips under `laptop` and `laptop-2` (and the phones' with the pair), a sync check on
each, the two cells, the second camera turned off mid-session (its later attempts without its clips,
the records right). (6) **Docs**: `docs/ARCHITECTURE.md`, `docs/DATA-MODEL.md` (the second camera's
clips without sound), `docs/MANUAL-TESTS.md` "After T5.5": the FaceTime camera and the USB webcam
with the two phones on the MacBook: eight clips in every attempt, the pictures, each camera's sync
check, the status lines over twenty minutes, the upload's count and the quota; `docs/CHANGELOG.md`.

**Acceptance.** Unit tests of the cameras list and its switches, the labels per device, the
pipelines per camera (clips per camera and attempt, the microphone on one), the sync check per
camera, the grid's cells; the e2e above; lint, unit and e2e green; the bundle's chunks noted.

**Outcome (2026-10-15).** As contracted, PR #73, with these choices. **The design**: `CameraService`'s
one camera became `HostCamera`, one per open device (its stream, own mode, controls, watchdog,
framing, sharpness); `HostCamerasService` turns `Settings.camerasOn` (one switch per device, by its
name; two devices of one name switch together; "turn on" with nothing on turns on the first device;
settings version 3 replaces `cameraOn`, still written for older builds) and `cameraModes` (the
resolution and frame rate per camera, Settings' own as the default) into cameras in device-list
order, closing an unplugged camera and reopening it on `devicechange` (a camera switched on but not
connected never falls back to another device: it stays listed "(not connected)");
`RecordingService` coordinates one `CameraRecording` per camera (its own workers, ring buffer,
encoder, T5.3's meters and restart), the microphone with the first camera only, moving to the next
when the first goes off; `SessionService.cameraLabels` gives `laptop`, `laptop-2` in list order from
the moment a camera opens; `SyncService` runs one check per camera, only the first due by itself,
the others started from their lines under the pictures; `CameraPreview` has one cell per camera,
then the phones'; `CameraService` stays the facade (the first host camera, or the phone page's
single camera); no new record fields. **The load notice** compares each pipeline's encoded fps with
its track's nominal rate (under 80% for 10 s while another camera records), once per recording run.
**The upload quota** is `QUOTA_FILES_PER_DAY=8000` and `QUOTA_BYTES_PER_DAY=40000000000` in
`functions/.env` (not `DAILY_CAP`, which caps the diagnostics events), deployed by the Firebase
workflow at the merge; the refusal names the counts ("7,990 files and 39.98 GB … of the 8,000 files
and 40 GB a day; this call asks 19 files and 85.2 MB more"); `MAX_FILES_PER_CALL` stays 33, enough
for seven cameras' clips. **The e2e**: Chrome's `device-count=2` is no use (`fake_device_1` sends Y16
frames the encoder refuses, and fake cameras never pass a sync check), so `syntheticCamera(page,
{devices})` lists named devices, each with its own canvas and planted lag: planting 60 and 150 ms,
the checks measured 68/169, 63/176 and 93/176 ms in three runs, the second camera's 15–25 ms further
above its planted lag than the first's (frames may queue behind two encoders; the owner's round with
the real rig will show whether it does the same); the new `host-cameras.spec.ts` once ran into T2.8's
second of stillness and now waits for the timer; no phone in that spec (`remote-clips.spec.ts` covers
the phones' clips, a unit test the cells' order). On a phone host, front and rear are now two
switches, but most Android phones cannot open both at once: the second shows its error and the first
keeps recording. `recording.stopped`, `recording.notice`, `clip.failed` and `audio.missing` name their
camera; `settings.changed` covers `camerasOn`; the round report's items 5.5.1–5.5.6. Tests: 1,496
package tests (1,494 before) and 980 app tests (962); the e2e 85 in 10.9 min; CI green on its second
attempt (the first failed only the known `remote-camera.cloud.spec.ts:33` flake, the third time on
2026-10-09–15). Bundle (raw): initial 265.24 kB (265.22), the shared camera-services chunk 46.62 kB
(39.50), `camera-panel` 23.48 kB (19.75), `camera-preview` 12.59 kB (10.81); all JS +19.6 kB.
**Open**: whether the MacBook encodes two 1080p30 cameras plus two phone previews (the load notice
will say; `docs/DEVICES.md`'s table waits for the "After T5.5" round); whether the switches should be
exclusive on a phone host; the quota went live at the merge.

### T5.4 — docs, "After T5", `0.5.0`

**Goal.** The rig's new eyes and hands documented and tried once, as a release.

**Scope.** `README.md` ("The desk rig": the equal pictures, the remote controls, the health line, what
to do when a phone runs hot: the live preview off, the screen dim, a stand away from the lamp, a break
between sets); `docs/USER-ACTIONS.md`; `docs/CHANGELOG.md` `0.5.0` and `package.json`; `docs/MANUAL-TESTS.md`
"After T5" (the whole rig once with the ThinkPhone and the Moto g60: the pictures, the controls from the
MacBook, a provoked drift, the health line over twenty minutes, the latency meter's words over forty
solves); the round report's checklist for T5.1–T5.3 (`functions/scripts/report.mts`, `docs/DIAGNOSTICS.md`
"After T5"); `docs/DEVICES.md`: the Moto g60's row (its camera, 1080 × 1920 at 60 nominal and 30
measured, about 5 Mbps; its lag about 30 ms by the video against 37 to 92 ms by its remote checks on
2026-10-09, the check matching 5 to 7 turns of 10 on it), and the MacBook's latency over a session.

**Acceptance.** Lint, unit, e2e and cloud suites green; the deployed footer reads `cubetrace 0.5.0`; the
tag by the owner.

**Outcome (2026-10-15).** As contracted, PR #74. Version 0.5.0 in every `package.json` and the
lockfile; the CHANGELOG's `## 0.5.0 — 2026-10-15` in the file's own style, with an empty Unreleased
above it; the footer `cubetrace 0.5.0`. `README.md` "The desk rig" rewritten for four cameras with the
heat routine, "Known limitations" updated (#67 open, #61 removed as closed, follow-ups (p)–(r)),
consent moved to phase 7; `docs/MANUAL-TESTS.md` "After T5" (eight items) with the round report's
items 5.4.1–5.4.8 (tests) and `docs/DIAGNOSTICS.md` "After T5"; `docs/DEVICES.md` with a "Phones as
remote cameras" table (the Moto g60's row beside the ThinkPhone's) and the cells for the round to
fill (the MacBook's latency over a session, the USB webcam, two cameras); `docs/USER-ACTIONS.md`'s
release and round; the read-through fixed `docs/RTC.md` (`withCameraLag`, not a stale
`withSyncResidual`; the watchdog in `HostCamera` since T5.5), `docs/DATA-MODEL.md`'s version notes
and examples, `docs/ARCHITECTURE.md` for phase 5; the docs' example builds at 0.5.0. **The cloud
e2e flake** (`remote-camera.cloud.spec.ts:33`, three times on 2026-10-09 to 10-15): there is no
second offer. The two pages are tabs of one browser and the app's Firestore uses
`persistentMultipleTabManager`, so they share one IndexedDB cache and each tab sees the other's
writes as soon as they are made, before the emulator has them (the SDK's `syncEngineApplyBatchState`
shows another tab's pending write to this tab's listeners); the phone took the host's answer from
the shared cache, the loopback connection opened milliseconds later, and the spec's REST read found
the document as the phone created it (`offered`, the answer null). A probe of Playwright's Chromium
141 with the caller's exact set-up, five times: the channel opened 5 ms after the answer and only
one `negotiationneeded` fired, none after the answer, the open, or the preview turning on and off;
an ICE restart (needs `failed`), a repeated call (a new peer document) and the token's
re-presentation (such a call) are ruled out; nothing involved changed after 10-04, so what widened
the window on 10-09 is unknown. The spec now polls (`expect.poll`) for the answered document, the
candidates and the closed pairing; the signaling writes an offer once (an identical resend writes
nothing), with a unit test that fails without it. Tests: 1,499 package tests and 980 app tests; the
e2e 85 in 11.1 min; CI green with the cloud suite. **Open**: the diagnostics' events cap (`DAILY_CAP`
5,000 a day: with the whole rig the MacBook writes about 20 events an attempt, so the cap is reached
at about 200 attempts a day while the owner does 250; documented, the owner told to do the round
within the day's first 150 attempts; raised to 12,000 by #75 the same evening, about 600 attempts); the releases' tags
stop at v0.3.0 (v0.4.0 on 16ad587 and v0.5.0 on c6e153b are the owner's); issue #60 (the preview
beside the host's) done by T4.3 and T5.1; for the round: the cause of #67, the ThinkPhone's Compute
Pressure API and model string, whether the watchdog sees a mode the camera changes by itself, whether
the MacBook encodes both cameras at 1080p30 beside two phone previews.

## Phase 6 task board — all the eyes at once

**What phase 6 delivers.** Two asks of the owner on 2026-12-30, the day the dataset's first copy
left the bucket (2,470 attempts in 29 sessions, 107 GiB, 2026-10-02 to 11-16): the clip viewer
shows every camera of an attempt at once, a grid played as one picture, with the two buttons above
it choosing the segment; and a native Android camera app, the phone's part of the rig reduced to
what the rig needs of it (pair, keep the clock, record, cut, send), to reach the Moto g60's 120
frames per second, which the browser's capture never gives (30 on that phone, `docs/DEVICES.md`; the
USB webcam gives the laptop 60 since T5.5). A second g60 is on the owner's desk for it.

**Decisions.**

- **The grid plays the attempt's clock, not a video's.** Every clip's place on the host clock is
  known: its first frame (`firstFrameHostMs` in the record, `t0HostMs` in its frames file,
  `docs/DATA-MODEL.md` §7 and §9) and its camera's lag (`syncResidualMs`, the clapperboard's). The
  picture of a clip at `t` seconds shows the world at `t0 + 1000·t − lag` on the host clock, so for
  the world's instant `W` the clip stands at `t = (W − t0 + lag) / 1000`: one master clock `W`, the
  players seeked to it, the cube following it. Nothing new in the records or the files: the grid is
  a presentation of what is there.
- **The native app is a camera and nothing else.** It speaks protocol version 1 as a phone of 0.5.0
  does (`docs/RTC.md` §1), for the messages a camera of the rig exchanges, and the host tells it from
  the web companion only by `hello.device.platform`. No timer, no cube, no scramble, no viewer, no
  upload: the host uploads, as it does for every camera.
- **Camera2, not CameraX, and the fps the HAL gives.** 120 fps is Camera2's constrained high-speed
  session (`CameraConstrainedHighSpeedCaptureSession`: a fixed fps range from the high-speed list,
  requests in bursts, two output surfaces, the 3A in auto); CameraX's high-speed path is experimental
  and hides the per-frame results. The target fps is what the phone's HAL lists for 1920×1080 (N0
  reads it), 60 of a normal session when it lists no high-speed range; a phone that lists neither is
  not a camera for this app.
- **The phone's clock is `SystemClock.elapsedRealtimeNanos()`**, in milliseconds as a float, for
  `pong`, `state` and the frames' times, as the web companion's is `performance.timeOrigin +
  performance.now()` (the host measures the offset either way, `docs/RTC.md` §4). A frame's time is
  its `SENSOR_TIMESTAMP` when `SENSOR_INFO_TIMESTAMP_SOURCE` is `REALTIME` (the same clock); with
  `UNKNOWN` the app records the capture results' arrival times fitted as the web capture fits them
  (`arrival`, `docs/DATA-MODEL.md` §9) and says so in the frames file.
- **Built where the Android SDK can be fetched.** The coordination container's proxy blocks the SDK's
  and the Maven repositories' hosts; GitHub Actions builds the APK (`android.yml`, on every push that
  touches `android/`), signed with a debug key, and the owner installs it with `adb install`. The app
  lives in this repository, under `android/`, beside the protocol it implements; a repository of its
  own can come later if the Gradle build weighs on the Node CI.
- **Viability before parity.** N0 (the owner, ten minutes) decides the fps; N1, the capture alone,
  decides whether the phone holds it for a session (heat, dropped frames, the encoder's throughput,
  the light that 8 ms of exposure leave); N2 builds the companion's subset only once N1's soak test
  passed. Found impossible at any step, the step's outcome says so and the phase stops there: a
  native 60 is not worth N2 while the webcam gives 60.
- **One key signs every debug build, and it is not in the repository.** A PKCS12 keystore made on
  2026-12-31 (the conventional `android` password and `androiddebugkey` alias of Android's debug keys)
  signs the APK in CI and on the owner's machine, so that a build installs over the one before (N1's
  CI signed each run with a new key: an uninstall, and the recordings lost, at every update) and so
  that the Firebase project knows the app by one certificate: its Android app
  (`io.github.shermam.cubetrace.camera`) was registered that day by the coordinator through the
  Firebase Management API with this key's SHA-1 (`E0:C4:9B:0E:CE:F1:88:1C:1B:01:F5:5E:D5:19:63:2B:47:87:51:30`)
  and SHA-256, which Google's sign-in checks. The key and the app's `google-services.json` live
  outside git (`android/keystore/` and `android/app/google-services.json` are ignored): on the owner's
  machine as files, and in the repository's Actions secrets `ANDROID_DEBUG_KEYSTORE_B64` (the keystore
  in base64) and `GOOGLE_SERVICES_JSON` (the file as it is), which `android.yml` writes into place
  before the build; the coordination container holds the coordinator's copies. A build without the two
  files still compiles and runs, signed with the machine's own debug key and without an account (the
  Gradle build applies the Google services plugin only when the file is there), so that a contributor
  needs neither. Another key (a release key, a new debug one) means its fingerprints added to the
  Firebase app (`docs/USER-ACTIONS.md`).
- **The phone's evidence goes to the cloud by itself.** The owner pulls nothing by hand after a round:
  the native app writes diagnostics events into `users/{uid}/events` as the web app does (schema 1, the
  same rules, the same round report) and sends the small files of each recording (the CSV, the report,
  the frames files, its own log; never an MP4, never a picture) into the account's folder of the
  bucket, `users/{uid}/diagnostics/…`, through a signed URL of a new function, under the account's
  daily quota; the coordinator reads a round with `npm run round-report` and `gcloud storage ls`.
- **Sign-in on the phone is Google's, through Credential Manager**, into the same Firebase account as
  the host (the rules want one account on both devices); the account's record `users/{uid}` is the web
  app's to create, and the phone writes nothing to it but its subcollections.

| Id | Task | Depends on | Status |
|---|---|---|---|
| T6.1 | `web`: the clip viewer as a grid played as one: two segment buttons, every camera's clip of the segment in a grid, one transport (play, pause, scrub, step, speed, the sound of one tile), the attempt's clock as the master, the cube following it | T5.5 | ✅ 2026-12-30 (#76) |
| N0 | the Moto g60's Camera2 capabilities, read with `adb shell dumpsys media.camera` by the owner: the high-speed configurations, the normal fps ranges and the timestamp source, into `docs/DEVICES.md` | — | ✅ 2026-12-30 (the owner's dump: 1080p at 120 and 720p at 240 listed, timestamps REALTIME) |
| N1 | `android`: the capture alone: preview, recording at the camera's best fps with every frame's time, MP4 and frames files on the phone, the soak test and its report | N0 | ✅ 2026-12-31 (#77) |
| N2a | `android` + `functions`: sign-in with Google, one signing key for every build, and the phone's evidence into the cloud by itself: diagnostics events as the web app's and each recording's small files (CSV, report, frames files, the app's log) into the bucket through a new signed-upload function | N1 | ✅ 2026-12-31 (#78) |
| N2b | `android`: a camera of the rig: pairing, the data channel, the clock answers, state and thumbnails, cuts and clip transfer, the sync check's frames, the label; the host's small changes if any | N2a | ✅ 2026-12-31 (#79) |
| N3 | the host with a 120 fps camera (the sync check's bounds, `docs/DEVICES.md`'s cells, "After N3" in `docs/MANUAL-TESTS.md`), the desk rig with two phones, `0.6.0` | T6.1, N2b | ✅ 2026-12-31 (#80) |
| N4 | `android` + `rtc` + `web`: the capture mode (1080p120, 720p240, 60) switchable while paired, on the phone and from the host's panel as the other controls; the phone's temperature in `state` and on the host; the clips' lag when the check found no peak; the two-phone session's stalls read | N3 | ✅ #81 |
| T6.2 | `capture` + `core` + `web`: the sound in step: the laptop clips' audio placed 0.9 s early in the day session (26 ms at night) found and fixed at the capture; the audio's own lag measured per clip from the cube's clicks (`audioLagMs`); the viewer plays the sound on the world's clock as it shows the pictures | T6.1, N4 | ✅ #82 |

Waves: T6.1 first (one agent); N0 by the owner meanwhile; N1 → N2a → N2b → N3, one agent at a time.

### T6.1 — `web`: the clip viewer as a grid played as one

Today the viewer shows one clip at a time, chosen among up to eight buttons ("Scramble · laptop",
"Solve · phone-rear · moto g(60)", …), with the cube under it following that clip. The owner's ask:
all the cameras at once, in sync, and only the segment to choose. Contract:

(1) **The buttons.** Above the pictures, two buttons in a group, "Scramble" and "Solve"
(`data-testid="clip-segment"`, `data-segment`, `aria-pressed`, as today), the solve chosen when it
has a clip, the scramble otherwise; a segment with no clip at all has its button disabled, with a
title saying so. The per-clip marks ("late", "in the cloud") move to the tiles.

(2) **The grid.** Every clip of the chosen segment, one tile per camera, in the session's camera
order (`cameras()`: the host's first, the phones after), one column on a phone-width viewport and two
columns from the laptop's width, so that four cameras are a 2×2; one clip alone fills the width as
today. A tile is its video (`<video>` with `playsinline`, `preload="auto"`, no native controls) and a
caption: the camera's name (`nameOf`), the picture's size, the frame rate from the frames file's
intervals (the median, one decimal) and the marks. A clip whose MP4 left the device (`local ===
false`) is a tile with "In the cloud" and the caption, no video; one whose file cannot be read says
the error in its tile; the others play on.

(3) **The master clock.** `W`, the world's instant on the host clock. Each tile's wanted time is
`(W − t0 + lag) / 1000` seconds, `t0` the clip's `firstFrameHostMs` and `lag` its `syncResidualMs`
(0 when null; `motionLagMs` is not used here: the viewer shows what the record says the clips' lags
are, as the moves list does). While playing, `W` advances with `performance.now()` times the speed,
from a `requestAnimationFrame` loop; a tile is seeked when it stands more than half a frame of its
own rate (the median of its `dtMs`) from its wanted time; a tile whose wanted time is before its
first frame or after its last shows that frame, paused. A pure module, `clip-sync.ts` beside
`clip-viewer.ts`, holds the arithmetic: the extent of a segment's clips on the host clock (the
earliest first frame to the latest last frame), a tile's wanted time, whether it needs a seek, the
step of a frame; tested on its own.

(4) **The transport.** One row under the grid: play/pause (Space), a scrub bar over the extent
(seeking every tile), a step of a frame back and forward (`,` and `.`: a frame of the fastest tile),
the speed (0.25, 0.5, 1), and the sound: one tile's audio on, the laptop's clip by default (the raw
microphone of T2.12), a select to choose another tile or none. The keys work while the dialog is
open and no control has the focus, and the Timer's own Space, which arms an attempt, must not fire
while it is. Clicking a move in the list seeks `W` to it (`seek`, as today but in world time).
Playback ends paused at the extent's end.

(5) **The cube.** `ClipCube` follows `W`: the moves and the gyro samples are placed on the host
clock as today (`clipMoves`, `orientationAt`), but their reference is the segment's extent, not one
clip, so `sync(seconds)` takes the time into the extent; everything else of T3.8 and T3.10 (the
orientation, the mirror, the presets, the drag, "Re-zero", "Raw", the choice saved per camera)
unchanged. The choice saved per camera is the first tile's camera (the host's), which the help line
says.

(6) **Reading.** The segment's clips are read together (`ATTEMPT_FILES`, as `read` does for one),
their object URLs revoked when the segment changes or the dialog closes; the dialog opens on the
solve with the tiles appearing as their files come, the transport enabled once every readable tile
has `loadedmetadata`. Download unchanged (every clip of the attempt).

(7) **Tests.** Unit: `clip-sync.ts` (the extent, the wanted times with and without lag, the seek
rule at the tiles' own rates, the step); the component's spec updated and extended with the fakes it
has (two buttons; a tile per camera; a cloud tile; the master clock driving the tiles' `currentTime`
and the cube; the sound's select; the keys). End-to-end: `session-clips.spec.ts`,
`remote-clips.spec.ts`, `recording.spec.ts`, `sync-check.spec.ts` and the helpers in
`timer-views.ts` updated for the two buttons and the tiles, with a check that the tiles'
`currentTime`s agree to within a frame after a seek and after a second of playing;
`docs/MANUAL-TESTS.md`'s lines about the viewer's four or eight buttons rewritten (the T4.2 and T5.5
items, "After T5").

(8) **Docs.** `README.md`'s viewer paragraph, `docs/ARCHITECTURE.md` where it describes the viewer,
`docs/CHANGELOG.md` (Unreleased). (9) **Nothing else.** No version bump, no new dependency, no change
to the records or the files, `CUBE_TO_PLAYER` and the viewer's choice format unchanged; the
single-clip view goes (a close look is the tile's own fullscreen, `requestFullscreen` on a double
click).

Acceptance: the owner records three solves in the rig (the two host cameras, a phone if at hand) and
opens one: the solve plays in sync across the tiles, the cube's turns fall on the pictures' turns as
before, the scramble button switches every tile, the keys work; `npm run lint && npm test && npm run
build && npm run e2e` green; CI green.

**Outcome (2026-12-30, #76).** As contracted, with these additions. The seek rule alone did not play:
a seek of a playing video takes 50 to 100 ms while the clock goes on, so the tile lands late by more
than half a frame and is seeked again (about 110 seeks per tile in 7 s with four 1080p clips); so for
1.5 s after a seek a tile catches up by `playbackRate` (within a fifth of the speed, `catchUpRate`),
and for the first 300 ms after Play the clock follows the videos as they start, then leads them: at
most one seek per tile as it starts and one as its clip ends, the tiles within half a frame once
settled (`clip-sync.ts`, tested on its own; the end-to-end check in `remote-clips.spec.ts`: the tiles
within a frame of one another after a seek and after a second of playing, at most 3 seeks each). The
extent runs from the earliest first frame less its camera's lag to the latest last frame less its
lag, so a single clip's times are the ones the viewer showed before; a paused tile goes exactly to
its wanted time, so that a step always changes the frame; a step follows the fastest tile's own frame
times. The Timer page's keys (Esc, Delete, N; it has no Space) do nothing while the viewer is open;
the dialog takes the focus when it opens and keeps it after a mouse click on a button, so that Space
never presses Close. The sound select lists only the clips with sound, the laptop's on by default
(the viewer used to open muted). `playwright.config.ts` reads `CUBETRACE_E2E_CHROMIUM`, the path of a
Chromium already on the machine, for a container that cannot download the pinned one (unset in CI;
the fake-camera specs set their own `launchOptions`, which replace it whole, so those need
`PLAYWRIGHT_BROWSERS_PATH` pointing at links to it). In the coordination container, with its Chrome
158 in place of the pinned Chromium 141, 8 end-to-end tests fail on `main` too (this Chrome encodes
H.264 where the tests expect VP9, and offsets the fake microphone's timestamps); CI, with the pinned
browser, is green. Left for the owner: the three solves in the rig ("After T6.1" in
`docs/MANUAL-TESTS.md`), watching for a tile stuttering in the first second after Play, the C930e's
60 fps one above all; and whether the sound on by default is wanted.

### N0 — the g60's Camera2 capabilities (the owner)

With the Android platform tools installed (`brew install --cask android-platform-tools`), USB
debugging on (Settings → About phone → tap "Build number" seven times → System → Developer options →
USB debugging), the phone on a data cable and the prompt on it accepted:

```
adb devices
adb shell dumpsys media.camera > g60-camera.txt
grep -n -i -A6 'availableHighSpeedVideoConfigurations\|aeAvailableTargetFpsRanges\|timestampSource' g60-camera.txt
```

What decides: a high-speed configuration of 1920×1080 at [120, 120] (N1 at 120); else a normal
range reaching 60 (N1 at 60, and the phase's go or no-go the owner's); else nothing.
`android.sensor.info.timestampSource` (0 `UNKNOWN`, 1 `REALTIME`) decides the frames' clock (the
decisions above). The three outputs go into `docs/DEVICES.md` under the Moto g60 and the whole file
into `docs/devices/`.

**Outcome (2026-12-30).** The owner's dump, in `docs/devices/2026-12-30-moto-g60-dumpsys-media-camera.txt`
and read in `docs/DEVICES.md` ("Camera2 of the Moto g60"): the rear main camera "0" (LEVEL_3,
CONSTRAINED_HIGH_SPEED_VIDEO and MANUAL_SENSOR among its capabilities) lists 1920 × 1080 at [120, 120]
in bursts of 4 and 1280 × 720 at [240, 240] in bursts of 8 among its high-speed configurations, a
fixed [60, 60] among its normal ranges, AF OFF among its focus modes, AE and AWB locks, and
`SENSOR_TIMESTAMP` on the boot clock (REALTIME, every camera). So N1 goes at 1080p120 on camera "0",
with 720p240 as a second mode measured in the soak, and the frames' times need no arrival fit; what
the high-speed session leaves of the manual controls is N1's to find on the device.

### N1 — `android`: the capture alone

Scope: `android/` (Kotlin, Gradle with the current Android Gradle Plugin, minSdk 29, the current
targetSdk), one module `app`, one Activity. Contract: (1) **Preview and session.** Camera2: the rear
camera (`LENS_FACING_BACK`, the main one), a constrained high-speed session at 1920×1080 at the
highest fps the HAL lists for that size when it lists one, else a normal session at the highest
range (N0 read camera "0": 1920×1080 at [120, 120] in bursts of 4, and 1280×720 at [240, 240] in
bursts of 8, which the app offers as a second mode, measured in the soak too); the preview on a `SurfaceTexture` of the app's own GL pipeline (rendered to the screen; the
same texture downscaled to 64×36 and read back each frame gives the motion and sharpness metrics N2
needs, so the pipeline is built here: the two surfaces of a high-speed session are this texture and
the encoder's), the encoder on `MediaCodec`'s input surface. (2) **Recording.** H.264 (HEVC where
the encoder's 1080p rate allows it, the choice logged), 12 Mbps at 120 fps (the web app's 4 Mbps are
at 30), a keyframe every second, into MP4 files by `MediaMuxer` of 60 s each while Record is on;
beside each file a frames file of schema 2 (`docs/DATA-MODEL.md` §9: `t0HostMs` here the phone's own
clock, as the web companion's staged clips have it before the host converts them; `dtMs` from
`SENSOR_TIMESTAMP`, rounded as the section says; `keyframes`; `arrival`; `app`), `camera:
"phone-rear"`, `segment: "soak"`; a frame the encoder dropped shows as a double interval, never as an
invented frame. (3) **The meter.** On screen and in a CSV per recording (`soak-<start>.csv`, a row
per second): the fps the sensor timestamps say, the frames dropped (gaps over 1.5 intervals), the
encoder's queue and its latency (input to output, the second's median and p95), the thermal status
(`PowerManager.getCurrentThermalStatus` and its listener), the battery level, the GL read-back's
cost. (4) **The soak.** Documented in `android/README.md`: 30 minutes of recording at the target fps
on the g60 on its tripod, the cube under the ring light; what passes: no thermal status above
`MODERATE`, under 0.1 % of the frames dropped, the encoder's p95 latency under 100 ms, the picture
of a 10 tps burst without the blur the 30 fps clips have. (5) **Tests.** JVM (no device in CI): the
frames file writer against `docs/DATA-MODEL.md` §9 (the rounding that never drifts), the gap
detector, the CSV; the Gradle build and the tests in `android.yml`, which uploads the debug APK as
an artifact of the run. (6) **Nothing else.** No sign-in, no network, no protocol; no change outside
`android/` and the workflow but `docs/PLAN.md`'s status and `docs/DEVICES.md`'s cells (the owner's,
after the soak).

Acceptance: the APK from CI installs on the g60 (`adb install`); a 30-minute soak at the fps N0
found, with its CSV and its files; the frames files parse with `cubetrace-ml`'s reader (`validate`),
their fps read from the intervals; the owner's verdict on the picture.

**Outcome (2026-12-31, #77).** The g60 holds 1080p120. The owner's first recordings (2026-12-30, the
room's LED light at night): 3 min 34 s at 1080p120 gave 25,800 frames, none dropped, intervals of 8.3
and 8.4 ms, the encoder's p95 at 86 ms, the battery at 36.4 °C, the frames' times matching the 6,450
capture results measured to 0.001 ms; 1 min 42 s at 720p240 dropped 144 frames (0.58 %) in whole
batches between seconds 80 and 99, absent from the capture results too (lost before the encoder: the
HAL gives the encoder's stream 48 buffers, six batches at 240, and the encoder's p95 rose to 124 ms),
and showed the lamp's 120 Hz over the whole frame (2 to 9 % of the luminance by a per-pixel spectrum;
gone at 120 fps, whose 8.23 ms of exposure integrate the cycle: daylight or a battery light for 240).
Three lessons of the first APK on the phone: a high-speed batch must target both surfaces from the
start (batches to the preview alone exhaust its 8 buffers in one burst: a black preview and `wait for
output buffer return timed out`), so every batch feeds the preview and the encoder, and the encoder's
frames are dropped unwritten while Record is off; the framework synthesizes the timestamps of a batch's
frames but the first, so a frame's time is the encoder's presentation time mapped onto the sensor clock
and checked against the results it has; a listener is unregistered once (`Registration`). Over the
contract: Lock (an AF trigger, then AE and AWB locked; AF off with a distance as an experiment), the
encoder's format and bit rate as settings under a long press (HEVC at 12 Mbps the default, the hardware
encoder `OMX.qcom.video.encoder.hevc`), a CHECK for the light and columns for focus, exposure and ISO in
the CSV, since at night the 3A sat at the exposure ceiling (8.23 ms, ISO 1600) with the focus hunting
between 3.5 and 14.3 dioptres. The contracted 30-minute soak, the Lock test and the encoders'
comparison at 720p240 are the owner's daylight round (`android/README.md`, "The soak"); the owner judged
the capture viable on these recordings and asked for the companion at once, so N2a starts before it.
Carried: the AF hunt (Lock to test), the 240 mode's drops, and the CI's APK signed with a new key each
run, which N2a ends with the project's key.

### N2a — `android` + `functions`: sign-in, one key, and the phone's evidence into the cloud

The account on the phone, and the end of pulling files by hand: after this task the coordinator reads
a round of the native app from the cloud alone. Contract: (1) **The build.** `android/keystore/
debug.keystore`, when the file is there, as the `debug` signing config of `app/build.gradle.kts`
(store and key password `android`, alias `androiddebugkey`; the decisions above), so that CI and the
owner's machine sign alike and a build installs over the one before, the machine's own debug key
otherwise; the `com.google.gms.google-services` plugin applied only when `android/app/
google-services.json` is there (a build without it compiles, runs and records, with the account's
features off and the screen saying so); the Firebase BoM with `firebase-auth` and
`firebase-firestore`, `firebase-functions` for the callable, Credential Manager
(`androidx.credentials`, `androidx.credentials:credentials-play-services-auth`) and
`com.google.android.libraries.identity.googleid`; the `INTERNET` permission; `versionName` stays the
root package's version. `android.yml` writes the two files from the repository's secrets
`ANDROID_DEBUG_KEYSTORE_B64` and `GOOGLE_SERVICES_JSON` before the build, and says in the log, not
as a failure, when a secret is missing (a fork's run has none). (2) **Sign-in.** Google through Credential Manager (`GetSignInWithGoogleOption`
on the button, the web client id the plugin generates as `default_web_client_id`; the bottom-sheet
`GetGoogleIdOption` may come first, the button the fallback on `NoCredentialException`), the id token
into Firebase Auth (`signInWithCredential`), kept across starts by the SDK; a Sign out; the account's
email on the status line, and the screen's state when signed out (Record works signed out: the
capture never waits for the account, the evidence does). The phone writes nothing to `users/{uid}`
itself: the web app creates the record, and the rules refuse other fields anyway. (3) **The device.**
An installation id, a UUID v4 made once and kept in the app's preferences (as the web's T5.6 one),
whose first eight hex digits are the events' `installation`; a device name in the preferences,
`Build.MODEL` by default (the label the host will know the phone by in N2b); the events' `device` is
`{label, platform: "Android", installed: true, installation, model}`, `model` from
`Build.MANUFACTURER` and `Build.MODEL` cut to 100 characters, and `app` is `BuildConfig`'s version
and commit. (4) **The events.** Documents of `users/{uid}/events` as `docs/DATA-MODEL.md` §10 and
the rules have them, built by one class that holds every bound (schema 1, the id as 13 digits, a
dash and 8 hex digits, `kind` dotted lowercase of at most 64 characters, `data` of at most 32 facts,
texts cut to 500 characters, numbers, booleans, null, one level of nesting, what looks like a MAC
address or an email scrubbed), written in batches (5 s after the first, at 20, and when the app goes
to the background) through the Firestore SDK, whose offline persistence (on by default on Android)
carries a batch written offline; signed out, the events wait in memory (the last 500) for a sign-in
during the process's life; a cap of 5,000 a device writes in a local day, past which only the
`error.*` kinds go; a write the server refuses is logged once and dropped. The kinds, each added to
`docs/DIAGNOSTICS.md`'s catalogue with its facts: `app.start` (`previousVersion`, `previousCommit`,
`updated`, `firstStart`, `sdk`: the API level, `modes`: the HAL's list as one text, `realtimeTimestamps`),
`account.signin` (`outcome` `ok`, `resumed`, `failed`; `code`), `account.signout`, `camera.on`
(`mode`, `width`, `height`, `fps`, `encoder`, `batch`), `camera.off` (`why`), `recording.started`
(`camera: "phone-rear"`, `segment: "soak"`, `codec`, `bitrate`, `width`, `height`, `fps`, `folder`),
`recording.minute` (once a minute of a recording, from the CSV's rows of that minute: `minute`,
`fps`, `dropped`, `droppedShare`, `queueMax`, `latencyP50Ms`, `latencyP95Ms`, `thermal`,
`batteryPercent`, `batteryCelsius`, `light`, `exposureMs`, `iso`, `focusDioptres`, `readBackMs`,
`segments`, `lock`), `recording.stopped` (`why`, `seconds`, `frames`, `dropped`, `verdict`,
`checks` as one text, `files`, `bytes`, `folder`), `recording.lock` (`stage`), `diagnostics.sent`
(`folder`, `files`, `bytes`, `ms`, `tries`), `diagnostics.failed` (`folder`, `reason`, `files`,
`tries`) and `error.app` (`where`: `camera`, `encoder`, `recorder`, `signin`, `diagnostics`;
`message`; what today goes to `Trace` as an error). (5) **The files.** A callable
`signDiagnosticUpload` beside `signUpload` (`functions/src/diagnostics.ts`, exported from
`index.ts`): `{folder, files: [{name, bytes, contentType}]}` → `[{name, url, headers, expiresAt}]`,
the folder `<installation>/<recording>` (8 hex digits, a slash, the recording folder's name as the
phone makes it, `soak-<yyyyMMdd-HHmmss>`, or `app-<start>` for a log sent without a recording), the
names without a path and of the kinds `.csv`, `.txt`, `.json`, `.log` (`text/csv`, `text/plain`,
`application/json`), at most 32 MB each and 64 a call, the object key
`users/{uid}/diagnostics/{folder}/{name}`, the bytes and the files counted in the account's day
quota in the same transaction `signUpload` uses (`reserve`; one cap governs the account), the
signature 15 minutes, every refusal an `HttpsError` saying what is wrong; no confirm step: the
bucket's listing is the truth, and the phone's `diagnostics.sent` says what it sent. `functions/
.env` gains nothing; `deploy.test.ts` knows the new export; `firebase.yml` deploys it on merge. On
the phone: `Trace` writes its lines to a file beside logcat too (`log-<start>.txt` in the app's
files, one per process start, at most 5 MB, the oldest file deleted past 20); when a recording stops
and its report is written, the recording's folder is queued: its report, its CSV, every frames file,
and a copy of the process's log so far (never an MP4: the MP4s stay on the phone for `adb pull` and
for N2b's cuts); a `pending.json` in the folder names what is still to send; the sender asks the
function, PUTs each file with `HttpURLConnection` and the headers returned, three tries with a
backoff, goes on at the next start and when the network returns, and never blocks the capture (its
own worker at the lowest priority, idle while a recording runs, so that the encoder's throughput is
never shared with an upload);
"Send diagnostics" on the screen sends the process's log now, as `app-<start>`. (6) **Reading.**
`functions/scripts/report.mts` takes the native device as it takes a phone (`platform` `Android`,
`installed` true, told apart by `installation`) and lists the new kinds under it with their counts
and the last `recording.stopped` verdicts; `docs/DIAGNOSTICS.md` gains "The native app's evidence":
the kinds, and how the coordinator reads the files (`gcloud storage ls -r
gs://cubetrace-data/users/<uid>/diagnostics/`, `gcloud storage cp`) beside the round report. (7)
**Tests.** JVM: the event builder (the bounds, the scrubbing, the id, a batch's shape), the device
facts, the pending queue over a fake signer and a fake transport (a send, a refusal, a retry with
its backoff, a resume at start, the cap), the log file's rotation; `functions`: vitest for
`signDiagnosticUpload` (the argument parsing and its refusals, the key, the quota's reservation and
its refusal, the limits), `deploy.test.ts`; `npm run test:rules` still green (the rules do not
change). The CI builds the APK with the project's key. (8) **Docs.** `android/README.md`
(Install: over the previous build from now on, one uninstall at this update since the key changed;
Sign in; What leaves the phone, and what never does; the shared key), `docs/DATA-MODEL.md` §10 (the
native device in the events; the diagnostics objects' prefix, which no record names),
`docs/DIAGNOSTICS.md`, `functions/README.md` (the function, its limits), `docs/USER-ACTIONS.md` (the
Firebase Android app and its fingerprints, registered by the coordinator on 2026-12-31; how a new
key's fingerprints are added), `docs/CHANGELOG.md` (Unreleased). (9) **Nothing else.** No pairing,
no data channel, no protocol (N2b); no upload of MP4s; no change to the web app; the quota's limits
as they are.

Acceptance: with the two secrets in the repository (the owner's, `docs/USER-ACTIONS.md`), the owner
installs the APK from CI on the g60 (an uninstall first, this once), signs in
with the account of the host, records a minute and leaves the phone online: within a few minutes the
round report lists the phone's events (`app.start`, `account.signin`, `camera.on`,
`recording.started`, `recording.minute`, `recording.stopped`, `diagnostics.sent`) and the bucket
holds the recording's report, CSV, frames file and log under `users/<uid>/diagnostics/`, without
the owner pulling anything; a second APK installs over the first without an uninstall; CI green and
`firebase.yml` deployed the function.

**Outcome (2026-12-31, #78).** As contracted, with these choices and deviations. Versions: Firebase
BoM 34.19.0 (auth 24.2.0, firestore 26.6.0, functions 22.1.1), Credential Manager 1.6.0, googleid
1.2.0, the Google services plugin 4.6.0; Firebase 35 and googleid 1.2.1 resolve but are compiled with
Kotlin 2.4, whose metadata the built-in Kotlin of AGP 9.5.3 (2.2) does not read. The sign-in is the
button's sheet alone (`GetSignInWithGoogleOption`); Sign in and Sign out rest while a recording runs
(the sheet opens over the app, and leaving it ends the recording); the device name has its preference
and its default, no field on screen yet. `ACCESS_NETWORK_STATE` added, for the sending to resume when
the network returns; `recording.minute` also for the unfinished last minute, with a `seconds` fact;
`latencyP50Ms` and `latencyP95Ms` are the per-second medians of the latency from the sensor's
timestamp to the encoder's output. The round report keeps the native app's events out of the web
checklists (its `app.start` would tick "installed from Chrome") and knows the device by its `sdk`,
`batch` or `folder` facts or by the kinds only it writes; a window holding only its `error.app` still
reads as a web phone. After the independent review, beyond the contract: a refusal that Google's
provider reports as a cancellation (the likeliest first failure: a fingerprint not registered) is said
on screen and in the log; the sending resumes when the screen comes back, since a network the system
blocked meanwhile is not a new one and no callback announces it; a folder whose PUTs keep failing is
reported and skipped rather than blocking the newer ones, while a refusal of the function or a network
failure still stops the sweep; and the recordings an earlier start left unfinished (a crash) are queued
at the next start with the log of the start that made them (`core/Orphans.kt`, a pure function), which
also sends the recordings of a build without an account once one has it. Verified in CI with a made-up
key and config in a temporary commit (squashed away): the plugin's resource is generated and the APK's
certificate is the key's. Not yet verified, the owner's first run: Credential Manager on the g60 under
the registered fingerprint, the Firestore writes against the live rules, `signDiagnosticUpload`
deployed and called, the PUT to the signed URL. The sending lasts only as long as the process does (no
WorkManager): the app stays open after Stop until the line says the files are there.

### N2b — `android`: a camera of the rig

The companion's subset, over the capture of N1 and the account of N2a. Contract: (1) **Pairing.** The
host's QR (scanned with the camera; ML Kit's barcode scanner or ZXing, the choice said) or the typed
code (`docs/RTC.md` §5: `parsePairingInput`, `normalizeToken`), the token checked and the peer documents
written as `docs/RTC.md` §5 and `docs/DATA-MODEL.md` §10 have them, with the account N2a signed in; the
app leaves as the web companion does. `hello.device.platform` is a value the web companion never sends
(its is the browser's platform name): `android-native`, by which the host tells the two apart.
(2) **The channel.** WebRTC's data channel from a maintained prebuilt libwebrtc
(`io.github.webrtc-sdk:android` or `io.getstream:stream-webrtc-android`, the one chosen named with
its version and why), the signaling as `webrtc.ts` does it; the messages of `docs/RTC.md` §1 as a
camera sends and receives them: `hello` (`platform: "android"`, the installation id kept in the
app's preferences, the model, `app`, the camera as `parseCameraInfo` reads it, with the fps N1
records at), `pong` at once, `state` every 2 s (`thermal` from the thermal status: `ok` under
`MODERATE`, `throttled` from it; `pressure` null; `fps`, `sharpness`, `battery`, `recording`,
`pendingClips`, `latencyMs`), `thumbnail` every 2 s while `preview` is on, `clock` shown, `label`
kept, `cut` with `cut-done` or `cut-failed`, the file transfer as the sender (`file-begin`,
`file-chunk` with the 13-byte header, `file-done` with the CRC-32, `file-resume` honoured,
`file-abort`), `clip-ack` (the staged clip deleted), `controls` with what Camera2 gives in the
session's mode (in a high-speed session the 3A are auto: the controls reported as `none` or the auto
mode, and `set-controls` answered `controls-failed` for what the mode cannot do), `sync-start` and
`sync-stop` with `sync-motion` and `sync-meter` from the GL read-back's metrics, `leave`. (3) **The
cuts.** A ring buffer of the encoder's output (two minutes at the recording's bit rate, in memory or
in files), the cut of a window in the phone's clock (`fromRemoteMs`, `toRemoteMs`) at keyframe
boundaries as the web capture cuts (`docs/RTC.md` §9: the window widened to the keyframe before, the
start's truncation said in `clip`), muxed into an MP4 with its frames file, staged until `clip-ack`,
offered again over each connection. (4) **Protocol fixtures shared with the TypeScript.** The message
examples of `packages/rtc/src/protocol.test.ts` and the CRC-32 and chunk-header vectors of
`crc32.test.ts` and `transfer.test.ts` exported into JSON under `packages/rtc/fixtures/` by a script,
read by both test suites, so that the two implementations agree by test. (5) **The host.** No change
expected; where one is needed (a bound on `fps` or `fpsNominal`, a field's range), it is small and
in this task. (6) **Tests.** JVM: the codec against the fixtures, the transfer's sender with a fake
channel (resume, abort, the CRC), the clock answers, the cut's window arithmetic; the manual round:
the owner's first session with the laptop host and the native g60, in `docs/MANUAL-TESTS.md`
("After N2"). (7) **Nothing else**: no upload, no timer, no sessions of its own; the protocol's
version unchanged.

Acceptance: a real session in the rig with the native g60 paired: its clips in the attempts' folders
with frames files at the fps N1 found, `t0HostMs` converted by the host, the host's sync check of it
passing with a lag in the range the web companion's gave on this phone (about 30 ms), the attempt
uploaded with its files; CI green.

**Outcome (2026-12-31, #79).** As contracted, with these choices and deviations. libwebrtc from
`io.github.webrtc-sdk:android` 150.7871.10 (LiveKit's prebuilt: pure Java, so no Kotlin metadata
clash; GetStream's last release is of 2025-09; the ARM ABIs only, the debug APK about 46 MB); the QR
code through Google Play services' code scanner (`play-services-code-scanner` 16.1.0: its own screen,
no camera permission or second camera session of ours; the first scan may download its module). The
ring holds the encoder's raw frames, not MP4 segments: files of 10 s, the last three minutes (about
270 MB at 12 Mbps) on the app's storage with the index in memory, because an open MP4 cannot be read
and segments would have forced a close at every cut and a demux; while paired no MP4 or frames file
goes to the recording's folder, and the soak is unchanged. `sync-motion.arrivalMs` is the frame's
sensor time, not its delivery, because the clips' `t0` is the sensor timestamp: the lag the host
measures is the lag of the clips' times, expected under the web companion's 30 ms on this phone. A
host's `set-controls` with focus `manual` is N1's Lock (focus, exposure and white balance held
together, the other two then reading `none`; `continuous` or Reset to auto undoes it), anything else
`controls-failed`; `preview.started` and `preview.stopped` carry their own facts (thumbnails, not a
video track); `state.sharpness` is measured on the 64 × 36 read-back and is not on the web's scale,
so the host's threshold says nothing of this phone (N3). After the independent review, six findings
fixed in ee2f129: the clips turn with the phone (a new take of the ring at the next keyframe once the
phone has stayed turned for 1.5 s; a clip whose window crosses the turn keeps its longer part; the
thumbnails turn too), the hello and then `controls` said again when the camera returns (the host
forgets the controls at a hello), the hello repeated when the camera changed between the phone's and
the host's, Record disabled while the code is checked, one thumbnail loop per `preview` start, the
sign-out after the leave's grace. The protocol's examples moved from `protocol.test.ts` into
`protocol-examples.ts` and are exported by `npm run fixtures` into `packages/rtc/fixtures/`
(messages, transfer, pairing), read by both suites with no TypeScript assertion lost; `android.yml`
also runs when they change. Learned on the way: the Android SDK's host is reachable from the
coordination container after all (the implementer built locally with an SDK in the scratchpad and
Google's Maven mirror through an init script outside the repository), so the decision "built where
the SDK can be fetched" is wider than written. Not verified without a device: libwebrtc against the
real host and the Firestore writes against the live rules, the scanner, Chrome playing the cut HEVC
MP4s with their rotation and codec string, the thumbnail's read-back cost (it slows itself above 8
ms), whether the preview's timestamps are on the sensor clock (assumed, the monotonic clock the
fallback), and the encoder's drops while a clip is sent (a 20 s solve at 12 Mbps is about 30 MB). A
rig recording's small files (CSV, log) leave only after the pairing ends, since nothing uploads while
recording; the events flow live. The owner's first session is "After N2b" in `docs/MANUAL-TESTS.md`.

### N3 — the host with a 120 fps camera, docs, `0.6.0`

**What the first native session showed** (2026-12-31 03:23 to 03:36 UTC, session `6c1de904`: the
laptop host at 42395e8 with its two cameras, the native g60 at 4daa202 on its charger, 8 solves; read
from the cloud alone, the events and the attempts' files, nothing pulled by hand). The phone held
120.08 fps for 12 min 23 s: 89,328 frames, 4 dropped (one second at 115.9 fps, at the sensor), the
encoder's queue at most 12, its latency 52 ms p50 and 58 p95, sensor to output 78 and 86 ms, the
battery 34.3 to 38.2 °C and the thermal status `none` throughout; the preview's read-back 2.9 ms, the
thumbnails 2.1 ms (p95 4.6) every 2 s. It paired in 1.8 s by the typed code, was turned after pairing
(the MP4s carry 180°), and every cut was answered: 16 of 16 clips in the attempts' folders, none late
or truncated, cut 2.4 to 15 s after the window and transferred at 1.55 to 2.47 MB/s (a 20 s solve clip
of 30 MB in 13 s; attempt 2's 45 MB in 21 s). The frames files have 8.3 and 8.4 ms intervals with no
gap, one entry per frame as §9 has it, `t0HostMs` converted by the host; the MP4 is HEVC Main (`hvc1`),
2,365 frames for 2,365 entries, a keyframe a second, rotation −180. The sync check of `phone-rear`
passed at **−40.3 ±63 ms** (9 of 10 turns matched, 7 kept): the frames are timed by the sensor, so the
picture leads the cube's fitted turn by 40 ms, as expected under the web companion's +30; the solve
clips' own motion gave −53, −41, −35, −46, −37, −37 and −36 (median −37.4, within 3 ms of the check),
and the check's spread comes from the preview's 30 fps (`frameIntervalMs` 33.3, `motionSpreadMs` 111).
The host's own cameras: laptop 56.8 ±24.5 (6 of 16 matched), laptop-2 22.8 ±39.5 (11 of 13). The
remote clock's round trip was 31 ms at its least, but its p50 ran 63 to 141 ms and p95 190 to 270
(this Wi-Fi), so only 10 to 20 of the window's 60 samples were kept (`keptShare` 0.17 to 0.34) and the
fit flapped between converged and withdrawn 14 times in 12 minutes, while the offset held within
0.2 ms across the session; three attempts' cuts went out with `converged: false`. The 3A stayed
automatic (Lock from the host not tried): at night the focus hunted between 1.4 and 7.5 dioptres at
ISO 1600 and 8.23 ms. `session.json` of the session is not in the bucket while its 8 attempts are.

Contract: (1) **Convergence that holds.** `RemoteClockFit.converged` (`packages/core/src/remote-clock.ts`,
`REMOTE_CLOCK_CONVERGED`) gains hysteresis: once reached, it is withdrawn only when the kept samples
fall under 6 or the residuals' spread over 10 ms (`hold` beside the entry thresholds), so that a link
whose offset is steady but whose round trips are jittery does not flap; `remote-clock.test.ts` replays
this session's pattern (kept samples oscillating around 10, the offset steady) and asserts one
convergence; the record's `converged` and the `rtc.clock` event keep their shapes. (2) **The bounds.**
The native app's motion for the sync check is at 30 fps, so `MAX_MOTION_FRAMES` and
`MAX_CLIP_MOTION_FRAMES` stay; check that the host accepts and shows 120 where it reads a rate
(`fpsNominal`, the Cameras list, the viewer's caption and its frame step of 8.3 ms from the fastest
tile, `clip-sync.ts`) with a unit test over a 120 fps clip where none exists. (3) **`session.json`.**
Find out why the session's record did not reach the bucket while its attempts did (the queue uploads
"session.json with the newest of its session", `packages/upload/src/queue.ts`); fix it if it is a
defect, document it if it is by design (the session still open), with a test either way. (4) **The
lag's source.** No change to how a clip's `syncResidualMs` is taken (the check's); `docs/DEVICES.md`
and `docs/RTC.md` §12 say that for a native phone the check's spread is the preview's and that each
solve clip's `motionLagMs` is the finer number, which `cubetrace-ml` prefers. (5) **Docs.**
`docs/DEVICES.md`'s cells for the native g60 with the numbers above (fps, drops, latencies,
temperature, lag by the check and by the clips, round trip, transfer rate, the night's focus and ISO,
the thumbnails' cost); `README.md`'s desk rig section with the native g60 (install from the CI's
APK, sign in, pair; the second g60 as a second camera, `phone-rear-2` by T5.6) and the phone's web
page as the fallback; "After N3" in `docs/MANUAL-TESTS.md`: the daylight round (Lock from the host
and the focus held, a paired session of 30 minutes with the temperature and the drops in the events,
the second g60, a fast cadence of solves to see the transfers queue, the viewer's phone tile upright
and in step despite the 180°); `docs/CHANGELOG.md` 0.6.0 with the whole of phase 6; `package.json` to
0.6.0 (the Android `versionName` follows), the tag the owner's, after the daylight round. (6)
**Tests** for (1), (2) and (3); CI green. (7) **Nothing else**: no change to the native app (its
follow-ups, the transfer queue at a fast cadence and a Lock from the phone's own screen among them,
go to a later task), none to the protocol, none to the records' shapes.

Acceptance: `npm run lint && npm test && npm run build && npm run e2e` green; CI green; the owner's
daylight round ("After N3") decides the `v0.6.0` tag.

**Outcome (2026-12-31, #80).** As contracted. (1) `REMOTE_CLOCK_HOLD` (`samples: 6, spreadMs: 10`)
beside the entry thresholds, the verdict judged at every sample and kept (`#converged`), the "a clock
moved" rule applied in both states; `remote-clock-sim.ts` gained `nativeWifi`, the link of the first
native session (the least trip 31 ms, three trips in ten quick, the others held tens of ms on one
leg), and the test replays it: the entry rule alone withdraws more than ten times a session, the hold
at most twice over all seeds and not at all on most; two more tests for the kept samples coming and
going around ten and for the withdrawal under 6 or over 10 ms. The session's withdrawals came from
the residuals' spread crossing 5 ms, not from the count: in a full window the kept samples cannot fall
under 10 (T4.2b's floor). The rule that withdraws at a sample impossible for its round trip (a clock
moved) stays in both states, against the contract's "only": without it a wrong offset could stay
marked converged. One thing to watch in the daylight round: while playing, the viewer seeks a tile
that is off by half a frame, which is 4.2 ms at 120 fps, so the phone's tile may stutter at 1×. (2) The bounds stay; the viewer's
caption takes the mean of the steady intervals (`clipRate`), since the median of 8.3 and 8.4 said
120.5 fps of a 120 fps clip; specs over a 120 fps clip in `clip-sync`, `clip-viewer`, `camera-format`,
`remote-status` and `remote-cuts-service`. (3) `session.json` is by design: the queue sends it two
minutes after its last change, a paired phone's clock sync changes it every minute, so it leaves two
minutes after the phone left (the page open) or at the next start; pinned by a test in
`queue.test.ts`, said in `queue.ts`, `docs/DATA-MODEL.md` §10 and `docs/USER-ACTIONS.md`. (4) and
(5) as listed: `docs/DEVICES.md` (the native g60's lag row, link row, mode row and a table of what
the recording cost the phone), `README.md`'s desk rig, "After N3" (the daylight round on both g60s:
Lock, thirty minutes, a fast cadence, the viewer, the session's file), `docs/CHANGELOG.md` 0.6.0,
`package.json` and every workspace at 0.6.0. One thing more: `android.yml` runs on changes of
`android/` and the fixtures, not of `package.json`, so the APK that says 0.6.0 takes a run of the
Android workflow by hand (Actions → Android → Run workflow on `main`), which the README and the round
say. Phase 6 is done but for the `v0.6.0` tag, the owner's after the daylight round; the native
app's follow-ups (the transfer queue at a fast cadence, a Lock from the phone's own screen, the
preview's 30 fps as the check's limit) wait for that round's evidence.

### N4 — the mode as a control, the heat, and what the two-phone session showed

**What the second session showed** (2026-12-31 18:23 to 18:54 UTC, session `3b2f2620`, by daylight:
the host at 0.6.0 · 5b02871 with its two cameras, both Moto g60s with the native app at 4daa202,
`phone-rear` = installation 9d7da10d and `phone-rear-2` = 5c1c2d04, 35 solves in 38 attempts; read
from the events while the phones were still paired). Every cut was answered and every clip came: 70
per phone, none failed, late or truncated; `phone-rear` transferred at 4.1 MB/s median (a solve clip
in 6 s), `phone-rear-2` at 1.9 counting the queue's wait (3.5 for the transfer alone, the N4 implementer's reading of the same events, which `docs/DEVICES.md` carries; median 9 s, the longest 41 s, with cuts answered up to 42 s after
their window: at a fast cadence the two phones' transfers queue). The Wi-Fi's least round trip was
5 to 7 ms by day (31 at night), its p50 still 60 to 140 and its p95 up to 1.6 s while the clips went;
with N3's hold the fits were withdrawn 5 and 7 times in 30 minutes (14 in 12 at night), each for
seconds, on spreads of 7 to 30 ms. The sync checks: `phone-rear` −30.0 ±43 (10 of 14), `phone-rear-2`
−28.4 ±35 (10 of 11), laptop 54 ±24, laptop-2 −6.6 ±29; but both phones' checks found **no motion
peak** (`motionPeakMs` null; −3.7 at night), so no phone clip got a `motionLagMs`, although 22 of 35 and 21 of 35
solve clips carry their own peak (0.4 to 1.9 ms, spread 55 to 59; the coordinator's first reading said every one). The owner's Lock from the host was
not tried (no `remote.controls`); `phone-rear-2` held its focus by itself (2.8 to 3.3 dioptres),
`phone-rear` hunted (3 to 9.7); ISO 100 to 520, the light `ok`. **The heat**: on the charger in
daylight, `phone-rear-2`'s battery went from 35.5 to 54.8 °C in 27 minutes, linearly, with Android's
thermal status `none` throughout, so the host's line said `ok` the whole time; `phone-rear` sat at
40 to 42.5. **The stall**: `phone-rear` dropped 204 frames in minutes 13 and 14 (18:36 to 18:38,
118.7 fps) with the encoder's queue at 103 and 153 (12 otherwise) and smaller episodes in minutes 4
and 5 (queue 53 and 29); `phone-rear-2` dropped 8 in minute 12 (queue 20) at the same time; the
sensor-to-output p95 stayed under 92 ms. The night session's `session.json` (`6c1de904`) appeared
in the bucket at the host's next start, as N3 said it would. The owner then asked for two things:
to switch the phone from 120 to 240 fps while paired, and to do it from the host's panel as the
other controls.

Contract: (1) **The mode while paired** (`android`). The mode button works while the phone is a
camera of the rig: a switch stops the rig's recording, reopens the camera in the new mode (the
modes the HAL lists, as today: 1080p120, 720p240, the normal session's 60 when neither) and starts
the rig's recording again by itself (`followRig`), the ring beginning a new take with the new
format (it already does for a turn), the hello and the controls said again (they already are at a
camera change); a cut whose window spans the switch keeps its longer part; `camera.off {why:
"mode"}` and `camera.on` as today. The phone's screen says the mode as it does now. (2) **The mode
as a control** (`rtc`, `web`, `android`). Additive within protocol version 1: `controls` gains
`modes` (the list the phone offers: `[{id: "1080p120", width, height, fps}]`, at most 8) and
`values.mode` (the current one's id); `set-controls` takes `values.mode`; the phone switches as (1)
and answers `controls` with the new `values.mode` after the hello, or `controls-failed` for an id it
does not offer or while a switch is under way. `@cubetrace/capture`'s vocabulary (`CameraControls`,
`ControlValues`, `isControlValue`) takes `modes` and `mode` (a text of at most 32 characters) as
optional, so that a web companion, which sends neither, is read as before; the host's remote
controls panel (Cameras, T5.2) shows a **Mode** select when the phone reports `modes`, sends
`set-controls` on a change, shows the phone's answer as it does for the others, and the watchdog
(T5.2/T5.2a) leaves `mode` alone (a mode the phone reports is the truth; no drift of it). The session
record's camera entry follows the hello (`settings.width`, `height`, `frameRate`), as it does when a
phone's camera changes; the examples in `protocol-examples.ts` and the fixtures (`npm run fixtures`)
carry the new fields, and both test suites read them. (3) **The heat** (`android`, `rtc`, `web`).
`state` gains `batteryCelsius` (additive; null when unknown) and the phone's `thermal` says
`throttled` from a battery at 45 °C or more even while Android's status is `none`; the host's
status line of a phone (T5.1) shows the temperature and turns amber with `throttled`; the `rtc.clock`
minute's `report` carries `batteryCelsius`; the phone's own screen shows the temperature in its
status; the soak's report counts a battery over 45 °C as a thermal CHECK with the temperature said.
(4) **The clips' lag without a check peak** (`web`). Find why both phones' checks found no motion
peak by day (`motionPeakMs` null, −3.7 at night; the estimator in the sync check and `MAX_MOTION_FRAMES`
at 30 fps are where to look) and give a native phone's solve clips a `motionLagMs` when the check
has no peak, from the clip's own peak on the footing `docs/RTC.md` §12 describes (its frames are
timed by the sensor, so the check's `offsetMs` is the reference); say the rule in `docs/DATA-MODEL.md`
§7 and test it. (5) **The stall** (`android`). From the two recordings' CSVs once they are in the
bucket (`users/<uid>/diagnostics/9d7da10d/soak-20261231-152312/` and
`5c1c2d04/soak-20261231-152415/`; the coordinator copies them into the worktree's scratch), find
what the encoder's queue of 153 at 18:36 to 18:38 coincided with (`writeMaxMs`, the read-backs, a
transfer under way, a cut) and, if the sender's or the cutter's reads compete with the ring's
writes, hold them back (a lower priority, a rate cap, or the ring's writes on their own thread); if
the cause is not in the app, say so in the Outcome. (6) **Docs**: `docs/RTC.md` §1 (the three
additive fields), §11 (the Mode control), §12; `docs/DATA-MODEL.md` §6 (`cameras` following a mode
change), §7 (the lag rule); `android/README.md` (the mode while paired, the temperature);
`docs/DEVICES.md` (the daylight numbers above: the lags, the transfers with two phones, the
temperatures); `docs/DIAGNOSTICS.md`; `docs/CHANGELOG.md` (Unreleased); "After N4" in
`docs/MANUAL-TESTS.md` (a switch to 720p240 from the phone and from the laptop mid-session, the
clips at 240 in the viewer, the temperature on the laptop's line, a phone left off the charger for
comparison). (7) **Tests**: JVM for the switch (the ring's takes across formats, the controls'
answers), TypeScript for the vocabulary, the panel, the lag rule, the fixtures; CI green. (8)
**Nothing else**: the protocol's version unchanged; no change to the records' shapes beyond the
additive fields named; the convergence thresholds as N3 left them (the spreads that withdrew by day
were real jitter of 7 to 30 ms).

Acceptance: the owner switches a paired phone to 720p240 from its screen and the other from the
laptop's panel, both keep sending clips, the viewer shows them at about 240 fps; the laptop's line
shows each phone's temperature; CI green.

**Outcome (2026-12-31, #81).** As contracted, with these choices and deviations. (1) The mode while
paired: the button is enabled in the rig; a switch ends the rig's recording, reopens the camera in the
new mode and begins another recording by itself (a second or two), a take of its own in the ring; a
cut across the change keeps its longer part; `recording.stopped {why: "mode"}` (a new value; it would
have said `background`); a mode that does not open, or opens and gives no frame within the engine's
3 s of silence, is undone (the mode before is kept until second 5 of a recording with frames) and
told to the host with `controls-failed` whatever the state of the host's request. (2) The mode as a
control: `controls.modes` (≤ 8 of `{id, width, height, fps}`), `values.mode` (≤ 32 chars),
`set-controls {values: {mode}}` alone (a mode with other controls beside it is refused), answered by
the `controls` after the new hello, or by `controls-failed`; a change asked while one is under way is
refused without ending the one under way; the panel's Capture → Mode select waits, disabled, up to
`SET_MODE_TIMEOUT_MS` (10 s); the watchdog never reads `mode`; the session's camera entry follows the
hello and keeps its label and its `clock.cameras` check (a new check after a change is advised: for
sensor-timed frames the difference expected is the exposures', a few ms). (3) The heat:
`state.batteryCelsius` (null when unknown), `thermal: throttled` from 45 °C whatever Android says,
the laptop's status line with the temperature (amber when throttled), `rtc.clock`'s minute
`report.batteryCelsius`, the phone's own screen, the soak's CHECK at 45 °C or more. (4) The lag
without a check peak: the cause is that a check's slow single turn moves the picture for over a
quarter of the estimator's 450 ms window, so the spread the peak must exceed threefold is the turn's
own motion (the two real checks in `fixtures/sync/` reach 2.87 and 2.45 spreads; 6 of the day's 7
checks found none, on every camera; no frames missing); the estimator is left alone; for sensor-timed
(native) clips 0 stands for the missing peak, `motionLagMs = offsetMs + motionPeakMs` (the solve
clips' own peaks sit at −0.8 to −1.8 ms at the median). (5) The stall: found in the app and fixed. In
`9d7da10d`'s CSV every surge of the encoder's queue is in, or in the second after, a second whose
longest write into the ring took 164 ms to 1.66 s (seconds 723, 775 and 796: `writeMaxMs` 1,393,
1,411 and 1,661; the queue at 103, 87 and 153; 56, 40 and 108 frames lost; the preview's read-backs
stopped in the same seconds). The storage paused around the clips' copying while the ring wrote under
its index's lock; the frame-timing thread waited for that lock holding the recorder's, and the
encoder's callback and the preview's thread waited for the recorder's. The ring now opens and writes
its files under no lock, with a JVM test whose storage does not answer and one that clears the ring
while a file opens; the pauses will still happen and should cost no frame (the "After N4" CSVs say
whether a long `writeMaxMs` now leaves the queue near 10). No priority or rate cap for the sender or
the cutter: seconds with a cut and a transfer had the latency of idle ones on both phones; the other
phone's 8 frames (second 709, a cut beginning during a transfer, 190 ms of latency, no write over
30 ms) are not this. (6) Two numbers of the evidence above were corrected by the events: 22 of 35 and
21 of 35 solve clips carry a motion peak (not every one; the others stay without `motionLagMs`), and
`phone-rear-2`'s transfers taken alone run at 3.5 MB/s at the median (the 1.9 counted the queue's
wait); `docs/DEVICES.md` has the events' numbers. Review: five findings by the independent reviewer,
none blocking, all applied before the merge (the way back from a silent mode; the failure always
told; the check kept across a change documented; the ring cleared as a file opens; the refusal that
keeps a switch). Not run on a phone: the switch under a pairing waits for the owner's "After N4"
round; the merge built the APK (the Android workflow runs on `android/**`), which installs over the
present one with `adb install -r`.

### T6.2 — the sound in step

**What the owner heard, and what the files say.** In the grid (T6.1), on the day session's solves,
the clicks of the first turns come before the turns show. Measured on the laptop clips (the only
ones with sound) by the cube's own clicks: a band-passed (2 to 10 kHz) onset envelope of the clip's
audio at 1 ms, averaged at the cube's move times (the attempt's clock fit) plus a lag, gives a
single sharp peak where the clicks sit; the same average over the picture's motion energy (the
frames' differences at 64 × 36) peaks at +52 ms for the laptop, the sync check's +54, which
validates the method. Session `3b2f2620` (2026-12-31 by day, the host at 0.6.0 · 5b02871, both
cameras of the host started in the same second, two native phones): the audio leads the cube's time
by **891, 896 and 911 ms** (attempts 30 solve, 10 solve, 30 scramble; z = 7 to 9; 56 of 72, 54 of 78
and 26 of 30 moves with a click within ±40 ms of that lag), and each clip's audio is 0.7 s shorter
than its video (23.59 against 24.27 s). Session `6c1de904` (the night before, the host at 0.5.0 ·
42643e8, the two cameras started 20 s apart): the audio sits **26 ms after** the cube's time (z = 6.5,
43 of 71), as long as its video. The pictures are right in both (the frames' alignment with the cube
is the sync check's and the ML pipeline's; the sound is used by nothing yet). Inside the capture, an
audio chunk is placed on the frames' clock by `RingBuffer.audioRebaseUs` (issue #33): the median
arrival offset (arrival less timestamp) of the newest 256 audio chunks less the video's, measured at
every keyframe, applied whenever it exceeds `AUDIO_REBASE_MS` (100 ms); on this laptop the audio's
timestamps count on a clock of their own, so the rebase is about 45 hours in both sessions
(`clip.saved`'s `audioRebasedMs` 162,776,429.9 by day, 120,115,564.7 at night, steady to 0.1 ms
within a session), and the 0.9 s is an error of that estimate, or of the audio's timestamps, that
held for the whole day session. The coordinator's measurement script is
`audio_offset.py` (the clip's audio against the attempt's moves; in the coordination container's
scratch, to be brought into the repository by this task as the test's oracle).

Contract: (1) **The cause and the fix** (`capture`). Find why the day session's audio was placed
0.9 s early while the night's was within 26 ms: the candidates are the two host cameras starting in
the same second (T5.5) inflating one kind's arrival offsets while the medians were taken, the audio's
timestamps counting samples after a gap, and the AudioEncoder's or the worker's queueing; the e2e
suite's fake cameras and `packages/capture`'s tests are where to reproduce; fix it at the source and
make the estimate robust to the startup (take it from a steady window, or from the timestamps'
own relation where both count on one clock), with a test that pins the failure as found. (2) **The
audio's own lag** (`capture`, `core`, `web`). The host measures each clip's audio against the cube's
clicks as the coordinator did (the onset envelope of the clip's sound averaged at the attempt's
move times over lags of −1.5 to +0.5 s; the peak's lag and its z), on the clip worker after the cut,
and records `audioLagMs` (the lag of the sound after the cube's time; negative when it leads) and
`audioLagZ` in the clip's record (`docs/DATA-MODEL.md` §7, additive, null when the clip has no
sound or no peak stands out), with the `clip.saved` event carrying both; a bound on the cost (a
clip's audio decoded once at 48 kHz mono; say the ms per clip in the Outcome). (3) **The viewer**
(`web`). The sound of the chosen tile plays on the world's clock as its pictures do: through the
Web Audio API (a `MediaElementAudioSourceNode` into a `DelayNode`) the sound is delayed by the
camera's lag (`syncResidualMs`, the picture's shift the tiles already apply) plus the clip's
`audioLagMs` when it leads (a negative lag), so that a click lands on the turn; a lead that the
delay cannot absorb (over 2 s) is shown in the caption ("sound 0.9 s early") rather than played
wrong; the sound select, the speeds and the step unchanged. (4) **Docs**: `docs/DATA-MODEL.md` §7,
`docs/DIAGNOSTICS.md` (`clip.saved`), `docs/DEVICES.md` (the laptop's sound: the measured lags),
`docs/ARCHITECTURE.md` where the ring buffer's rebase is described, `docs/CHANGELOG.md`
(Unreleased), "After T6.2" in `docs/MANUAL-TESTS.md` (listen to three solves in the grid: the
clicks on the turns at 1× and 0.25×; a session recorded with both host cameras started together).
(5) **Tests**: the rebase under the failure found; the lag measurement on a synthetic clip (clicks
at known times, with and without a lead); the viewer's delay in a unit test over a fake audio
graph; `npm run lint && npm test && npm run build && npm run e2e` green; CI green. (6) **Nothing
else**: no change to the native app, the protocol or the records beyond the two additive fields;
the clips already in the bucket stay as they are (their audio's lag can be measured with the same
tool later, if the sound is ever used).

Acceptance: on a new session with both host cameras started together, the laptop clips' audio sits
within ±60 ms of the cube's time by the measurement (the night session's 26 ms is the mark), and the
owner hears the clicks on the turns in the grid.

**Outcome (2026-12-31, #82).** As contracted, with these findings and choices. (1) The cause: Chrome's
audio encoders stamp their chunks by counting samples from the first input, whatever the timestamps
of the inputs after it (Chromium 158, Opus: ten inputs after a gap of 0.9 s are stamped as if they
followed the ten before). The capture worker read the first `AudioData`, then awaited
`AudioEncoder.isConfigSupported`, during which the microphone's `MediaStreamTrackProcessor` stream
kept only its last half second; the audio lost there moved every chunk after it early by as much, for
the whole recording, and the ring buffer's rebase could not see it, since each early-stamped chunk
matched an early-arrived input (the offsets agreed to 0.1 ms). The night's 26 ms is the same path
with a quick answer; that the answer took over a second on the MacBook with both cameras starting
together is inferred, not recorded. Reproduced three ways: a probe of Chromium's encoder; a new e2e
with `isConfigSupported` slowed by 1.6 s (the sound ended 687 ms before the picture; 18 to 41 ms after
the fix); a unit test through `CaptureWorker`, the ring and `cut` with 900 ms lost at the start (899
ms off before, within a chunk after). The fix, `audio-timeline.ts`: each chunk is placed by the input
its samples came from, the encoder's count corrected when over 20 ms off (a gap, or the drift of the
microphone's sample clock, in steps of 20 ms); chunks without a duration keep the encoder's stamps;
`RingBuffer` unchanged, the rebase not double-correcting. (2) `audioLagMs`/`audioLagZ` per clip
(`docs/DATA-MODEL.md` §7), measured on the clip worker after the clip is written: the sound decoded
once at its own rate to mono, band-passed 2 to 10 kHz (fourth-order Butterworth), onsets at 1 ms,
the loudest 2% held to a ceiling, the mean at the segment's moves (`movesHostMs`, the attempt's fit,
now in the clip's request) over lags of −2.5 to +0.5 s, smoothed over 15 ms; a peak is kept from z = 5
(the three real clips' moves shuffled 2,000 times reach 4.5 to 5.1 at the 99th percentile; the true
peaks 5.6 to 7.4); null without sound, under 10 moves, without a peak, or with a gap over 40 ms
between two chunks (`audioGapMs` in `clip.saved`: the decoders count samples as the encoders do, so
a gap inside a clip is heard collapsed and no single lag holds); a decoder that does not answer in 5 s
is closed and not asked again in the run (`audioLagTimedOut` once). The three real clips: −896, −895
and +25 ms (the coordinator's script −896, −911, +26), the same in Node over ffmpeg's decode and
through Chromium's decoder. Cost 120 to 270 ms for a clip of 13 to 20 s on the container's four
CPUs (`audioLagCostMs` in `clip.saved`; the MacBook's to be read). Simulated (70% of the moves
clicking, ±15 ms, white noise): no lag in 37 to 49 of 60 clips with 10 moves, 26 to 40 with 20, 19
to 27 with 30, 2 to 6 with 60, and 9 false peaks in 2,160: **many scramble clips will have null, which
says nothing of the sound; read a session's lag from its solves.** (3) The viewer (`clip-sound.ts`):
the chosen tile's element goes through `MediaElementAudioSourceNode` → `DelayNode` → destination, the
delay `max(0, syncResidualMs − audioLagMs)` (a late sound counted up to 100 ms; the camera's lag alone
when unmeasured), divided by the speed and less `outputLatency` (read at Play and again 1 s after
the context runs, since it reads 0 at first); the line lives only while the grid plays (made at Play,
sized to the delay plus 0.1 s, dropped at a pause; a jump, a speed change or a change of the tile
heard drops it too and one new line is made after 150 ms without changes, so a drag of the bar makes
one, not one an event: a replaced 12 s delay every 16 ms had taken the renderer from 109 MB to 1.4 GB in
10 s, with a tick one delay after every pause and the buffered sound playing on after Sound → none);
every source also feeds a silent gain, since in Chromium a video whose source node leads nowhere stops
advancing; a lead over 2 s is said on the tile instead of played; without Web Audio the element plays
as before. Measured in Chromium with the real `ClipSound`: 8 of 8 pauses silent after, "none" silent
with the video playing on, a 30-event drag silent with the sound back 1.05 s later. (4) Review: the
independent reviewer's eight findings and the coordinator's one, all applied before the merge (the
delay line's memory, the sound after a change of tile, the tick after a pause, the exact delay, the
`outputLatency` read too early, the gaps the decoder does not see, the search to −2.5 s, the stuck
decoder, the chunk without a duration). (5) What stays: the clips already recorded keep the sound
they have (no `audioLagMs`, so the day session still sounds early in the grid); the acceptance waits
for the owner's "After T6.2" session (both host cameras started together, one check, five solves,
three of them heard at 1× and 0.25×; the coordinator reads `audioLagMs` of the solve clips, ±60 ms
the mark).

## Phase 7

Outline only, written into a board when phase 6 ends: **Community** — the versioned consent flow
(the TCLE and Plataforma Brasil's approval first), per-account quotas, delete-my-data (files and
index entries), community mode, audio opt-in for others, the face-in-frame warning, pseudonymous
ids, the dataset's license as a separate opt-in (§12 of the private design). The decisions of
phases 3 and 4 hold: the bucket provider is a configuration, audio is recorded by default for the
owner.
