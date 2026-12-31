# Data model, schema version 2

Everything the app records is JSON plus MP4. This document is the contract between the
timer (phase 1), the capture pipeline (phase 2), the upload (phase 3) and the training
pipeline that reads the dataset. Change it only with a PR that bumps `schema` and adds a
CHANGELOG entry; never rewrite stored files.

## Versions

Every JSON file says its version in `schema`. **Version 2** (`docs/PLAN.md` T2.0; written by the
builds after cubetrace 0.1.0) changed, from version 1 (written by 0.1.0):

- `attempt.json` (§7): `schema` is 2; `clock`, the cube clock fit of the attempt's own moves, is
  new; `video` holds the attempt's clips, which version 1 declared and left empty.
- `session.json` (§6): `schema` is 2; `cameras` and `clock.cameras` hold the cameras and their
  clock sync, which version 1 declared and left empty; `clock.cube` is unchanged, and now only a
  coarse summary: the fit that places a move on the host clock is its attempt's.
- `<camera>.<segment>.frames.json`, the frame times of a clip, is new (§9).

Within version 2, optional fields were added, so that the version 2 files written before them stay
valid, and no new version: a clip in `attempt.json` gained `truncatedStart` (§7, `docs/PLAN.md` T2.9;
the readers take a missing one as false) and `local` (§7, T3.3: false once its MP4 left the device
after its upload; a missing one means the file is there; written until T4.2a only, which keeps it out
of the record), and a camera in `session.json` gained
`microphone` (§6, T2.12; the readers take a missing one as null). Since T2.14 a camera's `label` is
one per device within its session (§6), which the schema always allowed (`laptop-2`); in the files
written before, two devices of one session could share a label, its entry then the last one's.
T3.7 added, optional in the same way, the cube's whole record: in `attempt.json`, `app` (the build
that wrote it), `gyro` (its gyroscope file, §11; read as null when missing), `resyncs` (the states
adopted after moves went unseen; read as none) and each move's `serial` and `packetLast`; in
`session.json`, `cube.productDate` (read as null) and `battery` (read as none); in the frames files,
`app`; and a new file per attempt, `gyro.json` (§11), with a version of its own, 1. T4.0 (phase 4,
the remote cameras; `docs/RTC.md`) added, optional in the same way, in `session.json`: a camera's
`local` may be false, and then `remote` names the device the camera runs on (§6); and a camera clock's
`remote`, the clock sync of a remote camera (§6); the files written before have cameras of the host's
own only, `local` true, and neither field. T4.2 (a remote camera's clips) added, optional in the
same way: in a remote camera's frames file, `t0RemoteMs` and `remote` (§9), each there exactly when
the other is; and in `session.json`, `converged` in a camera clock's `remote` (§6), absent from the
records written before, all of which were written at the fit's convergence. T4.3 added no field: a
remote camera's clock entry gained the sync check's fields that a local camera's has (§6, until then
0), and the `remote` of a remote clip's frames file is the estimate of the clip's cut, its `offsetMs`
the one applied at the clip's first frame (§9; in the files written before, the fit's when the file
came, at its newest sample). T5.3 (the capture latency, issue #67) added, optional in the same way
but kept absent when read (a reader's default would change the text of every older record read
back): in `attempt.json`, a clip's `captureLatencyMs`, `encodeLatencyMs`, `motionPeakMs`,
`motionSpreadMs` and `motionLagMs` (§7); in `session.json`, a camera clock's `motionPeakAtCheckMs`
and `captureLatencyAtCheckMs` (§6). T5.6 (two phones of one name) added, optional and kept absent
when read in the same way, a remote camera's `remote.model` in `session.json` (§6), and the
device's `installation` and `model` in the diagnostics events (§10); no record holds an installation
id. T5.1, T5.2, T5.2a and T5.5 added no field to the records (the phone's picture and its status
line, the remote controls and their watchdog are the data channel's and the diagnostics', `docs/RTC.md`
§1 and §11): since T5.5 a session's `cameras` may hold several of the host's own cameras that recorded
at once, `laptop` and `laptop-2`, whose clips are all in each attempt's folder, with sound only in
the clips of the camera the microphone records with, the first (§5, §6), which the schema always
allowed. T6.2 (the sound in step) added, optional and kept absent when read in the same way, a clip's
`audioLagMs` and `audioLagZ` in `attempt.json` (§7).

The JSON Schemas (draft 2020-12) are in `packages/core/schema/`: `session.schema.json`,
`attempt.schema.json` and `frames.schema.json` for version 2, `session.v1.schema.json` and
`attempt.v1.schema.json` for version 1, `gyro.schema.json` for the gyro files (§11), whose version 1
is its own, `user.schema.json` for the account's record in Firestore (§10), whose version 1 is its
own, `cloud-session.schema.json` and `cloud-attempt.schema.json` for the documents of the session
index in Firestore (§10), which have the version of the records they copy (2),
`cloud-cube.schema.json` for the account's cubes in Firestore (§10), whose version 1 is its own,
`cloud-event.schema.json` for the account's diagnostics events there (§10, T3.9), whose version
1 is its own too, and `cloud-peer.schema.json` and `cloud-candidate.schema.json` for the signaling
documents of the remote cameras (§10, T4.0): the peers' version 1 is its own, and the candidates,
short-lived documents of one shape, carry no version.

**Reading older records.** Files of version 1 are never rewritten to upgrade them. The readers,
`parseSession` and `parseAttempt` in `packages/core/src/records.ts` (the app's session store
reads every file through them), accept versions 1 and 2, check a record against the schema of the
version it says it has, and upgrade a version 1 record in memory: `schema` becomes 2, `clock` is
null (no fit was kept, but every move has both clocks, so one can be fitted afterwards), and
`video`, `cameras` and `clock.cameras` stay empty. A record of another version, or one that breaks
the schema of its version, is refused with the field that is wrong. The app writes version 2 only:
a session begun under version 1 goes on with attempts of version 2, and its `session.json` is
written as version 2 with its next attempt, so one session's folder can hold attempts of both
versions; an export (Sessions → Export) holds version 2 records.

## 1. Time

- **Host clock.** Every timestamp is `hostMs`: `performance.timeOrigin + performance.now()`
  on the host device, a float in milliseconds. Monotonic within a session; comparable
  across sessions only approximately (wall clock).
- **Cube clock.** The cube's own millisecond counter, as delivered by the driver
  (`cubeMs`). Kept next to `hostMs` for every move. The linear fit `hostMs ≈ a·cubeMs + b` of
  each attempt's moves is stored in its `attempt.json` (`clock`, §7), and a coarse fit per
  connection in `session.json` (`clock.cube`, §6).
- **Frame time** (phase 2): the host time of every video frame, in `*.frames.json` (§9).

## 2. Cube state and moves

**Facelets.** A cube state is a 54-character string in Kociemba order: faces `U R F D L B`,
nine characters per face, each character the *colour* of the sticker named by the face it
belongs to when solved (`U`…`B`). Positions within a face are in reading order (row by row,
left to right, top to bottom) with the face viewed from outside: on `U` the top row is the
one adjacent to `B`; on `D` the top row is adjacent to `F`; on `R F L B` the top row is
adjacent to `U`. Solved is `"UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB"`;
after a single `R` it is `"UUFUUFUUFRRRRRRRRRFFDFFDFFDDDBDDBDDBLLLLLLLLLUBBUBBUBB"`
(`fixtures/identities.json`). This is the string the GAN driver's `FACELETS` event carries,
so a desync check is a string comparison.

"Solved" means every sticker matches its face's centre, which is orientation-independent:
centres never move in the cube's own frame, which is also the frame the cube reports moves
in.

**Moves.** Face turns only: `U D R L F B`, optionally followed by `'` (counter-clockwise)
or `2` (half turn). Written as in WCA notation, separated by single spaces. No wide moves,
no rotations, no slice letters in v1: the cube reports slices as two opposite face turns a
few milliseconds apart, and the dataset keeps them that way (the 24-symbol normalization
with `M S E` and doubles is a training-time step, described in the private design).

## 3. Events of an attempt

| Event | Definition | Source |
|---|---|---|
| `scramble_shown` | the scramble was displayed | app |
| `scramble_start` | first cube move after `scramble_shown` | cube |
| `scramble_done` | cube state equals the scramble's target state (the attempt is *armed*) | simulator |
| `pickup` | optional: gyro quaternion changed beyond a threshold after `scramble_done` (cubes with a gyro; the app uses a rotation of more than 15° from the orientation at `scramble_done`) | cube |
| `solve_start` | first cube move after `scramble_done` | cube |
| `solve_end` | cube state is solved | simulator |

`inspection_ms = solve_start − (pickup ?? scramble_done)`. `time_ms = solve_end − solve_start`.
Moves between `scramble_start` and `scramble_done` have `phase: "scramble"`; between
`solve_start` and `solve_end`, `phase: "solve"`; moves after `scramble_done` and before
`solve_start` cannot exist by definition (the first one *is* `solve_start`). Extra moves
during a mis-scramble are part of the scramble phase; `result.scrambleCorrected` is true (the
cube left the scramble's path at some point) and `result.scrambleExtraMoves` counts the moves
beyond the scramble's own, in quarter turns (the cube reports every move as a quarter turn, so
one wrong turn undone counts 2). Only the first `pickup` counts. Moves after `solve_end`, or
after the solver marks a DNF, are not part of the attempt. "Mark as solved" (the app telling the
cube that it is solved, when the cube's own state and the physical cube went apart) drops an attempt
that has not ended and begins it again, from the solved state, with the same scramble and index: a
reset never produces a record.

## 4. CFOP phases

Names, in order: `cross`, `f2l1`, `f2l2`, `f2l3`, `f2l4`, `eoll`, `ocll`, `pll`
(two-look OLL is the reference method; a one-look OLL solver completes `eoll` and `ocll`
on the same move). Colour-neutral: the cross face is whichever face completes a cross
first after `solve_start`, and it never changes.

| Phase | Ends at the first move after which… |
|---|---|
| `cross` | some face `X` has its four edges in place and oriented (all four edge stickers on `X` show `X`'s colour and the other sticker of each edge matches its adjacent centre); `X` becomes `crossFace`. Faces whose cross was already complete at `scramble_done` are excluded. If one move completes several crosses, the one with the most pairs in place wins, then the first in the order `U R F D L B`. |
| `f2l1`..`f2l4` | one more of the four corner–edge pairs of the first two layers (relative to `crossFace`) is fully in place, counting pairs only while the cross is complete; slots are numbered by completion order (pairs completed by the same move in a fixed order of the slots), and the record says which slot each was. A slot is named by its middle-layer edge position (`FR`, `FL`, `BL`, `BR` for a U or D cross). |
| `eoll` | all four last-layer edges show the last-layer colour on the last-layer face |
| `ocll` | all four last-layer corners do too |
| `pll` | the cube is solved |

A cross completed first by accident is kept, as Cubeast keeps it, even when the solver
then builds the first two layers on another face.

Per phase: `startMs` (previous phase's `endMs`, or `solve_start` for the cross), `endMs`,
`moves` (count), and `recognitionMs` and `executionMs`, which add up to `endMs − startMs`
and are split where the execution starts, as Cubeast splits phases:

- after the cross, at the phase's first move that does not turn the last-layer face (the
  face opposite `crossFace`): leading AUF turns are recognition, and a turn of any other
  face, the cross face included, starts the execution;
- a phase whose moves all turn the last-layer face (a PLL finished by an AUF alone) is all
  recognition, with `executionMs` 0, as Cubeast reports the 4 fixture solves where this
  happens;
- the cross's execution starts at its first move, whatever face that turns, so its
  recognition is 0 unless `solve_start` came before the first move (Cubeast's cross
  recognition is 0 on all 300 fixtures, 8 of which start with a last-layer turn);
- a phase with no moves (already satisfied when the previous one ended) has both 0.

Checked against the 300 Cubeast fixtures in T1.3: all 2400 phase boundaries agree within
±1 ms, and 2306 of the 2400 recognition times (96.1%). The other 94 come from Cubeast's
move merging, which the data model does not do (§2): Cubeast shows repeated turns of one
face as one move (`R R` as `R2`; 77 of them) and turns of opposite faces as a slice
(`F' B` as `S`; 17), stamped with their last turn, so its recognition ends at that later turn.
Pairs count only while the cross is complete because, during an insertion that takes a
cross edge out, another pair can sit in place for a move or two: counting it ended the
phase before the insertion was over on 5 of the 300 solves (4 of them with the wrong
slot), where Cubeast waits for the cross.

Later: with more data, evaluate choosing as the cross face the face whose first two layers
complete first (the solver's real cross), which would relabel solves like fixture 13.

## 5. Files

```
sessions/<sessionId>/
├── session.json
└── attempts/<index>/                  index is 1-based, zero-padded to 4 digits
    ├── attempt.json
    ├── <camera>.scramble.mp4          phase 2
    ├── <camera>.scramble.frames.json
    ├── <camera>.solve.mp4
    ├── <camera>.solve.frames.json
    └── gyro.json                      T3.7: the gyroscope samples of the attempt (§11)
uploads.json                           phase 3: the upload queue's state (§10)
camera-clips/                          T4.2, on a phone paired as a camera: its clips for a host
├── index.json                         the clips staged, until the host has them
└── sessions/<sessionId>/attempts/<index>/<camera>.<segment>.mp4 and .frames.json
```

`sessionId` is a UUID v4; `<camera>` is the camera's `label` (§6), one per device of the session:
lowercase letters and digits in words joined by hyphens (`laptop`, `phone-front`, `laptop-2`), so
that the file names split at their dots; `<segment>` is `scramble` or `solve`. `gyro.json` is there
for a cube with a gyroscope, when the attempt's window had a sample (§11), written a second after the
attempt ends, as the solve clip is. A JSON file is written whole under a temporary name next to it,
`<name>.<random>.tmp`, then moved over `<name>` in one step, so a file holds its previous content or
the new one even when the page goes away mid-write; readers ignore such leftover `*.tmp` files and
remove them. Every JSON file names the build that wrote it, `app` (the version and the commit of the
app, §6): `session.json` since version 1, the others since T3.7, so that the files of a buggy or an
older build can be told apart later, also within one session, which can outlive an update.

An attempt filmed by several cameras has each camera's clips in its folder, named after their
labels: since T4.2 (`docs/RTC.md` §9), with a phone paired as a camera, `phone-rear.scramble.mp4`
and `phone-rear.solve.mp4` and their frames files beside the laptop's, four clips in all. The phone
cuts them, keeps them apart from its own sessions under `camera-clips/` of its origin private file
system (the same layout and names, with `index.json`, the clips staged and what its capture said of
each) until the host says what became of each, then deletes them; the host writes them into the
attempt's folder as they come. Nothing under `camera-clips/` is a record of the dataset: the
phone deletes the clips of other sessions when it joins one, and those staged more than a day ago
when its Camera page opens.

Since T5.5 the host records with every camera of its own that is on (`docs/PLAN.md`: the laptop's
built-in camera and a USB webcam together), each with its own pipeline: each camera's two clips and
their frames files are in the folder under its label, `laptop.solve.mp4` beside `laptop-2.solve.mp4`;
with two phones paired beside them an attempt has eight clips (sixteen files and `attempt.json`,
`gyro.json`). A camera turned off in the middle of a session has no clips in the attempts after
(its entry stays in `cameras`, §6); one turned on has them from the next clip cut.

## 6. `session.json`

```jsonc
{
  "schema": 2,
  "id": "3f1c…",                         // UUID
  "createdMs": 1730640000000.0,          // host clock at creation
  "app": {"version": "0.6.0", "commit": "abc1234"},
  "host": {"label": "office-mbp", "userAgent": "…", "platform": "macOS", "isPhone": false},
  "cube": {"model": "GAN 12 ui FreePlay", "hardware": "…", "firmware": "…", "gyro": true,
           "productDate": null},        // T3.7: the production date, when the cube says it
  "cameras": [                            // empty without a camera
    {"label": "laptop", "local": true, "facing": "user", "deviceLabel": "FaceTime HD Camera",
     "settings": {"width": 1920, "height": 1080, "frameRate": 30, "…": "…"},
     "capabilities": {"…": "…"}, "constraints": {"width": {"ideal": 1920}, "…": "…"},
     "crop": {"x": 480, "y": 120, "w": 960, "h": 840}, "mode": "full",
     "microphone": {"label": "MacBook Pro Microphone (Built-in)", "processing": "raw",
                    "echoCancellation": false, "noiseSuppression": false, "autoGainControl": false,
                    "voiceIsolation": null, "sampleRate": 48000, "channelCount": 1}},
    {"label": "phone-rear", "local": false, "facing": "environment", "deviceLabel": "camera2 0, facing back",
     "settings": {"…": "…"}, "capabilities": {"…": "…"}, "constraints": {"…": "…"},
     "crop": null, "mode": "full", "microphone": null,
     "remote": {"label": "moto g60", "platform": "Android", "model": "moto g60"}}   // T4.0; model: T5.6
  ],
  "clock": {
    "cube": {"a": 1.0031, "b": 1730639990000.0, "residualP95Ms": 618.7, "samples": 1425},  // coarse
    "cameras": {"laptop": {"offsetMs": 41.5, "rttMs": 0, "driftPpm": 0,
                           "clapperboardResidualMs": 12.3, "clapperboardSamples": 5,
                           "samples": [{"moveHostMs": 1730640010000.5, "onsetHostMs": 1730640010040.5}, …],
                           "motionPeakAtCheckMs": 47.5, "captureLatencyAtCheckMs": 3.6},   // T5.3
                "phone-rear": {"offsetMs": 63.0, "rttMs": 9.6, "driftPpm": 37.8,
                               "clapperboardResidualMs": 8.1, "clapperboardSamples": 8,
                               "remote": {"offsetMs": 3127.4, "driftPpm": 37.8, "rttMs": 9.6, "samples": 58,
                                          "residualP95Ms": 1.1, "since": 1730640000123.5,
                                          "converged": true}}}   // T4.0; converged: T4.2
  },
  "audio": true,
  "settings": {"inspection15s": false, "autoAdvance": true},
  "notes": "",
  "summary": {"attempts": 0, "solved": 0, "dnf": 0},
  "battery": [{"hostMs": 1730640000100.5, "level": 83}]   // T3.7: the cube's battery reports
}
```

`id` is lowercase, as `crypto.randomUUID()` writes it. `cube` is what the cube said in its hardware
message: `productDate` (T3.7) is its production date as the message has it, which a Gen4 cube says
and a Gen2 cube (the GAN 12 ui, the GAN 356 i3) does not, null then; absent from the files written
before T3.7, which read as null. `battery` (T3.7) is every battery report of the cube over the
session's connections, in order, each with the host time of the report and the level in percent,
consecutive equal levels coalesced (a GAN cube reports its battery once per connection, when asked,
and whenever the level changes); a session begins with the report of the connection it begins on,
and the file is saved again with each new entry. Empty when the cube reported none; absent from the
files written before T3.7, which read as empty. `clock.cube` is the least-squares fit of the
host time on the cube time over the moves that were the newest of their Bluetooth packet (the older
moves of a packet carry the packet's arrival time, so they are not samples): `residualP95Ms` is the
95th percentile (nearest rank) of the absolute residuals of the last 2000 of them, `samples` their
number, and before the first one the fit is `{"a": 1, "b": 0, "residualP95Ms": 0, "samples": 0}`.
The cube's clock restarts at 0 whenever the cube connects again, so the fit starts over with each
connection, and whenever the cube's clock starts again within one (§7): `clock.cube` is the fit of
the cube clock during which the session's last attempt ended, saved with every attempt (a session
recorded over several connections has moves on several cube clocks; every move keeps its `hostMs`).
It is only a coarse summary: within an attempt the cube's clock runs slow against the host's, while
across the pauses between attempts both advance equally, so one line through a connection that spans
pauses of minutes is off by hundreds of milliseconds at its ends (as in the example: ±600 ms over
the 14 minutes of the owner's first laptop session, `docs/DEVICES.md`); to place a move on the host
clock, use its attempt's `clock` (§7). `audio` is on by default (phase 2 records it with the video):
it is Settings' "Record audio" when the session began, and again when its camera last recorded;
whether a clip has sound is its own `audio` (§7): since T5.5 the microphone records with the first
of the host's cameras only (a track the browser cannot share between two pipelines without cloning,
and one sound per attempt is what the dataset needs), so the clips of its other cameras have none
(`audio: null`), the session's `audio` true all the same. `notes` is free text, to which the app adds one
line per clip it could not save, `clip failed: <segment> of attempt <index>: <reason>`
(`docs/PLAN.md`, T2.4), so that a missing clip has its reason, and, since T2.9, one per clip that
begins later than asked, `clip truncated: <segment> of attempt <index> starts <s> s late (the buffer
held <s> s)` (§7); once per recording (from the camera's start to its stop), one per reason a clip
has no sound although the sound is recorded, `clip without audio: <segment> of attempt <index>:
<reason>` (no audio data from the microphone, no decoder config, no audio chunk in the clip's span,
the audio encoder's error), one when the sound's timestamps counted on another clock than the
frames' and were placed by their arrival times, `clip audio rebased: <segment> of attempt <index>:
audio timestamps rebased by <ms> ms`, and one when the audio encoder gave no complete decoder config
and the app made it from the encoder's settings, `clip audio described: <segment> of attempt
<index>: …`; and each notice of a recording, once, `notice: <text>` (the microphone refused, silent
or lost, no audio encoder; since T2.12, the browser's voice processing kept on although the
microphone was asked for raw, `notice: The microphone is not raw: …`, or the raw request refused);
and, since T3.1, once when the session index in the cloud refuses a write of the session's,
`cloud: the session could not be indexed: <reason>`, `cloud: attempt <index> could not be indexed:
<reason>` or `cloud: attempt <index> could not be deleted from the index: <reason>` (§10); and,
since T4.2, one per remote camera's clip given up, `remote clip missing: <segment> of attempt
<index> from <camera>: <reason>` (no clip within 120 s of the attempt's end, the phone could not cut
it, the phone left, its frames file could not be read), one per clip given up that came after all,
`remote clip late: <segment> of attempt <index> from <camera>: attached <s> s after the attempt
ended`, and one per remote clip that begins later than asked, `clip truncated: <segment> of attempt
<index> from <camera> starts <s> s late (the phone's buffer held <s> s)` (§7). While several
of the host's cameras record (T5.5), its lines about a clip name the camera after the attempt
(`clip failed: solve of attempt 3 (laptop-2): …`), and a camera that records under 80% of its frame
rate for 10 s says so once per recording (`notice: laptop-2 records 21 of its 30 frames a second.
Two cameras may be more than this laptop encodes: …`).
`summary` is counted from the attempts: each one is solved or a DNF.

`cameras` lists the session's cameras: the host's own (`local: true`) and, since T4.0 (phase 4,
`docs/RTC.md`), the remote cameras, phones paired over WebRTC that film from another angle and send
the host their clips (`local: false`). A remote camera's entry has `remote`, the device it runs on:
`label`, that device's host label (Settings → This device on the phone, `host.label` of its own
records; since T5.6 a phone's default label is its model), `platform`, its platform (`Android`; `android-native` for the native camera app, N2b), and
since T5.6 `model`, the device's model where its browser gives it (Chrome on Android: `moto g60`;
null where it gives none, absent from the files written before), never its installation id; the
entry's other fields are the phone's camera
as the phone's own session.json would describe it (its `hello` over the data channel carries them),
relabelled by the host. A camera of the host's own has no `remote`, and the files written before
phase 4 have none: `local` false without `remote`, or `remote` on a local camera, is refused. `label`
names the camera in `clock.cameras`, in the clips' `camera` and in
their file names (§5), and there is one per device within the session (`docs/PLAN.md` T2.14,
`labelFor` in `packages/core/src/session.ts`). A camera's own label comes from the host and where
the camera faces: `laptop`, or `phone` on a phone (its browser says it is one: since T5.6, whose
default label is its model, `moto g60`) or when the host label says phone, followed by `-front` or
`-rear` when the facing is known (`phone-front`). The first device of the session with an own label
gets that label, and another device with the same one the first of `<label>-2`, `<label>-3`, …
that the session has not given (a laptop's built-in camera and a USB webcam used in one session
are `laptop` and `laptop-2`; since T5.5 the host records with both at once, their entries put in the
order of the laptop's device list, so that the built-in camera, listed first, is `laptop` whichever
pipeline starts first); a device used again in the session gets its label back, its entry
replaced by the camera as it was opened again, so that the session's entries, its `clock.cameras`
and its clips always name the same device. So a native camera whose capture mode changes within the
session (N4, `docs/RTC.md` §11) keeps its label, and its entry's `settings` (`width`, `height`,
`frameRate`) are those of the mode it was last in; a clip's own `width`, `height` and `fpsNominal` (§7)
are those it was recorded in. Its `clock.cameras` entry is kept across the change, being the label's:
the clips of the new mode take the lag that the check measured in the old one (`syncResidualMs`, and the
base of `motionLagMs`). For frames timed by the sensor the difference expected is that of the exposures,
a few ms, well under a check's spread; a new check after the change is advised, and replaces it. The app tells two devices apart by the browser's name
for them (`deviceLabel`) and, for two of one name (two webcams of one model), by the browser's id
for them, which no record keeps (it identifies the browser's installation): it knows the ids of the
cameras that recorded since the page loaded, so after a reload a camera of a shared name takes the
first label of that name. A remote camera's id, to the host, is its phone's installation id
(`docs/RTC.md` §1, T5.6: a UUID v4 the phone's browser made once, which its `hello` carries), so that
two phones of one name whose cameras the browser names alike (two phones that both say "Android
phone", their rear cameras "camera 0, facing back") are two devices, `phone-rear` and `phone-rear-2`,
and a phone paired again in the session gets its label back; a phone of a build before T5.6 says no
id and is known by its host label, as before. The host knows the installation ids of the phones
paired since its page loaded, and a phone of a known id keeps its label whatever its model says (its
first hello can go before its browser said it); after a reload it tells a remote camera by the
browser's name for it together with its phone's `model` (`identityName` and `labelIn` in
`apps/web/src/app/session/session-service.ts`), so that phones of two models get their labels back
in whatever order they pair again, and phones of one model take the labels of that name in the order
they pair; an entry without `model` (written before T5.6, or by a phone whose model came late), or a
phone that says none, is matched by the name alone, an entry of the same name and model first. A new session starts again from the camera's own label. In the files
written before T2.14, a second device took the label of the first, whose entry it replaced, and the
clips of both name it. `facing` is the camera's `facingMode` when the browser says it (`user` for
a front camera, `environment` for a rear one), `unknown` otherwise; `deviceLabel` is the browser's
name for it (`MediaDeviceInfo.label`). `settings`, `capabilities` and `constraints` are snapshots,
as JSON, of `getSettings()` when the camera was opened, of `getCapabilities()`, and of the
constraints the app opened it with, with whatever keys the browser reports (the schema only checks
that they are objects). `crop` is the framing rectangle, the part of the frame the model trains
on, in whole pixels of the camera's frames as recorded (after rotation: a phone in portrait gives
1080×1920 frames), `x` and `y` its top-left corner and `w` and `h` its size, or null for the whole
frame. `mode` is `full` when whole frames are recorded (always in phase 2, where the rectangle is
metadata for training) and `crop` when only the rectangle is (later).

`microphone` is the microphone of the camera's sound when it last recorded (`docs/PLAN.md` T2.12),
null when it recorded without one (Record audio off, the microphone refused or absent, or, since
T5.5, another of the host's cameras recording first: the microphone goes with the first camera's
clips, and moves to the next camera, its pipeline started again, when the first goes off). `label` is
the browser's name for it (`MediaStreamTrack.label`). `processing` is how the app asked for it: `raw`,
the default, with the browser's voice processing asked off (echo cancellation, noise suppression,
automatic gain control and voice isolation false, one channel at 48 kHz as ideals), since that
processing takes a cube's click for noise; or `voice`, the browser's defaults (Settings' "Voice",
for speech). The rest is what the browser says it applied, from the microphone track's
`getSettings()`, each null when the browser does not report it: `echoCancellation`,
`noiseSuppression`, `autoGainControl` and `voiceIsolation` are true when that processing is on
(Chrome's echo cancellation modes, `all` and `remote-only`, count as on), `sampleRate` is in hertz
and `channelCount` the number of channels. The browser may keep some processing on although raw was
asked for (the session's `notes` then say so, above), and gives the device's own format, ideals
notwithstanding: Chromium's fake microphone, raw, gives 44.1 kHz in two channels (48 kHz in one with
its voice processing). The device's id is not kept. The field is absent from the files written
before it existed, which read as null: their microphone, when they had one, was opened with the
browser's defaults (`getUserMedia({audio: true})`), voice processing on.

`clock.cameras` holds each camera's clock sync, by label (from the clapperboard, `docs/PLAN.md`
T2.5, T2.8 and T2.11: one face flicked and flicked back, five times over, so up to ten single turns,
watched by the camera while attempt tracking is suspended). Each turn matched in the frames gives a
lag: the host time of the middle of the turn's motion in the frames (the centroid of the picture's
change around its peak) minus the host time of the turn; the fifth of those lags farthest from their
median, rounded up, are left out (two of ten). `offsetMs` is how far the camera's frames lag the
cube: the median of the lags kept. `clapperboardResidualMs` is the range of the lags kept (the
largest minus the smallest), `clapperboardSamples` their number, and `samples`, when kept, the pairs
kept: `moveHostMs`, the turn, and `onsetHostMs`, the middle of its motion since T2.11 (the name is
older: until T2.11 it was the first frame of the motion's rise, `offsetMs` the median over every
turn matched and `clapperboardResidualMs` their spread from the 5th to the 95th percentile; the
schema is unchanged). `rttMs` and `driftPpm` are the round-trip time and the drift of a remote
camera's clock sync (phase 4); a local camera shares the host's clock and has 0 for both. Since T4.0
a remote camera's entry carries the clock sync itself in `remote` (`docs/RTC.md` §4, `RemoteClockFit`
in `packages/core/src/remote-clock.ts`), as it was when the record was written: `offsetMs`, the
phone's clock minus the host's, in ms (`remoteMs ≈ hostMs + offsetMs`), at the newest sample;
`driftPpm`, how fast that offset grows, in parts per million (50 ppm is 3 ms a minute; 0 before the
samples spanned a minute); `rttMs`, the least round trip of the samples the estimate stands on;
`samples`, how many they are (the samples of the last two minutes kept: those within 1.5 times the
least round trip or 3 ms over it, and at least the 10 of least round trip, `docs/RTC.md` §4; before
T4.2b, the band alone of the last 60 samples); `residualP95Ms`, the 95th percentile of the absolute
residuals of their offsets from the estimate; `since`, the host time of the oldest of them; and,
since T4.2, `converged`, whether the fit had converged when the record was written: true at the
convergence and in the records of each minute after it (T4.1), false for the estimate a remote
camera's first cut relied on when it went before (T4.2, `docs/RTC.md` §9: the cuts never wait for
the fit to converge, which a busy Wi-Fi may never let it do), which the convergence overwrites;
absent from the records written before T4.2, which were all written at convergence. Since N3 a fit
that converged stays so through a spell of jittery round trips, withdrawn only under 6 samples kept, over
10 ms of spread or when a clock moved (`docs/RTC.md` §4). The entry's
own `rttMs` and `driftPpm` repeat the fit's. A remote camera's `offsetMs` is the lag its own sync
check measured (T4.3, `docs/RTC.md` §10), 0 with the other clapperboard
fields until that check: the check is the host's, on the cube's turns, with the motion measured by
the phone's capture on its own frames inside the phone's framing rectangle, each frame's times put on
the host clock through the clock sync before the turns are matched. So `offsetMs` is how far the
phone's frames lag the cube on the host clock once converted: the camera's own latency and the
phone's delivery of the frame to its capture worker (which make a local camera's lag), plus what the
clock estimate was off by during the check (a few ms on a converged fit: its `residualP95Ms`), which
is why a remote camera's lag is measured on top of the clock sync rather than added to it. Positive
when the frames come late, as a browser's always do; negative for the native app's (N3: about −40 ms
on the Moto g60), whose frames are timed by the sensor. The record in `remote` stays the clock sync's: its
convergence and the records of each minute after it rewrite `remote`, `rttMs` and `driftPpm`, and
keep the check's fields; the check writes the record it found there, or, when there was none yet,
the clock estimate at its end. A local camera's entry has no `remote`, and the files written
before phase 4 have none. A clip's `syncResidualMs` (§7) is its camera's `offsetMs` when it was
recorded, once the entry has a check's result (`clapperboardSamples` above 0), for a remote camera
as for a local one: a remote camera's entry before its sync check gives its clips none.

Since T5.3 (issue #67: the MacBook's frames came 75 ms later from the 38th attempt of a session on,
and one `offsetMs` per session could not say so) a check also keeps what anchors the lag measured
later from the solves themselves (§7): `motionPeakAtCheckMs`, where the motion of the check's frames
peaks around its turns, by the estimator of the clips' `motionPeakMs` run on the check's frames
(placed on the host clock as the clapperboard places them) and its single turns (at their packets'
arrivals, as the check takes them), null when it finds no clear peak or fewer than four single turns
have their whole window among the frames (it mostly finds none: a check's turn, made slowly and alone,
moves the picture for over a quarter of the 450 ms the estimator looks at, so that the spread the peak
must rise three times above is that of the turn's own motion. The two checks in `fixtures/sync/` rise 2.9
and 2.5 times above theirs, and six of the seven checks of 2026-12-31, on four cameras at 30 and 60
fps, found none. The lag itself, `offsetMs`, is another estimator's, turn by turn, and does not need it); and `captureLatencyAtCheckMs`, the camera's capture
latency when the check ended: the median of the capture pipeline's meter (§7's `captureLatencyMs`)
over its last ten seconds (the medians of each second's frames), a phone's over its reports of the
last ten seconds (`docs/RTC.md` §1, `state`'s `latencyMs`), null when unknown; the baseline that the
app's warning of a drifting latency is measured from (`recording.latency`, `docs/DIAGNOSTICS.md`).
Both are absent from the records written before T5.3, and from a remote camera's entry before its
check; the clock sync's records of each minute keep them as they are.

## 7. `attempt.json`

```jsonc
{
  "schema": 2,
  "session": "3f1c…",
  "index": 17,
  "app": {"version": "0.6.0", "commit": "abc1234"},   // T3.7: the build that wrote the record
  "scramble": "F2 U2 R B2 D' L B' L' B U2 L2 F2 U F2 U R2 D2 B2 U' L2 D'",
  "scrambledFacelets": "…54 chars…",
  "crossFace": "D",                      // null if DNF before cross
  "events": {                            // hostMs; null when it did not happen
    "scrambleShown": 0, "scrambleStart": 0, "scrambleDone": 0, "pickup": null, "solveStart": 0, "solveEnd": 0
  },
  "moves": [
    {"m": "U'", "hostMs": 1730640000123.4, "cubeMs": 9527, "phase": "scramble",
     "serial": 213, "packetLast": true}  // T3.7: the cube's move counter and the packet flag
  ],
  "clock": {"a": 1.00701, "b": 1730639990529.6, "residualP95Ms": 14.3, "samples": 112},
  "result": {
    "timeMs": 20412, "inspectionMs": 4200, "movesQtm": 81, "tps": 3.97,
    "status": "solved",                  // "solved" | "dnf"
    "replayOk": true,                    // scrambledFacelets + solve moves reach solved in the simulator
    "scrambleCorrected": false, "scrambleExtraMoves": 0
  },
  "phases": [
    {"name": "cross", "startMs": 0, "endMs": 0, "moves": 8, "recognitionMs": 0, "executionMs": 0},
    {"name": "f2l1", "slot": "FR", "startMs": 0, "endMs": 0, "moves": 9, "recognitionMs": 0, "executionMs": 0}
  ],
  "video": [                             // empty without a camera
    {"camera": "laptop", "segment": "solve", "file": "laptop.solve.mp4", "bytes": 23734012,
     "codec": "avc1.640028", "audio": "mp4a.40.2", "width": 1920, "height": 1080,
     "crop": {"x": 480, "y": 120, "w": 960, "h": 840}, "fpsNominal": 30, "frames": 721,
     "firstFrameHostMs": 1730640017211.9, "framesFile": "laptop.solve.frames.json",
     "syncResidualMs": 41.5, "truncatedStart": false,
     "captureLatencyMs": {"p50": 3.9, "p95": 10.5, "basis": "timestamp"},   // T5.3
     "encodeLatencyMs": {"p50": 18.3, "p95": 26.1},
     "motionPeakMs": 62.4, "motionSpreadMs": 48.5, "motionLagMs": 56.4,
     "audioLagMs": 25, "audioLagZ": 5.9}  // T6.2
                                         // "local": false once the MP4 left the device (T3.3;
                                         // written until T4.2a only)
  ],
  "gyro": {                              // T3.7: the attempt's gyroscope file (§11); null without one
    "file": "gyro.json", "samples": 1234, "fromHostMs": 1730639998012.5,
    "toHostMs": 1730640023340.7, "rateHz": 48.7, "truncatedStart": false
  },
  "resyncs": [                           // T3.7: the states adopted after moves went unseen; [] when none
    {"hostMs": 1730640001450.5, "facelets": "…54 chars…", "state": "scrambling"}
  ]
}
```

`index` is 1-based. `app` (T3.7) is the build that wrote the record, as `session.json` has it (§6);
absent from the files written before T3.7. `scrambledFacelets` is the scramble applied to a solved
cube, the state at `scrambleDone`, where the solve starts. `movesQtm` counts the quarter turns of
the solve's moves (a `2` counts two); it equals Cubeast's `quarter_turns` on all 300 fixtures.
`tps = movesQtm / (timeMs / 1000)`, rounded to two decimals. Cubeast's `tps` is not comparable:
it divides its `slice_turns` (two turns of one face merged into one double, turns of opposite
faces into one slice) by the time, so it is lower (3.39 against our 3.87 on average over the
fixtures). The `moves` array is the raw stream in the order the cube reported it, one entry per
face turn, including the corrections of a mis-scramble. Since T3.7 each move keeps `serial`, the
cube's move counter as its packet carried it (0 to 255, wrapping; null for a source without one),
and `packetLast`, whether the move was the newest of its Bluetooth packet, the one whose arrival
its `hostMs` measures (the older moves of a packet, recovered from its counter, share its time;
only `packetLast` moves are samples of `clock`, below); both absent from the files written before.
`slot` appears on the four f2l phases only.

A **DNF** (`status: "dnf"`, which the solver can mark at any moment before solved) has `timeMs`,
`tps` and `events.solveEnd` null and `replayOk` false; `phases` are the phases completed before
it and `crossFace` is null if the cross was not; `movesQtm` counts the solve's moves made. If the
solve had not started, `events.solveStart` and `inspectionMs` are null too, and so is
`events.scrambleDone` if the scramble was not done; `scrambleExtraMoves` then counts the extra
moves made so far.

When moves went unseen (the cube's reported state differs from the simulated one), the app adopts
the reported state (a resync); an event that state completes (`scrambleDone`, `solveStart`,
`solveEnd`) takes the time of the report, and the unseen moves are missing from `moves`, so
`replayOk` is false if they were solve moves. Since T3.7 `resyncs` logs each such adoption, in
order: `hostMs`, when the cube reported the state (the app asks for it when the tab comes back into
view and when the cube reconnects, and the cube sends it on its own now and then); `facelets`, the
state adopted; `state`, the attempt's state when the report came, during which the moves went
unseen (`scrambling`, `armed` or `solving`). Empty when none; absent from the files written before
T3.7, which read as empty.

`gyro` (T3.7) says what the attempt's gyroscope file holds (`gyro.json` in its folder, §11): `file`,
its name; `samples`; `fromHostMs` and `toHostMs`, the host times of its first and last samples;
`rateHz`, the samples per second over that span, to one decimal (0 with fewer than two samples);
and `truncatedStart`, whether the samples did not reach back to the window's start, 2 s before the
first scramble turn. Null without a file: a cube without a gyroscope (`cube.gyro` false in
`session.json`), or no sample in the attempt's window; absent from the files written before T3.7,
which read as null. The record is saved with `gyro` null when the attempt ends and again with the
summary a second later, when the file is written; the upload queue sends the attempt once it is
(§10).

`clock` is the cube clock fit of the attempt: the least-squares line `hostMs ≈ a·cubeMs + b` over
the attempt's moves that were the newest of their Bluetooth packet (as in §6: the older moves of a
packet carry the packet's arrival time), from its first move to `solveEnd` or the DNF, which are the
moves of `moves`. `residualP95Ms` is the 95th percentile (nearest rank) of their absolute residuals
(of the last 2000 if there are more), `samples` their number, and `clock` is null without two of
them at different cube times (a DNF before the second move). When the cube's clock starts again
during the attempt, so does the fit, which then covers the moves from there on (`samples` counts
those): when the cube reconnects, since its count restarts at 0, and when a pause between two moves
outlasts the cube's count of it (the GAN 356 i3 reports 65,535 ms for any longer pause,
`docs/DEVICES.md`). The app sees either as a move whose cube time, counted from the previous move in
the fit, is more than 1 s plus 1% of the host time between them behind its host time
(`CLOCK_RESTART_MS` and `CLOCK_RESTART_DRIFT` in `packages/core/src/clock.ts`), which the Bluetooth
jitter and the drift never cause; the moves before it are on the cube's previous clock, of which the
record keeps no fit, and their `hostMs` places them. Records written before the fit started again
with the cube's clock (`docs/PLAN.md` T2.9) may have one line through both clocks (attempt 6 of
`fixtures/hardware/2026-09-27-macbook-pro-2021-gan356i3.json`: a slope of −0.81, a `residualP95Ms`
of 48 s). The fit belongs to the attempt, not to the session: while it is turned the cube's clock
runs about 0.7% slow, steadily, and across the pauses between attempts both clocks advance equally,
so each attempt's line holds to the Bluetooth jitter, while one line through a session is off by
0.7% of every pause (`docs/DEVICES.md`, measured on the owner's cube in round 1). `a·cubeMs + b`
places a move on the host clock without the jitter of its `hostMs`, which is when its packet
arrived.

`video` lists the attempt's clips, one per camera and segment, files in the attempt's folder (§5):
the scramble and the solve, each with a margin before and after (`docs/PLAN.md` T2.4): the scramble
from 2 s before `scrambleStart`, but at most 60 s before `scrambleDone` (T2.9: a pause inside a
scramble is not worth minutes of video), to 1 s after `scrambleDone`, the solve from 3 s before
`solveStart` to 1 s after `solveEnd` or the DNF (none when the solve did not start). A clip begins
at the keyframe at or before its margin, so up to one keyframe interval (a second) earlier:
`firstFrameHostMs` is where it really begins. When its start is older than what the capture holds in
memory (the last 90 s), the clip begins at the oldest keyframe held, later than asked, and
`truncatedStart` is true (`notes` in `session.json` says how late, §6); the field is absent from the
files written before it existed (`docs/PLAN.md` T2.9), which read as false. A camera that was off
has no clips; a clip that could not be saved is missing, and `notes` in `session.json` (§6) says
why. `file` is `<camera>.<segment>.mp4` and `framesFile` `<camera>.<segment>.frames.json`, the times
of its frames (§9); `bytes` is the MP4's size; `codec` and `audio` are the codec strings of its
video and audio tracks (`avc1.640028`, `mp4a.40.2`), `audio` null without an audio track (when the
sound was recorded and a clip has none, `notes` in `session.json` says why, §6); `width` and
`height` are those of the encoded frames; `crop` is the camera's framing rectangle (§6) when the
clip was recorded. `fpsNominal` is the frame rate the camera's track reported and `frames` the
number of frames in the clip; the actual frame times are in the frames file, and a camera may
deliver fewer frames than its track says (`docs/DEVICES.md`). `firstFrameHostMs` is the host time of
the first frame (`t0HostMs` of the frames file), and `syncResidualMs` the camera's lag behind the
cube when the clip was recorded (`offsetMs` of `clock.cameras`, §6), null before a sync check.
`camera` is the label of the camera that recorded the clip, that of its entry in the session's
`cameras` and in `clock.cameras` (§6): an attempt during which the camera changed has its scramble
from one camera and its solve from the other.

Since T5.3 (issue #67) a clip says how its frames went through the capture pipeline and where its
camera's lag was during it. `captureLatencyMs` and `encodeLatencyMs` are each the median (`p50`) and
the 95th percentile (`p95`, nearest rank) over the clip's frames, in ms, null when none was timed.
`captureLatencyMs` is from each frame's capture to its arrival in the capture worker, the host time
its frame times come from (§9): with `basis` `capture-time`, from the frame's capture time on the
host clock as the browser gives it with the frame (`VideoFrame.metadata().captureTime`, which
Chrome fills on some tracks and versions), the latency itself; with `timestamp`, from the frame's own
timestamp, whose zero is the camera's, so the latency beyond the least one the camera's track gave
since it opened (its floor, carried across the pipeline's restarts on the track): a frame queued
anywhere between the camera's timestamp and the worker raises it, and nothing before the timestamp
does (what the camera itself takes stays in the sync check's lag). `encodeLatencyMs` is from that
arrival to the frame's encoded chunk. `motionPeakMs` is where the clip's motion peaks around the
solve's moves: the capture worker measures each frame's motion in the framing rectangle (the
changed area of the sync check's meter, §6, on a plane 160 or 320 pixels wide), the app puts each
frame's motion in the 10 ms bin of its time after each of the solve's moves, from 150 ms before to
300 ms after (the moves on the attempt's `clock` fit, `a·cubeMs + b`, where it is within 200 ms of
their arrival), averages each bin over the moves whose whole window lies among the frames, smooths
the bins over three, and refines the top bin with a parabola through it and its neighbours;
`motionSpreadMs` is the peak's width at half its rise above the bins' median. The meter runs from the
attempt's scramble done (the timer's `armed`: the solve comes next) until its solve clip is saved,
on the frames after the encoder has them (a phone's from the host's cut of the attempt's scramble,
which comes then, until its solve clip is saved: `docs/RTC.md` §9); the estimate is the host's, at
the attempt's end, a phone's clip's once its files came (its motion's times placed by its converted
frames file). Both are null for a scramble clip, when the motion was not measured (Settings → Camera,
"Measure the motion during solves", off; the meter over 3 ms a frame on the device, which turns it
off for the recording and says so; a phone's build before T5.3), with fewer than 10 such moves, or
without a clear peak (a rise under three times the bins' spread, their median absolute deviation as
a standard deviation, or under 0.1% of the pixels; a top bin at an end of the window). The peak sits
a little after the camera's lag (the hands' motion around each turn, a constant of the camera and
the hands), so `motionLagMs` anchors it to the camera's check: the check's `offsetMs` plus
`motionPeakMs` less the check's `motionPeakAtCheckMs` (§6), the camera's lag from this clip's own
moves, to set against its `syncResidualMs`; null without a peak, or without a check that kept its
own. **But for a clip whose frames the sensor timed** (N4: the camera's `remote.platform` is
`android-native` and the clip's `captureLatencyMs.basis` is `capture-time`, `docs/RTC.md` §12): where the
check kept no peak, 0 stands for it, and `motionLagMs` is the check's `offsetMs` plus `motionPeakMs`. Such
frames carry no delivery in their times, so that what is left of the constant is the hands' alone, and it
measured near 0: the solve clips' peaks were at −0.8, −1.8 and −1.2 ms at the median in the three
recordings of 2026-12-31 (7, 22 and 21 clips), and the one check with a peak had it at −3.7. The rule is so
within some 4 ms of an anchored one. It holds for the clips written since N4; those written before keep their
null, and their `motionPeakMs` and the session's `offsetMs` give the same number. A remote camera's clip takes the latencies its phone's capture measured, and its motion when
the phone sends the solve's with the clip (`docs/RTC.md` §9, `cut-done`); a phone's build before
T5.3 sends neither, and they are null. The five fields are absent from the files written before
T5.3.

`audioLagMs` (T6.2) is where the clip's **sound** is, by the cube's own clicks: a move made at host time
`m` (on the attempt's `clock` fit, as above) is heard `m + audioLagMs − firstFrameHostMs` ms into the
clip; negative when the sound leads. The clip worker decodes the clip's sound once, after writing the
clip, and takes its onsets: the rises, a millisecond apart, of its level between 2 and 10 kHz, the
loudest 2% of them held to one height so that a knock on the table does not outweigh the clicks. Their
mean at the segment's moves, over the lags from −2,500 to +500 ms and smoothed over 15 ms, peaks at the
lag; `audioLagZ` is how far that peak stands above the mean over all the lags, in their standard
deviations. Both are null without sound (so for every camera but the one the microphone records with,
and for the phones, whose clips the host does not measure), with fewer than 10 moves within the sound,
when no lag stands out (`audioLagZ` under 5: moves put at random reach it in about one clip in a hundred,
so that a single clip's lag far from its session's is chance; a sound over 2.5 s early is not found), and
when the sound has a **gap** (more than 40 ms between two of its chunks: audio lost before the encoder
within the clip). Browsers' decoders count samples from the first chunk, so that they, and most likely the
players, hear the sound after a gap early by it: no one lag would hold for the clip (`audioGapMs` in the
`clip.saved` event, `docs/DIAGNOSTICS.md`, says how long the gaps are). **A null is common on short
segments, and says nothing of the sound**: in a simulation where 70% of the moves click, within ±15 ms, in
white noise, the lag is not found in about 44 clips of 60 with 10 moves, 26 to 40 of 60 with 20, 19 to 27
of 60 with 30 and 2 to 6 of 60 with 60. So many scramble clips have none; read a session's lag from its
solves. It is a lag of the sound against
the cube, `syncResidualMs` of the picture against the cube: the sound comes before the picture of the
same turn by `syncResidualMs − audioLagMs`. Both fields are absent from the files written before T6.2,
among them the clips of 2026-12-31 whose sound is 0.9 s early (`docs/DEVICES.md`, "Audio").

A remote camera's clips (T4.2, `docs/RTC.md` §9) are entries like the others, named after its label,
and cut by the phone over the same windows on its own clock, widened on each side by the margin of
the host's clock estimate (at least 500 ms), since the phone's clock is only known to within it: they
may begin up to a keyframe interval and the margin earlier than the host's own clip, and end up to
the margin later. `firstFrameHostMs` is the phone's first frame time converted to the host clock
(`t0HostMs` of its frames file, which keeps the phone's own time and the estimate used, §9), `crop`
the phone's framing when it cut, `syncResidualMs` null until the phone's camera has a sync check of
its own in the session (T4.3), and then its `offsetMs` (§6), as a local camera's clips take theirs, and
`truncatedStart` true when the phone's buffer did not reach back to the window's start (`notes` says
how late, §6). A remote clip comes seconds after the attempt's end (cut once its window has ended,
then sent over the Wi-Fi); the attempt waits for it at most 120 s after its end before its upload
(§10), and a clip that comes later is added to the record then, and uploaded as an addition. A clip
that never comes is missing, and `notes` says whose.

`local` is false once the clip's MP4 is no longer on the device that recorded it: the upload queue
deleted it after the bucket confirmed it, by policy (`docs/PLAN.md` T3.3: "Keep local copies" off,
or the browser's storage past 70%); its frames file stays, and so does `attempt.json`. Since T4.2a
the field is not written: which clips' files a device still holds is its own to know, not the
dataset's, so `uploads.json` keeps it (§10, `local` false on the clip's MP4) and the attempt's folder
shows it, and the record does not change when a clip leaves the device (from T3.3 to T4.2 the app
saved the record again with `local` false, which the upload queue took for a changed record and
signed `attempt.json` again for). The files written by those builds keep the field, which the readers
take as before; true is never written, and the files written before T3.3 have none. The app sets it
in memory for its pages, from the attempt's folder, which the pages then say "in the cloud" for, in
place of playing or downloading the clip. The `attempt.json` uploaded to the bucket never has it,
since every clip is beside it there.

`packages/core/schema/session.schema.json` and `attempt.schema.json` (JSON Schema draft
2020-12) are §6 and this section in machine-readable form, for version 2; the version 1 files
are `session.v1.schema.json` and `attempt.v1.schema.json`.

## 8. Fixtures

`fixtures/solves.json`: real solves with `scramble`, `scrambled_facelets`, `solution` (the
raw `MOVE[ms]` stream on the cube clock), `moves` (parsed), `normalized`, the Cubeast result
columns and `cubeast_steps` (name, moves, recorded_moves, time, recognition_time,
execution_time, cumulative_time per step). `fixtures/identities.json`: solved state, the
`R` vector, states after short scrambles, sequences that return to solved, sequences that
do not. Generated from the owner's Cubeast export by a private script; treat as read-only.
`fixtures/hardware/`: session exports of the owner's manual rounds on real hardware (schema version
1 from round 1, version 2 with clips from the GAN 356 i3's), described in
`fixtures/hardware/README.md`; read-only too.

## 9. `frames.json`

`<camera>.<segment>.frames.json`, next to its clip (§5), holds the host time of every frame of the
clip (phase 2):

```jsonc
{
  "schema": 2,
  "camera": "laptop",
  "segment": "solve",
  "app": {"version": "0.6.0", "commit": "abc1234"},   // T3.7: the build that wrote the file
  "t0HostMs": 1730640017211.9,           // the first frame, on the host clock
  "dtMs": [0, 33.4, 33.3, 33.3, 66.7, 33.3, …],   // per frame, the time since the previous one
  "keyframes": [0, 30, 60, …],           // the frames a decoder can start at
  "arrival": {"offsetMs": 1730634807211.9, "residualP95Ms": 9.8}
}
```

`app` (T3.7) is the build that wrote the file, as `session.json` has it (§6); absent from the files
written before. Frame k is at host time `t0HostMs + dtMs[0] + dtMs[1] + … + dtMs[k]`, so `dtMs` has
one entry per frame and `dtMs[0]` is 0. The intervals come from the frames' own timestamps
(`VideoFrame.timestamp`: steady and exact for intervals, so that a dropped frame shows as a double
interval), never from when the frames reached the page, which jitters by ±10 ms and more
(`docs/DEVICES.md`). They are kept in steps of 0.1 ms without drifting: with `tₖ` the timestamp
of frame k in ms, `dtMs[k] = r(tₖ − t₀) − r(tₖ₋₁ − t₀)`, where `r` rounds to 0.1 ms, so that the
sums are the frames' times rounded to 0.1 ms (rounding each interval instead would add up to a
frame's time over a long clip). The frame rate is what these intervals say, whatever `fpsNominal`
says. `keyframes` are the indices of the keyframes, increasing and beginning with 0: a clip begins
at a keyframe.

`t0HostMs` places the clip on the host clock. `arrival` is the fit of the frames' arrival times on
their own timestamps, over the clip (`docs/PLAN.md` T2.2): the arrival time of a frame is the host
clock when the capture worker received it, and `offsetMs` is the median of arrival time minus
timestamp (in ms), so that `t0HostMs`, the first frame's timestamp plus `offsetMs`, has none of the
jitter of a single arrival; `residualP95Ms` is the 95th percentile of the absolute residuals, that
jitter. These times are when the frames reached the browser, later than the light by the camera's
own latency: that lag is the clip's `syncResidualMs` (§7), measured by the clapperboard (§6), for
the training pipeline to subtract.

A remote camera's clip (T4.2, `docs/RTC.md` §9) was timed by the phone's capture on the phone's own
clock, and the host converts its frames file as it writes it into the attempt's folder
(`remoteFrames` in `packages/core/src/remote-frames.ts`), which adds two fields, each there exactly
when the other is:

```jsonc
{
  "schema": 2,
  "camera": "phone-rear",
  "segment": "solve",
  "app": {"version": "0.6.0", "commit": "abc1234"},
  "t0HostMs": 1730640017190.4,           // the first frame on the host clock, through `remote`
  "t0RemoteMs": 1730640020317.8,         // T4.2: the first frame on the phone's own clock
  "dtMs": [0, 33.3, 33.4, …],
  "keyframes": [0, 30, …],
  "arrival": {"offsetMs": 1730634807190.1, "residualP95Ms": 6.1},   // on the phone's clock
  "remote": {"offsetMs": 3127.4, "driftPpm": 0, "rttMs": 112.3, "samples": 6,
             "residualP95Ms": 41.0, "since": 1730640001123.5,
             "converged": false, "takenMs": 1730640024012.5}       // T4.2: the estimate used (T4.3: the cut's)
}
```

`t0RemoteMs` is the phone's time of the first frame, as its capture placed it (the arrival fit above,
on the phone's clock). `remote` is the host's estimate of the phone's clock that converted it into
`t0HostMs` (§6's record: `offsetMs`, `driftPpm`, `rttMs`, `samples`, `residualP95Ms`, `since`), with
`converged`, whether the fit had converged then, and `takenMs`, the host time it was taken: the fit's
own once it kept 3 samples, before that the offset of its sample of least round trip, `driftPpm` 0.
Since T4.3 the estimate is the one the host took when it cut the clip, a line (the fit's offset at
its newest sample, and its drift) evaluated at the clip's own first frame: `offsetMs` is the offset
applied there (`t0RemoteMs − t0HostMs`, to 0.01 ms) and `driftPpm` the line's slope, so that the
record alone converts the clip's times again, and a clip whose file comes late (the phone gone for a
while, asleep) is converted as it was when it was cut; a clip the host did not cut (one the phone
offers after the host's page loaded again) takes the estimate when its file comes. In the files
written before T4.3 the estimate is the fit's when the file came, and `offsetMs` its offset at its
newest sample. `t0HostMs` is right to within that estimate's error, which the margin of the clip's
window covers (§7); the training pipeline may convert `t0RemoteMs` again with a better fit, the
session's `clock.cameras[camera].remote` at its end. The intervals, the keyframes and the
arrival fit are the phone's: intervals are the same on both clocks to the drift (50 ppm is a
millisecond in 20 s). The host's own clips have neither field.

## 10. Cloud records

From phase 3 the app keeps an index of the dataset in Firestore, in the Firebase project
`cubetrace-cacd9` (`docs/PLAN.md`, phase 3), beside the files of §5, which stay the records. A
document is what Firestore stores (numbers, strings, booleans, null, maps, lists); each kind of
document has its own schema version, as each file has. `firebase/firestore.rules` decides who may
read and write which (below).

### `users/{uid}`, schema version 1

The record of an account, `{uid}` its Firebase Authentication user id (`docs/PLAN.md` T3.0). The app
writes it at each sign-in, and at each start with an account signed in (once per page load), merged
into the stored document (Firestore's `set` with `merge`), so that `devices` gathers every device:

```jsonc
{
  "schema": 1,
  "createdMs": 1790000000000,            // when the account was created
  "displayName": "Ada Lovelace",         // null without one
  "email": "ada@example.com",            // null without one
  "devices": {"office-mbp": 1790000123456.7, "Android phone": 1790000200000.2},
  "viewer": {                            // T3.10: the clip viewer's choice per camera; absent before
    "laptop": {"latitude": 0, "longitude": 0, "mirror": "none"},
    "phone-rear": {"latitude": 90, "longitude": 180, "mirror": "left-right"}
  }
}
```

`createdMs` is Firebase Authentication's creation time of the account, in ms since 1970 (to the
second): the same on every device, so that every sign-in writes the value already there, which the
rules never let change. `displayName` and `email` are the Google account's. `devices` has an entry per
host label (Settings → This device, `host.label` in §6): that device's host clock (§1) when it last
signed in or started signed in. The app does not wait for the write: Firestore applies it to its
cache in IndexedDB at once and sends it when it can, after the network is back or after a reload;
when the server refuses it, Settings → Account says so and the console has
`cubetrace: The account's record (users/{uid}) could not be saved: …`.
`packages/core/schema/user.schema.json` (`USER_SCHEMA`) is this record in machine-readable form: what
the app writes. The document also holds `quota`, the upload quota, which only the functions write
(below, "Uploads").

`viewer` (T3.10, `docs/PLAN.md`) is how the clip viewer shows each camera's clips, by the camera's
label (the clip's `camera`, §7): `latitude` and `longitude`, where the player's camera looks at the
3D cube from, in degrees (0 and 0 straight on from the front; the latitude −90 to 90, 90 straight
above the cube; the longitude −180 to 180, 90 to the cube's right, 180 behind it), and `mirror`, the
reflection applied to the orientation shown (`none`, `left-right`, `up-down`, `front-back` or `all`:
across the plane normal to the viewer's X, Y or Z, or all three). The app writes it apart from the
sign-in's record, merged (Firestore's `set` with `merge` of `viewer` alone, with the cameras whose
choice changed), a second after the last change on the device, and reads it once at each sign-in
and at each start signed in, merging it with the device's choices: the device's for the cameras it
has set, the account's for the others, the account then written the device's (`ViewerSyncService`,
`docs/ARCHITECTURE.md`, "The clip viewer"). At most 8 cameras: the rules check each entry by its
place in the map, within the engine's budget of expressions, and refuse a ninth. A record written
before T3.10 has none, the sign-in's write never carries it, and Re-zero and Raw, which are per clip,
are not in it. `packages/core/src/user.ts` has the reader (`parseViewerChoices`, which leaves out an
entry that is not well formed), the merge and the diff.

### The account's cubes: `users/{uid}/cubes/{name}`, schema version 1

Settings' list of the cubes' MAC addresses (Settings → Cube MAC addresses, where the connect
dialog's "Remember it for this cube" keeps one too; `docs/PLAN.md` T3.4, issue #21), one document
per cube, so that an address typed once on a device of the account, such as a phone whose Chrome
cannot read it, is known on its other devices. `{name}`, the document's id, is the cube's Bluetooth
name as Settings has it: as Chrome's list of devices shows it, such as `GAN12ui_AB12` (Settings
matches names ignoring case).

```jsonc
// users/Xb3…uid/cubes/GAN12ui_AB12
{
  "schema": 1,
  "name": "GAN12ui_AB12",            // the document's id
  "mac": "AB:12:CD:34:EF:56",         // six hex bytes, upper case, colons between them
  "updatedMs": 1790000123456.7,       // when the entry last changed, on the changing device's clock
  "device": "office-mbp"              // the host label of the device that wrote it
}
```

`mac` is the address as Settings keeps it, normalized (`normalizeMac` of `packages/gan`): 17
characters. `updatedMs` is when the entry last changed, in ms on the host clock (§1) of the device
that changed it; each entry of Settings' list keeps it too (the settings in `localStorage`,
`cubetrace.settings`, are version 2 since T3.4: an entry stored before has none, and gets the time
it is first read, written back at once). A change is dated later than the entry it replaces, also
when that entry came from a device whose clock runs ahead. `device` is the host label (Settings →
This device, `host.label` in §6) of the device that wrote the document. An entry whose name cannot
be a document's id (empty, with a `/`, `.` or `..`, `__…__`, or over 1,500 bytes) stays on its
device, and Settings says so. `packages/core/schema/cloud-cube.schema.json` (`CLOUD_CUBE_SCHEMA`) is
this document in machine-readable form, and `parseCloudCube` (`packages/core/src/records.ts`) its
reader, which refuses a document of another version.

**Writing and merging.** Signed in, each change of the list writes its entry's document whole
(Firestore's `set`, without merge) or deletes it; an entry renamed, if only in case, writes its new
document and deletes the old one. Nothing waits for the server: Firestore applies the writes to its
cache at once and sends them when it can, offline once the network is back. At each sign-in, and at
each start signed in (once per page load), the device reads the account's cubes and merges them with
its list, by name ignoring case: their union, where of two copies of a cube the one with the later
`updatedMs` wins (for equal times, the account's, so that every device ends with the same), the
account's replacing the device's entry and the device's written to the account; and a deletion on
either side carried to the other. For the deletions, the device keeps, per account, each document's
`updatedMs` as it last read it from the server or had a write of it confirmed (`localStorage`
`cubetrace.cubeSync`, with the time of the last merge with the server's documents, which Settings
shows): an entry missing on one side in a version the server held was deleted on that side, and is
deleted on the other; one missing in a version the server never held is new there, and is added. A
change on one side wins over a deletion on the other. Read from the cache, the server out of reach,
a missing document is never taken for a deletion, and the merge is not the last one Settings shows.
A document that cannot be read (of another version) is left as it is, on both sides, and said; a
write the server refuses is said in Settings and once in the console (`cubetrace: cloud: The cube …
could not be saved to your account: …`), and tried again at the next change of the list or the next
start. Signed out, nothing is read or written, and the list is the device's alone.

**Never in the dataset.** The addresses are the account's, not the dataset's: no file of §5 holds
one (`cube` in session.json names the cube's model, hardware and firmware, never its address), so
neither an export (Sessions → Export) nor the uploads (T3.3: `attempt.json`, `session.json`, the
clips and their frames files) nor the session index (below) carries one.
`apps/web/src/app/session/session-macs.spec.ts` checks it on a session recorded with an address
typed and kept, and `apps/web/e2e/cube-macs.spec.ts` on an export, signed in with the list synced.

### The session index: `sessions/{id}` and `sessions/{id}/attempts/{index}`, schema version 2

The index of an account's sessions (`docs/PLAN.md` T3.1): through it the Sessions page of each of the
account's devices lists the sessions of the others, and the QA view counts what was recorded and what
is uploaded. A session's document is its `session.json` (§6) with `owner`; an attempt's is its
`attempt.json` (§7) without `moves`, which stay on the device that recorded it (and go to the bucket
in the uploaded `attempt.json`, T3.3), with `owner`, `device` and `upload`. So the fields of T3.7
reach Firestore with the records: `app`, `gyro` and `resyncs` on an attempt's document, `battery` and
`cube.productDate` on a session's (the QA view counts the attempts with a gyro file and the median of
their rates from `gyro`). The documents keep the schema version of the records they copy, 2; no
other was ever written. `{id}` is the session's id,
`{index}` the attempt's index zero-padded to 4 digits, as its folder (§5), so that a session's
attempts sort by index.

```jsonc
// sessions/3f1c…
{
  "schema": 2, "id": "3f1c…", "createdMs": 1730640000000.0, "app": {…}, "host": {…},
  "cube": {…}, "cameras": […], "clock": {…}, "audio": true, "settings": {…}, "notes": "",
  "summary": {"attempts": 17, "solved": 16, "dnf": 1},   // session.json, field for field (§6)
  "battery": [{"hostMs": 1730640000100.5, "level": 83}],
  "owner": "Xb3…uid"                                     // the account that wrote it
}
// sessions/3f1c…/attempts/0017
{
  "schema": 2, "session": "3f1c…", "index": 17, "app": {…}, "scramble": "…", "scrambledFacelets": "…",
  "crossFace": "D", "events": {…}, "clock": {…}, "result": {…}, "phases": […],
  "video": [{"camera": "laptop", "segment": "solve", "file": "laptop.solve.mp4", "bytes": 23734012, …}],
  "gyro": {"file": "gyro.json", "samples": 1234, …}, "resyncs": [],
                                                         // attempt.json without "moves" (§7)
  "owner": "Xb3…uid",
  "device": {"host": "office-mbp", "cameras": ["laptop"]},
  "upload": {                                           // as the app creates it; the functions' then
    "state": "pending",                                  // "pending" | "uploading" | "done" | "failed"
    "files": {"attempt.json": {"bytes": 6120, "doneMs": null}}
  }
}
```

`owner` is the Firebase Authentication uid of the account that wrote the document, which the rules
require on both kinds. `device` is what recorded the attempt, by which the QA view groups the
attempts: `host`, its session's host label (`host.label`, Settings → This device), and `cameras`, the
labels of its session's cameras, in their order. `upload` is the state of the attempt's upload
(below, "Uploads"): `state` is `pending` before anything is sent, `uploading`, `done` once every file
is confirmed, or `failed`; `files` has an entry per file, by name (`attempt.json`, each clip's
`<camera>.<segment>.mp4` and `<camera>.<segment>.frames.json`, `gyro.json` (T3.7), and
`session.json` on the attempt the session's file went with): `bytes`, its size, and `doneMs`, when
its upload was confirmed, in ms, null until then. **The app writes `upload` once, when it creates the
attempt's document**: `pending`, with the files of the attempt's folder that the device has then and
their sizes there (an `attempt.json` as the store writes it, an MP4 as its clip's `bytes`, a frames
file or the gyro file as the file system has it; one that cannot be read there is left out), each
`doneMs` null. An attempt's document is created when the attempt ends, before its clips are cut and
its gyro file is written, so its `files` names `attempt.json` alone, and the other files are added by
the uploads as they are signed; from then on only the functions write `upload` (T3.2), and the rules
refuse the app's changes to it.

**Writing.** With an account signed in, every save of a session (its creation, its summary after each
attempt, a note, a camera, a sync check) writes its document, and every save of an attempt (when it
ends, again when a clip is attached, and when its clips leave the device once uploaded, T3.3) writes
the attempt's, each merged into the stored one
(Firestore's `set` with `merge`: a field the server added stays): the first write of an attempt's
document carries its `upload`, the later ones every field but `upload`; the timer's Delete last
deletes the attempt's document. Firestore applies the writes to its cache in IndexedDB at once and
sends them when it can, offline after the network is back, across reloads; the saves of the records
never wait for them. **Demo sessions are never written**: a session whose cube is the fake cube
(`cube.hardware` is `simulated`). A session saved while no account is signed in on the device (made
signed out, or changed after a sign-out, or before a remembered account has loaded) is written whole,
its document and its attempts' in one batch, by the catch-up that runs when an account signs in, and
at each start signed in: the sessions of the device that are not in the account's index, the oldest
first, at most 300 documents at a time (the rest wait for the next start). For each one, it first asks
the index which of its attempts are there (`where('owner', '==', uid)` on its attempts; the server, or
offline the cache): those it writes without their `upload`, the others it creates with theirs; a
session whose attempts cannot be asked for waits for the next catch-up. Which sessions of the
device are all in an account's index is kept on the device (`localStorage` `cubetrace.sessionIndex`,
by uid, with when the server last confirmed a write, the QA view's last sync). Deleting a session on
a device deletes that device's copy only: its documents stay in the index, as its uploads will in the
bucket. A write the server refuses (the rules, a document too large) is said once per session and
page load: in the console (`cubetrace: cloud: …`), on the Sessions page, and in the session's
`notes`, `cloud: attempt 17 could not be indexed: <reason>` (§6), unless the notes have that line;
the session is then written whole again by the next catch-up.

**Reading.** The Sessions page reads the account's 100 newest sessions,
`where('owner', '==', uid)` ordered by `createdMs` descending (the composite index of
`firebase/firestore.indexes.json`, owner ascending and `createdMs` descending, serves the query; the
emulator needs none); a session's page reads its document and its attempts
(`where('owner', '==', uid)`, by document id); the QA view the attempts of the 50 newest sessions.
Offline, the queries read Firestore's cache, with this device's unsent writes in it. The app reads the
documents with `parseCloudSession` and `parseCloudAttempt` (`packages/core/src/records.ts`), which
accept exactly what the schemas accept and leave out, with why, a document of another version.
`packages/core/schema/cloud-session.schema.json` (`CLOUD_SESSION_SCHEMA`) and
`cloud-attempt.schema.json` (`CLOUD_ATTEMPT_SCHEMA`) are this section in machine-readable form; they
keep every field of `session.schema.json` and `attempt.schema.json` as those have them.

### Uploads: `users/{uid}.quota` and an attempt's `upload` (T3.2)

The functions (`functions/README.md`) keep two fields through the Admin SDK, past the rules:

```jsonc
// users/{uid}
"quota": {"day": "2026-10-01", "bytes": 43000, "files": 3}

// sessions/{id}/attempts/{index}
"upload": {
  "state": "uploading",                  // "pending" | "uploading" | "done" | "failed"
  "files": {                             // by file name in the attempt's folder (§5)
    "attempt.json": {"bytes": 18220, "doneMs": 1790889065000},
    "laptop.solve.mp4": {"bytes": 23734012, "doneMs": null}
  }
}
```

- `quota` is what `signUpload` has signed for the account on `day`, the UTC day (`YYYY-MM-DD`): the
  bytes and the files, every signature counted, a file signed again included; a call on another day
  counts from zero. The account reads it with its record and can neither write it nor delete a record
  that holds it (the rules, below). When the record is not there yet, the functions create the
  document with `quota` alone, and the app's next merge adds the record's fields.
- An attempt's document id is its folder's name (§5): `0001` for `index` 1, `0017`, `12345`. The
  functions find the attempt of a call's `attemptIndex` by it.
- `upload` is created with the attempt (T3.1: `pending`, with the files the device has then, each
  `doneMs` null; the app never writes it again, and the rules refuse it to). `signUpload` sets
  `state` to `uploading` and `files[path]` to `{bytes, doneMs: null}` for each file it signs (a file
  signed again starts again); `confirmUpload` sets a file's `doneMs`, the server's clock in ms since
  1970, once its object is in the bucket with that size, and `state` to `done` once every file of
  `files` has one. The functions never write `pending` or `failed`, and keep any other field of
  `upload` as it is. `path` is the file's name in the attempt's folder (`attempt.json`,
  `<camera>.<segment>.mp4`, `<camera>.<segment>.frames.json`, `gyro.json`), or `session.json`, the
  session's file, recorded on the attempt it was uploaded with; at most 33 files in one call (seven
  cameras' clips in an attempt). An attempt with one camera and a gyroscope is six files (T3.7:
  `gyro.json` after the clips), ten with a paired phone's two clips and their frames files (T4.2),
  each camera four more: the owner's rig of 2026-10-15, two cameras of the laptop and two phones, is
  eighteen (T5.5), plus `session.json` now and then, each signature a file of the day's quota: with
  the 8,000 files and 40 GB a day set on 2026-10-15 (3,000 and 15 GB since 2026-10-03, 1,200 and 6 GB
  before), about 420 attempts of four cameras upload in a day (about 85 MB each, 9 MB a laptop clip
  and 12 MB a phone's), fewer with `session.json` (the owner reached 1,199 files on 2026-10-03 with
  171 attempts and the re-signatures of follow-up (g)).
- The objects are `users/{uid}/sessions/{id}/attempts/{index}/<path>`, and
  `users/{uid}/sessions/{id}/session.json` for the session's file, in the bucket of the configuration
  (`bucket/README.md`).
- Beside `sessions/`, `users/{uid}/diagnostics/{installation}/{recording}/<name>` holds the small files
  of the native camera app's recordings (N2a: `signDiagnosticUpload`, `docs/DIAGNOSTICS.md`): CSVs,
  logs and frames files of soaks, never a video. They are evidence, not the dataset: no record of
  this document names them, no reader of the dataset looks there, and deleting them loses no attempt.
  Their signatures count in the same `quota`.

### The upload queue on the device: `uploads.json` (T3.3)

Not a cloud record, but what this device knows of its uploads: the upload queue
(`docs/ARCHITECTURE.md`, "Uploads") keeps its state in `uploads.json`, at the root of the origin
private file system beside `sessions/` (§5), written whole under a temporary name and moved into
place as the records are, a tenth of a second after a change (and at once when the page goes away),
so that a reload, or the next start, resumes where the queue was. Its own version is 1; a file of
another version, or not JSON, reads as empty, and an entry that is not well formed is left out (the
index then says what is uploaded, below).

```jsonc
{
  "schema": 1,
  "accounts": {                          // by uid: each account's uploads apart
    "Xb3…uid": {
      "pausedUntilMs": null,             // the day's quota used up until then (resetsAtMs); null
      "sessions": {
        "3f1c…": {
          "sessionJson": {"hash": "6229c326114b0d16", "bytes": 2714},   // last confirmed; null before
          "attempts": {
            "0001": {                    // the attempt's folder
              "scrambleShown": 1790898235052.3,
              "files": {
                "attempt.json": {"bytes": 16210, "hash": "a8bfb37157785f79", "state": "done",
                                 "tries": 1, "doneMs": 1790898238715},
                "laptop.solve.mp4": {"bytes": 913384, "state": "done", "tries": 1,
                                     "doneMs": 1790898238779, "local": false},
                "laptop.solve.frames.json": {"bytes": 948, "state": "pending", "tries": 1,
                                             "error": "the bucket answered 503"},
                "session.json": {"bytes": 2714, "hash": "6229c326114b0d16", "state": "uploading",
                                 "tries": 1}
              }
            }
          }
        }
      }
    }
  }
}
```

A file's `state` is `pending` (to sign and send), `uploading` (signed and being sent, or sent and
being confirmed), `done` (confirmed in the bucket) or `failed` (refused for good, until Retry);
`bytes` is its size, what it is signed for; `tries` the PUTs begun (and the confirmations asked for a
file that may have been sent before a reload); `error` why its last try failed; `doneMs` when the
bucket confirmed it, on the server's clock (`upload.files[path].doneMs` of the index); `local` false
for a clip's MP4 deleted from the device (what the device knows of its clips, which the record does
not say since T4.2a: a clip's MP4 missing from its folder is done when this file, or the index, has
it done); `hash` for `attempt.json` and `session.json`, made from
their records, a 64-bit hash of the text uploaded (two FNV-1a passes), by which the queue tells that
a record changed since. `tries` 0, `error` null and `doneMs` null are left out. `scrambleShown` is
the attempt's `events.scrambleShown`, which tells it from another attempt that took its index after
Delete last (whose upload starts afresh). `session.json` is listed with the attempt it rides with,
and `sessionJson` is the session's file last confirmed. It goes once it has stayed the same for two
minutes, and a paired phone's clock sync is written into it every minute while it is converged (§6), so
**a session with a phone connected has no `session.json` in the bucket, or an old one, while its attempts are
all there**: by design (T4.2a, N3), the file goes two minutes after the phone left, or, when the page is closed
before that, at the app's next start on that device. Until then the index's session document (above) has the same
fields. A file `uploading` when the page went is
confirmed first at the next start (its PUT may have finished) and sent again only when the bucket
does not have it. For an attempt this file does not know, or not as all done, the queue asks the
index for its `upload`, and takes as done a file that the index confirmed with the same size: a device
whose `uploads.json` was lost, or written late, sends nothing twice. A session deleted from the device
leaves the file at the queue's next look.

### The diagnostics events: `users/{uid}/events/{eventId}`, schema version 1

The account's log of the app's own use (`docs/PLAN.md` T3.9, `docs/DIAGNOSTICS.md`): one document
per event, created by the device that saw it, never changed or deleted by the app, which the
coordinator's round report reads as the evidence of the manual rounds and the QA view sums.
`{eventId}` is made on the device: the event's time as 13 digits, a dash and 8 random hex digits
(`eventId` in `packages/core/src/cloud-event.ts`), so that a device's ids sort by time.

```jsonc
// users/Xb3…uid/events/1790000012345-a1b2c3d4
{
  "schema": 1,
  "tsMs": 1790000012345.5,                       // when it happened: host ms (§1) on the device's clock
  "kind": "attempt.done",                         // what: a dotted lowercase name of the catalogue, ≤ 64 characters
  "app": {"version": "0.6.0", "commit": "abc1234"}, // the build that wrote it, as session.json's app
  "device": {"label": "office-mbp", "platform": "macOS", "installed": false,
             "installation": "0a1b2c3d"},          // T5.6; and "model" where the browser gives one
  "session": "3f1c…",                             // the session it belongs to, when it belongs to one
  "attempt": 17,                                  // the attempt it belongs to (its index), when it does
  "data": {"status": "solved", "timeMs": 14990, "clips": 2, "replayOk": true, "gyroRateHz": 49.8}
}
```

`device` is the host label the account records (`host.label` of §6), the host's platform
(`host.platform`) and whether the app ran installed (display mode `standalone`), and since T5.6
`installation`, the first eight characters of the device's installation id (8 lowercase hex digits;
never the whole id), which tells two devices of one label apart, and `model`, the device's model
where its browser gives it (at most 100 characters); absent from the events written before. The
native camera app (N2a, `android/`) writes the same documents: its `device` is `{"label": "moto g60",
"platform": "Android", "installed": true, "installation": "0a1b2c3d", "model": "motorola moto g60"}`,
the label the phone's name (its model by default) and the installation the first eight digits of an id
the app made for itself, so that the app and Chrome on one phone are two devices; it writes neither
`session` nor `attempt`. `data` holds the
event's facts, by name (`docs/DIAGNOSTICS.md` names each kind's): at most 32, each a text of at most
500 characters, a number, a boolean or null, or a map of those (one level of nesting at most).
Never a MAC address, an email, a file's contents, a user agent or another account's uid: the
builder, `cloudEvent`, holds every event to the shapes above, cuts longer texts and scrubs what
looks like a MAC address or an email. `packages/core/schema/cloud-event.schema.json`
(`CLOUD_EVENT_SCHEMA`) is this document in machine-readable form, `parseCloudEvent` its reader.

**Writing.** Signed in, with Settings → Account → Diagnostics on (the default), the app queues the
events in memory and writes them in one batch (Firestore's `writeBatch`, each document `set`
whole) 5 s after the first of them, at 20 of them, and when the page is hidden or goes away;
Firestore's persistent cache carries a batch while the device is offline. Signed out, the events
wait in memory (the last 500) for a sign-in during the page's life, and are gone with the page;
nothing of them is kept on the device but the day's count, for the cap of 5,000 events a device
writes in a local day (`localStorage` `cubetrace.diagnostics`), past which only the `error.*` kinds
go. A write the server refuses is said once in the console (`cubetrace: diagnostics: …`) and
dropped: the diagnostics never record themselves. The native app holds its events to the same shapes
with a builder of its own (`CloudEvent.kt` in `android/`) and writes them by the same rhythm, with a cap
of its own of 5,000 a day and no switch: signed in, it writes them.

**Reading.** The QA view reads the account's 500 newest events (`orderBy('tsMs', 'desc')`, a
single-field index, which Firestore keeps by itself); the round report reads every account's events
of the last days with the Admin SDK, past the rules (`npm run round-report`, `docs/DIAGNOSTICS.md`).

### The signaling of the remote cameras: `sessions/{id}.pairing`, `sessions/{id}/peers/{peerId}` and its candidates (T4.0)

The documents through which a phone joins a session as a remote camera (`docs/RTC.md` §5, `docs/PLAN.md`
phase 4): the FirebaseRTC pattern, the offer and the answer in one document, the ICE candidates of
each side in a subcollection under it. They are the account's own, never the dataset's (no file of §5
holds them), and short-lived: the host deletes a peer's documents whenever its connection with that
phone ends (Leave, Remove, the session's end, a drop, after which the phone calls again with a new
document), and those of a call it does not take (a wrong, stale or used token) as soon as it sees
them. Nothing deletes them by age: the documents of a call that no host page took (the host's page
gone) stay, an offer's until the next Add camera of that session, one the phone marked closed for
good.

```jsonc
// sessions/3f1c…                                       the session's document (above), plus:
"pairing": {"tokenHash": "7f83b165…6d9069", "expiresMs": 1790000600000}   // null once closed; absent before

// sessions/3f1c…/peers/2b7d…                          schema version 1
{
  "schema": 1,
  "owner": "Xb3…uid",                 // the account that owns the session; both devices are signed in to it
  "role": "camera",                   // phase 4 has cameras only
  "createdMs": 1790000000123.5,       // when the phone wrote it, on its clock
  "tokenHash": "7f83b165…6d9069",     // SHA-256 of the pairing token the phone presents, 64 lowercase hex digits
  "offer": {"type": "offer", "sdp": "v=0\r\n…"},   // the phone's; null before an ICE restart's new offer
  "answer": {"type": "answer", "sdp": "v=0\r\n…"}, // the host's; null until it answers
  "state": "answered"                 // "offered" | "answered" | "closed"
}

// sessions/3f1c…/peers/2b7d…/callerCandidates/<auto id>   the phone's (the caller's) ICE candidates
// sessions/3f1c…/peers/2b7d…/calleeCandidates/<auto id>   the host's (the callee's)
{"candidate": "candidate:1 1 udp 2122260223 192.168.0.7 54321 typ host", "sdpMid": "0", "sdpMLineIndex": 0,
 "createdMs": 1790000000200}         // RTCIceCandidateInit, with when it was written; no schema field
```

`pairing` is the one field of the session's document that is not the record's: the host writes it
apart from the record's saves (`AccountBackend.writePairing`, a merge), when it shows the QR code
(`tokenHash`, the SHA-256 of the token as the QR carries it, and `expiresMs`, until when the host takes
it: 10 minutes), and sets it to null once a phone paired or the host closed the pairing; a phone reads
it to check its token before writing anything (`checkPairing`); `sessionOfDocument` leaves it out of
the record, and it never reaches `session.json`. `{peerId}` is the phone's choice
(`crypto.randomUUID()`). `offer` and `answer` are `RTCSessionDescriptionInit` as the browsers give them,
the SDP at most 20,000 characters (a typical one has one to three thousand); the phone's `Signaling`
creates the document with its offer in the `offered` state, the host's writes its answer and
`answered`, an ICE restart replaces the offer and clears the answer, and the phone marks `closed` when
it leaves. The candidates are `RTCIceCandidateInit` (the line at most 1,000 characters, empty for the
end-of-candidates mark; `sdpMid` and `sdpMLineIndex` null when the browser leaves them out) with
`createdMs`, under auto ids, never changed; each side adds to its own collection and watches the
other's. `packages/core/schema/cloud-peer.schema.json` (`CLOUD_PEER_SCHEMA`) and
`cloud-candidate.schema.json` (`CLOUD_CANDIDATE_SCHEMA`) are the documents in machine-readable form,
`parseCloudPeer`, `parseCloudCandidate` and `parseSessionPairing` (`packages/core/src/records.ts`)
their readers, `cloudPeer` and `cloudCandidate` (`cloud-peer.ts`) their builders; the schema of the
session's document (`cloud-session.schema.json`) has `pairing`.

### The rules

`firebase/firestore.rules`, tested against the Firestore emulator by `firebase/rules.test.ts`
(`npm run test:rules`, in CI) and deployed on merge by `.github/workflows/firebase.yml`:

- `users/{uid}`: only the account `uid` reads, writes and deletes it; it writes only the record's
  fields (`schema` 1, `createdMs` a number, `displayName` and `email` text or null, `devices` a map,
  and `viewer`, if there, a map of at most 8 entries, each a map of exactly `latitude`, a number from
  −90 to 90, `longitude`, from −180 to 180, and `mirror`, one of the five; T3.10), and never changes
  `createdMs` once set. `quota` is the functions': the account reads it, never
  creates, changes or removes it, and cannot delete a record that holds it, which would start the
  day's count again.
- `sessions/{id}` and `sessions/{id}/attempts/{index}`: only the account that `owner` names reads,
  updates and deletes one; a new one must name its writer as `owner`, an attempt only under a session
  of the same `owner` (in the same batch or before); `owner` never changes. A query must ask for the
  account's own documents (`where('owner', '==', uid)`). Their shape (T3.1): a session's document has
  an integer `schema` and its path's `id`; an attempt's an integer `schema`, its path's session as
  `session` and its path's index as `index` (`0017` is 17), `device` and `upload` maps, and no
  `moves`; and the account never changes an attempt's `upload` once the document exists (the
  functions do, past the rules). The fields of T3.7, where a document has them: a session's `cube`
  is a map whose `productDate`, if there, is text or null, and its `battery` a list; an attempt's
  `app` is a map of exactly `version` and `commit`, both text, its `gyro` null or a map of exactly
  `file` (`gyro.json`), `samples` (an integer from 1), `fromHostMs`, `toHostMs` and `rateHz`
  (numbers, the rate from 0) and `truncatedStart` (a boolean), and its `resyncs` a list. A session's
  `pairing` (T4.0), where it has one, is null or a map of exactly `tokenHash` (64 lowercase hex
  digits) and `expiresMs` (a number).
- `sessions/{id}/peers/{peerId}` and its `callerCandidates/{id}` and `calleeCandidates/{id}` (T4.0,
  `docs/RTC.md`): the session's owner only, for every document. A peer document carries `owner` as the
  attempts do: only that account reads (a query asks `where('owner', '==', uid)`), updates and
  deletes it, a new one names its writer under a session of the same owner, and `owner` never
  changes; a get of a peer document that is not there is the session's owner's too, so that the
  phone's watcher hears the deletion rather than a refusal. The document is whole and valid after
  every write: `schema` 1, `role` `camera`, `createdMs` a number, `tokenHash` 64 lowercase hex
  digits, `offer` null or a map of exactly `type` (`offer`) and `sdp` (text of at most 20,000
  characters), `answer` null or the same with `type` `answer`, `state` one of `offered`, `answered`,
  `closed`, and no other field. A candidate, which carries no owner, is read, created and deleted only
  by the owner of the session it is under (one `get` of the session's document per request), only in
  those two collections, created only under a peer that exists and whole and valid (`candidate` text of
  at most 1,000 characters, `sdpMid` null or text of at most 100, `sdpMLineIndex` null or an integer
  from 0, `createdMs` a number, no other field), and never updated.
- `users/{uid}/cubes/{name}` (T3.4): only the account `uid` reads, lists, writes and deletes them; a
  document must be whole and valid after every write: `schema` 1, its path's name as `name`, `mac`
  six hex bytes in upper case with colons between them, `updatedMs` a number from 0, `device` a
  non-empty text, and no other field.
- `users/{uid}/events/{eventId}` (T3.9): only the account `uid` creates and reads (lists) them;
  nothing updates or deletes one, not even the account. A new document must be whole and valid:
  `schema` 1, `tsMs` a number, `kind` a dotted lowercase name of at most 64 characters, `app` a map
  of exactly `version` and `commit` (text), `device` a map of `label` (non-empty text),
  `platform` (text) and `installed` (a boolean), and since T5.6, if there, `installation` (8
  lowercase hex digits) and `model` (1 to 100 characters), nothing else, `session` (if there) a
  non-empty text, `attempt`
  (if there) an integer from 1, `data` a map of at most 32 fields, and no other field; its id the
  event's time as 13 digits and 8 hex digits.
- Nothing else: no other collection, no other subcollection of a user's record, and nothing for
  anyone signed out.

## 11. `gyro.json`

`gyro.json`, next to `attempt.json` in the attempt's folder (§5), holds the cube's gyroscope reports
over the attempt's window (T3.7): from 2 s before the first scramble turn (the scramble clip's
margin; from 2 s before the scramble was shown, for an attempt without a turn) to 1 s after
`solveEnd` or the DNF (the clips' margin), one continuous stretch, the inspection and the pickup in
it. Its schema version, 1, is its own (`packages/core/schema/gyro.schema.json`; the reader is
`parseGyro`).

```jsonc
{
  "schema": 1,
  "session": "3f1c…",
  "index": 17,
  "app": {"version": "0.6.0", "commit": "abc1234"},   // the build that wrote the file
  "t0HostMs": 1730639998012.5,           // the first sample, on the host clock
  "dtMs": [0, 20.1, 19.9, …],            // per sample, the time since the previous one (§9's convention)
  "q": [x, y, z, w, x, y, z, w, …],      // unit quaternions, flat, four per sample, to 5 decimals
  "v": [x, y, z, x, y, z, …],            // the angular velocity's raw integers, flat, three per sample; null when the cube gives none
  "truncatedStart": false                // true when the buffer did not reach back to the window's start
}
```

Sample k is at host time `t0HostMs + dtMs[0] + … + dtMs[k]`; its quaternion is `q[4k..4k+3]` and
its velocity `v[3k..3k+2]`. `dtMs` is kept as the frames files keep their intervals (§9): the
differences of the sample times rounded to 0.1 ms, so that the sums do not drift, `dtMs[0]` 0. The
host time of a sample is when its Bluetooth packet reached the page, as a move's `hostMs` is (whole
milliseconds from the driver, so the intervals are whole too); the cube's own clock is not in the
gyro packets. `q` is the orientation as the cube reports it, to 5 decimals (the packets carry 15-bit
fractions), `x, y, z, w` with the scalar last. **The cube's frame**, as the driver states it:
right-handed, +X through the red face, +Y through the blue face, +Z through the white face. The
yaw (the turn about the vertical) has an arbitrary reference and drifts, since the cube has no
magnetometer; the pitch and roll are gravity's. The clip viewer (T3.8) shows a 3D cube from these
samples: at the host time a frame shows (the clip's `firstFrameHostMs` plus the time into the clip,
less the camera's lag, `syncResidualMs` of §7) it takes the sample there, or the slerp of the two
around it (the first or last sample beyond the file's span; nothing before the first sample of a
truncated file), relative to the sample at the clip's first frame by default, so that the yaw's
reference does not matter, or raw on request; the cube's frame above is carried into cubing.js's
(+X through R, +Y through U, +Z through F: `(x, y, z) → (x, z, −y)`). `v` is the angular velocity
per axis as the cube reports it, raw: the Gen2 cubes (the GAN 12 ui FreePlay, the GAN 356 i3) send
4-bit signed values, −7 to 7, per packet, in the cube's units; null when the cube's gyro packets
carry none (a sample without one among others is 0).

The samples come from a ring buffer of the page's gyro events (`GyroBuffer` in
`packages/core/src/gyro.ts`): typed arrays holding the last 10 minutes, sized for 100 Hz (a GAN cube
reports at 50 to 100 Hz; a faster cube keeps less time), filled without allocating per event. The
buffer is the page's, not a connection's: the host clock runs on across the cube's reconnections, so
an attempt that spans one keeps its samples from before it, with the gap between them in `dtMs`. A
window older than the buffer begins at its oldest sample and says `truncatedStart` (the first
attempt of a page whose demo cube connected a moment before its scramble, say). The file is written
once per attempt, a second after its end (`GYRO_TAIL_MS` plus `GYRO_SETTLE_MS`, 250 ms, for the last
reports to arrive), with or without a camera, as compact JSON with a final newline, under a
temporary name moved into place (§5); `attempt.json` is then saved again with its summary, `gyro`
(§7), and the upload queue sends both (§10). No file for a cube without a gyroscope (`cube.gyro`
false), or an attempt without a sample in its window; a file that could not be written is noted in
the session's `notes`, `gyro failed: attempt <index>: <reason>` (§6), and the record keeps `gyro`
null. The pickup (§3) is detected as before, from the live events; the file is the record of them.
Size: about 46 bytes a sample, so about 92 KiB for a 20 s solve at 50 Hz (a 15 s scramble, 3 s of
inspection and the margins, 2,049 samples) and 183 KiB at 100 Hz. The rate of the owner's cubes is
measured by the first capture after T3.7 (`docs/DEVICES.md`).
