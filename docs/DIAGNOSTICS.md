# Diagnostics

The app's own log of its use, kept in the account (`docs/PLAN.md` T3.9): signed in, each device
writes an event for the facts that `docs/MANUAL-TESTS.md` asked the owner to write down (the app
started on which build, a cube connected and how its address came, an attempt ended and with what,
a clip saved or not, a sync check's lag, an upload's state, an error), into `users/{uid}/events` in
Firestore (`docs/DATA-MODEL.md` §10). The coordinator reads them with the round report below and
ticks the rounds' checklists from them; the owner looks only at what the events cannot show (the
"Still needs eyes" column). Signed out, nothing leaves the device, as the README promises: the
events raised then wait in memory for a sign-in during the page's life, and are gone with the page.

## The event

One document per event, `users/{uid}/events/{eventId}`, created whole by the device that saw it
and never changed or deleted by the app (the rules, `firebase/firestore.rules`); its id is the
event's time as 13 digits, a dash and 8 random hex digits, so that a device's ids sort by time.

```jsonc
// users/Xb3…uid/events/1790000012345-a1b2c3d4
{
  "schema": 1,
  "tsMs": 1790000012345.5,                       // host ms on the device's clock (§1 of the data model)
  "kind": "attempt.done",                         // the catalogue below
  "app": {"version": "0.6.0", "commit": "abc1234"}, // the build that wrote it
  "device": {"label": "office-mbp", "platform": "macOS", "installed": false,
             "installation": "0a1b2c3d"},          // T5.6; and "model" where the browser gives one
  "session": "3f1c…",                             // when it belongs to a session
  "attempt": 17,                                  // when it belongs to an attempt (its index)
  "data": {"status": "solved", "timeMs": 14990, "clips": 2, "replayOk": true, "gyroRateHz": 49.8}
}
```

`device.label` is the host label the account records (Settings → This device), `platform` the
host's (`host.platform` of session.json) and `installed` whether the app ran installed (display
mode `standalone`); since T5.6, `installation` is the first eight characters of the device's
installation id (a UUID v4 the browser makes once and keeps in its Settings, never sent whole to the
account), which tells two devices of one label apart (two phones that both say "Android phone"),
and `model` the device's model where its browser gives it (Chrome on Android: `moto g60`); the events
of a build before T5.6 have neither, and the round report tells their devices apart by the label
alone. `data` holds the event's facts, named per kind below: at most 32, each a text
of at most 500 characters, a number, a boolean or null, or a map of those (one level of nesting).
The builder (`cloudEvent` in `packages/core/src/cloud-event.ts`) holds every event to those shapes,
cuts longer texts and scrubs what looks like a MAC address or an email out of every text; the JSON
Schema is `packages/core/schema/cloud-event.schema.json` and the reader `parseCloudEvent`.

**Never in an event**: a MAC address, an email, a file's contents, a user agent, a video, a move
list, or another account's uid. The cube's events say how its address came (`stored`, `driver`,
`typed`), never which; `cubes.synced` counts the cubes, never names them; a failure to connect says
its kind, never its message, which may name the address typed; the device is its label,
platform, installation and model, not its user agent, and never its whole installation id. `apps/web/e2e/diagnostics.spec.ts` searches a run's events for an
address, an email and a user agent.

## The writer

`DiagnosticsService` (`apps/web/src/app/diagnostics/diagnostics-service.ts`), made on every page
load by the header's controls: `record(kind, data, scope?)`, called where a fact is known (the
services, never a template), never throws and never waits. An event is queued in memory and the
queue goes to Firestore in one batch (`AccountBackend.saveEvents`, a `writeBatch`) 5 s after its
first event, as soon as 20 are queued, and when the page is hidden (`visibilitychange`) or goes away
(`pagehide`); offline, Firestore's persistent cache carries the batch until the network is back,
across reloads. A batch flushed as the page goes away is not sure to arrive, though: the SDK
persists it in a moment the page may not have when it unloads at once (a reload, a closed tab), so
the last seconds of events before one can be lost; a page hidden and alive (a phone backgrounded,
another tab in front) has that moment, and the app's own navigation never unloads. An attempt's
`attempt.done` waits for its clips (a remote camera's too, T4.2) and gyro file (at most 15 s) and is
lost the same way if the page unloads before. The session and attempt under way (which `SessionService` keeps) go on every event
recorded without a scope of its own.

- **Signed in only.** With no account signed in, the events wait in a ring of the last 500 and go
  when a sign-in comes during the page's life (so that a session's start recorded before the
  sign-in is not lost); a reload empties the ring. A sign-out writes what is queued first, so that
  nothing goes under the next account.
- **The setting.** Settings → Account → Diagnostics, on by default: off, the app records one last
  `settings.changed` (`diagnostics` false), writes it, and keeps nothing more, not even the ring;
  on again, it records `settings.changed` (`diagnostics` true) and goes on. When the page is hidden
  or goes away, the switch's new value takes effect before what is queued is written, so its event
  goes with that batch even when the page is left right after the toggle.
- **The daily cap.** A device writes at most 12,000 events a local day, counted in `localStorage`
  (`cubetrace.diagnostics`, with the build last seen, for `app.start`); past it, only the `error.*`
  kinds go until the next day. An attempt with the camera on costs 3 events (`attempt.done`, two
  `clip.saved`), 6 with uploads (three `upload.state`): the end-to-end flows measure it and annotate
  their reports (`events per attempt`; the demo flow shows 7, four of them the demo cube's
  reconnection at each replay, `cube.disconnected`, `cube.connected` and the wake lock going and
  coming with it, which a real cube's session does not have). At the owner's cadence (130 to 150
  attempts a day) a device writes about 900 events of its attempts and about a hundred of the rest
  (the starts, the pages, the cube, the camera, the settings), so about 1,000 a day, within the cap
  and far under Firestore's free tier of 20,000 writes a day (the session index's writes, about
  three per attempt, come on top). A phone paired as a camera (T4.2) adds 6 events per attempt on
  the host (each clip's `remote.cut` sent and done, and its `remote.clip`) and none on the phone
  unless a cut fails, and `rtc.clock` once a minute while it is connected (60 an hour; while its
  clock sync is converged only, until T4.2b): about 2,100 a day with a phone. The cap was 2,000
  until T4.2a, which a day of more than about 155 attempts with a phone reached mid-session, and the
  evidence stopped there; 5,000 (T4.2a to 0.4.0) gave about 390 attempts with a phone and about 200
  with the whole rig of four cameras (about 20 events per attempt); 12,000 since 0.5.0 gives about
  600 with the rig, and Firestore's writes at that scale stay near its free tier of 20,000 a day,
  past which a write costs about US$ 0.002 per thousand (the `error.*` kinds go on
  past the cap all the same). The whole rig of phase 5 (T5.4) costs the host about 20 events per
  attempt: `attempt.done`, two `clip.saved` per camera of its own (two cameras since T5.5), six per
  phone paired (two phones since T5.6) and three `upload.state`, with `rtc.clock` twice a minute for
  the two phones (120 an hour): about 3,600 a day at the owner's 150 attempts over a four-hour evening,
  but the cap at about 200 attempts in a day of the whole rig, after which that day's evidence stops
  (the 749 attempts of 2026-10-10 to 10-12 were about 250 a day). The "After T5" round is to be done
  before that.
- **What goes wrong stays out.** A kind that is not one, facts that cannot be made into an event, a
  batch the server refuses: said once in the console (`cubetrace: diagnostics: …`) and dropped; the
  diagnostics never record themselves.

## The catalogue

Each kind with when it is recorded and what its `data` holds. Where a fact is null, the app did not
know it (a camera without a frame rate, a cube without a production date).

| Kind | When | `data` |
|---|---|---|
| `app.start` | The page loaded and the storage's persistence is known (a few ms in). | `installed`, `online`, `persisted` (`persistent`, `best-effort`, `unknown`, `unsupported`), `previousVersion` and `previousCommit` (the build last seen on this device; null on its first start), `updated` (that build differs: the update evidence), `firstStart` |
| `account.signin` | A sign-in ended: with the popup (`outcome` `ok`), a remembered account at start (`resumed`), or not (`failed`). | `outcome`, `installed`, `code` (failed: Firebase's, such as `auth/popup-closed-by-user`, or the error's name), `resumed` (a failed start) |
| `account.signout` | Sign out, written before the account goes. | `installed` |
| `network.changed` | The window's `online` or `offline` event. | `online` |
| `page.viewed` | The router ended a navigation (a session page carries the session viewed). | `page` (`timer`, `sessions`, `session`, `qa`, `settings`, `probe`, `capture-lab`), `demo` (the address asked for the demo) |
| `settings.changed` | A setting the checklists name changed (not its first value): `hostLabel`, `inspection`, `autoAdvance`, `scrambleOverPicture`, `idleDisconnectMinutes`, `camerasOn` (T5.5: how many of this device's cameras are on, Camera settings' switches; `camera.on` and `camera.off` name them), `cameraResolution`, `cameraFrameRate`, `sharpnessThreshold`, `recordAudio`, `microphoneProcessing`, `videoQuality`, `demoSpeed`, `uploadSessions`, `wifiOnly`, `keepLocalCopies`, `diagnostics`, `recordRemoteCameras` (T4.2), `livePreviewFromPhones` (T4.3), `remotePictures` (T5.1, "Pictures from phones": `equal` or `tiles`; this device's default is no change), `keepCameraModes` (T5.2, "Keep the camera's modes", on a phone's Camera page too), `motionMeter` (T5.3, "Measure the motion during solves") and `restartOnLatencyDrift` (T5.3, "Restart the recording when its latency drifts"). Settings → Keep the screen on is no setting: `wake.lock` says whether the lock is wanted. | `key`, `value` |
| `wake.lock` | The screen wake lock's status changed. | `status` (`active`, `inactive`, `error`, `unsupported`), `wanted` (the Settings switch) |
| `storage.persistence` | The browser's answer on keeping the data changed (Keep my data, the first session). | `state` (`persistent`, `best-effort`, `unsupported`), `refused` |
| `cube.connected` | A cube said what it is, right after connecting. | `kind` (`gan`, or `fake` for the demo cube), `model`, `hardware`, `firmware`, `gyro`, `productDate`, `mac` (`stored`: Settings' list, typed here before or synced from the account; `driver`: read by Chrome from the advertisement, the flag; `typed`: the connect dialog; `none`: the demo), `ms` (from the click to the connection), `battery` |
| `cube.failed` | Connecting failed. | `reason` (`cancelled`: the picker closed; `no-bluetooth`; `blocked`; `no-mac`: the prompt cancelled; `mac-unreadable`; `no-state`: the cube did not send its state, a wrong address; `disconnected`; `not-gan`; `unreachable`; `other`; `demo`: the demo solves could not be loaded), `mac` (as above), `ms` |
| `cube.disconnected` | A connection ended, whether the app asked for it or not: the facts `CubeService` logs as `cubetrace: the cube disconnected`. | `kind`, `requested`, `reason` (the connection's, or the app's), `idleMs` (since the last turn, or since connecting), `visibilityState`, `hiddenMs` (how long the tab had been hidden; null if visible), `connectedMs`, `battery`, `model`, `moves` (reported by the connection) |
| `cube.reset` | Mark as solved. | `kind` |
| `cube.resync` | The cube reported a state the attempt did not have: adopted. | `state` (the attempt's state before), `after` |
| `cubes.synced` | Settings' cube list merged with the account's (a sign-in, a start signed in). | `count` (the list after the merge), `cloud` (the account's documents read), `unreadable`, `fromServer` (not the cache) |
| `session.started` | A session was created. | `host`, `platform`, `isPhone`, `model`, `hardware` (`simulated` for the demo), `firmware`, `gyro`, `productDate`, `audio`, `inspection15s`, `autoAdvance`, `battery`, `storage` (`opfs` or `memory`) |
| `session.deleted` | A session deleted from the device (Sessions, a session's page). | `current` (the session being recorded), `attempts` (known for the current session) |
| `attempt.done` | An attempt ended (solved or a DNF), once its clips (a remote camera's too, T4.2) and gyro file were saved or known absent (at most 15 s after the end), so that it counts them. | `status`, `timeMs`, `inspectionMs`, `movesQtm`, `tps`, `replayOk`, `scrambleCorrected`, `scrambleExtraMoves`, `phases` (count), `pickup` (present), `clockResidualP95Ms`, `clockSamples`, `clockA` (the fit's slope), `gyroSamples`, `gyroRateHz`, `gyroTruncated`, `resyncs` (count), `clips` (count), `clipsLate` (truncated starts), `clipBytes`, `syncResidualMs` (of its clips), `scrambleMs` (first turn to done), `settledMs` (from the end to this event), `settled` (nothing of it was still to come) |
| `attempt.deleted` | Delete last. | `status`, `timeMs`, `clips` |
| `camera.on` | The camera came on (not a reopening of the same camera: a resolution changed, its controls reset); since T5.5 each of the host's cameras that is turned on says its own. | `label` (the browser's name of the camera), `facing`, `width`, `height`, `fps` (the track's settings), `asked` (the mode asked for), `notes` (fallbacks on the way) |
| `camera.switched` | Another camera took the open one's place. | As `camera.on`, and `from` |
| `camera.off` | Turn off; since T5.5 a camera's own switch off too (Camera settings), each camera its own event. | `label` |
| `recording.started` | The pipeline chose its encoder (its first stats); on a camera device (T4.1) too; since T5.5 one per camera of the host that records, each its own pipeline. | `camera` (the label in the session; the phone's own label on a camera device), `codec`, `audioCodec`, `bitrate`, `quality`, `audio` (asked for: since T5.5 the first of the host's cameras only, the others false), `processing` (`raw`, `voice`; null without a microphone), `applied` (`echoCancellation`, `noiseSuppression`, `autoGainControl`, `voiceIsolation` as the browser applied them; the host only), `width`, `height`, `fps`, `remote` (true on a camera device) |
| `recording.stopped` | The pipeline is to stop. | `camera` (T5.5: the label in the session; null before the camera had one), `why` (`camera-off`, also when one of several cameras is switched off; `no-session`, `storage-full`, `unsupported`; `left` when the Camera page of a camera device closes, T4.1), `dropped` (frames, at the stop), `bufferSeconds`, `encodedFps` |
| `recording.notice` | A notice of the recording (no audio and why, the microphone not raw, the clip worker failed; since T5.3 the solves' motion meter off for the recording, too costly on the device or unable to read its frames: `The motion meter of the solves is off for this recording: it took 3.4 ms a frame (more than 3).`; since T5.5, while several of the host's cameras record, a camera whose frames were encoded at under 80% of its frame rate for 10 s: `laptop-2 records 21 of its 30 frames a second. Two cameras may be more than this laptop encodes: turn one off or lower its resolution.`), once per run. | `message`, `camera` (T5.5: the label in the session) |
| `recording.latency` | The capture latency of a camera drifted from its value at the camera's last sync check (T5.3, issue #67): its running median over the last 10 s sat more than 30 ms from it for 5 s (`drift`), or back within 30 ms for 5 s (`recovered`); a minute apart at most per camera, a change that changed back meanwhile not said. The host, for its own camera (from its pipeline's counters of each second) and for each phone (from the phone's `state` every 2 s). | `camera` (the label in the session), `why` (`drift`, `recovered`), `baselineMs` (the latency at the check, `captureLatencyAtCheckMs`), `p50Ms` (the running median now), `p95Ms` (the running median of the seconds' 95th percentiles; null for a phone, whose reports have none), `deltaMs` (`p50Ms` less the baseline, whole ms); the host's own camera: `basis` (`capture-time`, `timestamp`: how its frames' capture was timed, `docs/DATA-MODEL.md` §7) and where the frames waited in the last second: `waiting` (frames that were already waiting when the worker asked for them, of `fps` read), `queueMax` (the most the encoder held when given one), `pending` (frames the encoder held at the second's end), `encodeP50Ms`, `frameIntervalMs` (the camera's cadence by its timestamps), `restartOn` (the setting); a phone: `peer` (its host label), `remote` (true) |
| `recording.restarted` | The recording of this device's own camera started again between two attempts because its capture latency had drifted through a whole attempt, since before its scramble's first turn (T5.3, "Restart the recording when its latency drifts", on by default), once per drift: the attempt's solve clip saved first; `recording.started` follows for the new run, and a `recording.latency` `recovered` if the restart cured it. | `why` (`latency`), `camera`, `deltaMs`, `baselineMs`, `p50Ms`, `p95Ms` (the drift then) |
| `clip.saved` | A clip was written and added to its attempt's record. | `segment`, `camera`, `bytes`, `frames`, `codec`, `audioCodec`, `audio` (present), `truncatedStart`, `lateMs`, `bufferSeconds`, `syncResidualMs` (the camera's check's lag, as the record has it; null before T5.3, which read the clip before its record filled it in), `audioRebasedMs`, `kept` (for a record still to come); since T5.3 (issue #67, `docs/DATA-MODEL.md` §7): `captureLatencyMs` and `encodeLatencyMs` (the clip's: `p50`, `p95`, and the capture's `basis`; null when none of its frames was timed), `frameIntervalMs` (the clip's cadence: the median of its frame intervals), `motionPeakMs`, `motionSpreadMs` and `motionLagMs` (a solve clip's; null otherwise, without the meter, a check or a clear peak), and `pipeline`: the pipeline's counters over the clip's span (to 2 s past its end): `waitingShare` (the median share of the frames read in a second that were already waiting: near 1 when frames queue before the worker), `queueMax` and `pendingMax` (the encoder's queue at its fullest, the frames it held), `mainDelayMs` (the median time the page's thread took to take the counters: how busy it was), `seconds`; since T6.2, `audioLagMs` and `audioLagZ` (the sound's lag behind the cube by its clicks, and how far it stands out: `docs/DATA-MODEL.md` §7; null as in the record) and `audioLagCostMs` (what finding it took the clip worker; null when it was not looked for), `audioLagTimedOut` (true, in one event of a recording at most: the decoder did not answer in 5 s, and the later clips' lags are not looked for; absent otherwise) and `audioGapMs` (the gaps in the clip's sound over 40 ms, in all; 0 normally; with one, the lag is null) |
| `clip.failed` | A clip could not be saved (`cubetrace: clip failed: …`). | `segment`, `reason`, `camera` (T5.5: the label in the session) |
| `audio.missing` | A clip has no sound although the sound is recorded (the first of the host's cameras: the others record none since T5.5, and say nothing of it). | `segment`, `cause`, `camera` (T5.5) |
| `sync.check` | A sync check ended (`cubetrace: sync check …`). | `outcome` (`ok`, `failed`), `reason` and `message` (failed), `camera` (the label in the session), `offsetMs`, `spreadMs`, `previousOffsetMs`, `matched`, `of` (turns), `kept`, `moves`, `frames`, `durationMs`, `frameIntervalMs`, `wide` (the framing rectangle was the whole frame), `costMs` (per frame), `saved` (into the session); since T5.3, `motionPeakMs` and `motionSpreadMs` (where the check's own motion peaked around its single turns, by the solves' estimator: the anchor of the later clips' `motionLagMs`; null without a clear peak) and `captureLatencyMs` (the camera's capture latency then: the baseline of its drift; null when unknown); for a phone's camera (T4.3, `docs/RTC.md` §10), `remote` (true), `peer` (the phone's host label) and the clock sync that placed its frames on the host clock: `clockConverged`, `clockOffsetMs` (the phone's clock minus the host's), `clockRttMs`, `clockSamples` |
| `upload.state` | An attempt's upload reached a state for the first time in this page load (`pending`, `uploading`, `done`, `failed`; not `waiting` for its clips; the queue's moves back and forth between pending and uploading as it works through the files are not repeated). | `state`, `files`, `bytes`, `sent`, `tries`, `error`, `failedFile` |
| `upload.paused` | What holds the queue changed: paused. | `reason` (`offline`, `wifi`, `quota`), `untilMs` (quota), `left` (attempts) |
| `upload.resumed` | The queue goes on. | – |
| `storage.deleted` | Uploaded clips were deleted from the device by policy. | `files`, `bytes`, `usageBefore`, `usageAfter`, `percent` (after) |
| `clips.viewed` | The clip viewer opened an attempt. | `clips`, `local` (still on the device), `gyro` |
| `files.downloaded` | Files handed to the user. | `what` (`clips`: the viewer's Download; `export`: Sessions → Export or a session's page; `sync-check`: Download check data; `probe`: the probe's report), `files` (count), `names`, `attempts` (an export) |
| `rtc.paired` | A remote camera paired (T4.1, `docs/RTC.md` §8): the hellos exchanged. On the host: the phone; on the phone: the host. | host: `peer` (the phone's host label), `platform`, `peerInstallation` and `peerModel` (T5.6: the first eight characters of the phone's installation id, which tells two phones of one name apart, and its model; null from a phone's build before T5.6), `camera` (its label in the session), `facing`, `deviceLabel`, `version` and `commit` (the phone's build), `ms` (from the offer to the hellos); phone: `host`, `platform`, `session`, `version`, `commit`, `ms` |
| `rtc.connected` | A connection with a remote camera opened: the first one, or one made again after a drop. | As `rtc.paired`'s device facts, and `reconnection` |
| `rtc.disconnected` | A connection with a remote camera ended: the other side left (`left: …`, `host left: …`), the host removed the camera or the session ended (the host), the transport closed or failed (the reason), five minutes without the other side (`gave up: …`). | `reason`, `durationMs` (the connection's), `connectedMs` (host: since the pairing), `peer` / `host`, `camera` |
| `rtc.clock` | The clock sync of a remote camera (the host): at convergence, when convergence is withdrawn, and once a minute of the connection, converged or not (T4.2b: a link that never converges still says how it behaves; before, once a minute while converged only). | `camera`, `peer`, `peerInstallation` (T5.6, as `rtc.paired`'s), `why` (`converged`, `withdrawn`; `minute` while converged, with the record into `session.json`; `syncing` before, the fit not converged), `converged`, the fit's record (`offsetMs`, `rttMs`: the least round trip kept, `driftPpm`, `samples`: the kept ones, `residualP95Ms`), and the window's round trips, kept or not (T4.2b): `windowSamples` (the samples of the last two minutes), `keptShare` (`samples` over `windowSamples`, to 0.01), `rttP50Ms` and `rttP95Ms` (their median and 95th percentile, to 0.1 ms); and the phone's last report (T5.1), so that the minute's events give a phone's health over a session: `report` (null before the phone's first `state`) with `fps` and `sharpness` (to 0.1), `soft` (the sharpness under this host's threshold, Settings → Camera), `recording`, `batteryLevel` (0 to 1, to 0.01) and `batteryCharging` (an event's facts nest one level only, so the battery's two fields stand side by side), `thermal` (`ok`, `throttled`), `batteryCelsius` (N4: the battery's temperature, to 0.1; null from a browser), `pressure` (`nominal`, `fair`, `serious`, `critical`) and `pressureSource` (`thermals`, `cpu`), null where the phone's browser has no Compute Pressure API or the phone runs 0.4.0, `latencyMs` (T5.3: its capture latency, the median of its meter since its report before; null from a build before T5.3), and `ageMs` (how old the report is) |
| `rtc.failed` | A step of the pairing or the connection failed (either side). | `step` (host: `pairing`, `watch`, `connect`, `hello`, `version`; phone: `session`, `check`, `connect`, `hello`, `version`), `reason`, `peer` (host) |
| `remote.cut` | A remote camera's cut (T4.2, `docs/RTC.md` §9). On the host: sent (once per clip, as soon as the camera is connected and its clock sync has an answer, converged or not), answered with the phone's offer (`done`), or not cut (`failed`, a failure); on the phone: not cut (`failed`). | `outcome` (`sent`, `done`, `failed`), `camera` (the label in the session), `peer` (the host: the phone's host label), `segment`, `reason` (sent: `armed` or `ended`; failed: the phone's words), `windowMs` (the host's window), `marginMs` (how far the window is widened on each side), `waitedMs` (from the milestone to the cut sent), `offsetMs`, `rttMs`, `samples` and `converged` (the clock estimate the cut relied on), `delayMs` (done, failed: from the window's end), `files`, `bytes`, `truncatedStart`, `lateMs` (done: what the phone's capture said) |
| `remote.clip` | A remote camera's clip is in its attempt's folder and record (the host). | `camera`, `peer`, `segment`, `bytes` (both files), `mp4Bytes`, `transferMs` (from the phone's offer to the record), `bytesPerSecond`, `resumedBytes` (held from an earlier connection: a transfer resumed), `late` (it was given up before), `kept` (for a record still to come), `converged` (the clock estimate its times were converted with), `offsetMs` (`t0RemoteMs` minus `t0HostMs`), `syncResidualMs` (T4.3: the lag the clip took, the phone camera's sync check in the session; null before one), `truncatedStart`; since T5.3, as `clip.saved` has them: `captureLatencyMs` and `encodeLatencyMs` (as the phone's capture measured them; null from a phone's build before T5.3), `frameIntervalMs`, `motionPeakMs`, `motionSpreadMs`, `motionLagMs` (a solve clip's, from the motion the phone sent with it) |
| `remote.clip.late` | A remote clip given up came after all: attached to its attempt, noted, and uploaded as an addition (the host). | `camera`, `peer`, `segment`, `afterEndMs` (from the attempt's end), `afterMissedMs` (from when it was given up) |
| `remote.clip.missing` | A remote clip expected is given up (a failure): its attempt goes to the upload queue without it, and the session's notes name the camera (the host). | `camera`, `peer`, `segment`, `reason` (`wait`: none within 120 s of the attempt's end; `cut-failed`: the phone could not cut it; `left`: the phone left or was let go; `refused`: its frames file could not be read), `message`, `afterEndMs` |
| `preview.started` | A phone began to send its live preview (T4.3, `docs/RTC.md` §10): the host asked for it ("Live preview from phones"), over each connection, and again after a stop. The phone. | `width`, `height` (the camera's track), `scale`, `maxKbps`, `maxFps` (the caps), and the recording over the span since the last start or stop, without the preview: `spanSeconds`, `recordingSeconds` (the seconds the capture reported), `recordingFps` (their mean, measured), `recordingFpsMin` (the least), `recordingEncodedFps`, `recordingDropped` (frames dropped meanwhile; null when the pipeline started again) |
| `preview.stopped` | The phone stopped sending it: the host's switch off, its camera off or changing, the connection's end. | `why` (`off`, `camera`, `connection`), `seconds` (sent), the preview's encoder over them: `frames`, `fps`, `kbps`, `encodeMsPerFrame`, `encoder` (its implementation: `libvpx`, a hardware encoder's name), `sentWidth`, `sentHeight`, `qualityLimitation` (`none`, `cpu`, `bandwidth`, `other`), `cpuLimitedShare` (of the time sent); and the recording over the same span, with the preview, as `preview.started` says it |
| `remote.controls` | A change of a phone's camera controls from the host's panel of them (T5.2, `docs/RTC.md` §11: `set-controls`) got its outcome: the phone's `controls` (`ok`), its `controls-failed` (`failed`: the camera refused a value, or is not on), or none within 3 s (10 for `mode`) or before the connection ended (`no-answer`). The host. | `camera` (the phone's label in the session), `peer` (its host label), `peerInstallation` (T5.6, as `rtc.paired`'s), `set` (the controls set, as one text: `focusMode, focusDistance`; `reset` for Reset to auto; `mode` for the capture mode, N4), `outcome`, `message` (the phone's words, or why none came; null when `ok`), `ms` (from the change sent to its answer) |
| `controls.drift` | The watchdog of the open camera's modes (T5.2, `docs/RTC.md` §11) saw a control the camera changed by itself, for two readings in a row (2 s apart), and did what "Keep the camera's modes" asks: set it back, gave it up after three re-applications within a minute, or left it (the setting off); once per drift, outcome and baseline. Since T5.2a a control is held to the camera's own reading of it once the app applied its group (a manual exposure the Moto g60 calls `none`, a focus distance it reads as its reciprocal, are no drift), and a mode drifts only when it changes in kind (automatic or not). The device whose camera it is: a phone (its own camera device's), or the host for its own camera. | `camera` (the camera's own label: `phone-rear`, `laptop`), `role` (`camera-device`, `host`), `deviceLabel` (the browser's name of the camera), `drift` (each control with what it was held to and what the camera says: `{focusMode: 'continuous → manual'}`; an event's facts nest one level only), `controls` (their names, as one text), `reapplied`, `gaveUp`, `keep` (the setting, as it was), `baseline` (T5.2a: how what it was held to was taken, `reading`, the camera's reading after the app applied the group, or `applied`, the mode the group opened in, nothing applied to it since; absent before T5.2a) |
| `error.app` | What the app says in the console as `cubetrace: …` (a record that could not be saved, the index refusing a write, a cube's write refused, the camera refused, the recording stopped, the uploads not starting, a gyro file not written, the account's record not saved, the cube's state not reset, the clip viewer's choices not read or saved). | `where` (`store`, `index`, `cubes`, `camera`, `recording`, `uploads`, `gyro`, `account`, `cube`, `viewer`), `message`, `label` (the camera) |

## The native app's evidence

The native camera app (`android/`, N2a) keeps the same log in the same place, so that a round of it is
read without a cable: the events here, and each recording's small files in the bucket. Its builder is
`core/CloudEvent.kt`, which holds the bounds and scrubs the texts as `cloudEvent` does, and its writer
`Diagnostics.kt`, which writes as the web app's does: a batch 5 s after its first event, at 20, and at once
while the app is in the background; the last 500 in memory while signed out; Firestore's own cache while
offline. A device writes at most 5,000 a local day and then only the `error.*` kinds: a day of eight hours of
recording is under 600. Its `device` says `Android` and `installed`, as Chrome's installed app does on the
same phone, under an installation of its own.

| Kind | When | `data` |
|---|---|---|
| `app.start` | The process started. | `previousVersion`, `previousCommit`, `updated`, `firstStart` (as the web app's), `sdk` (Android's API level: what tells the native app from Chrome's), `modes` (what the camera lists, sizes with their ranges of frame rates, as one text), `realtimeTimestamps` (the sensor's times are on the phone's clock) |
| `account.signin` | A sign-in ended, or the account was there at the start. | `outcome` (`ok`, `resumed`, `failed`), `code` (failed: Credential Manager's type or Firebase's code; a sheet closed by the person is `failed` too, with no `error.app`) |
| `account.signout` | Sign out, written before the account goes. | – |
| `camera.on` | The camera streams. | `mode` (`1080p120`), `width`, `height`, `fps`, `encoder` (as the log has it), `batch` (the frames of a high-speed burst; 1 in a normal session) |
| `camera.off` | It closed after having streamed. | `why` (`background`; `mode`, `encoder`: opened again with another; `error`; `system`: closed without the app's asking) |
| `recording.started` | Record. | `camera` (`phone-rear`), `segment` (`soak`; `rig` as a camera of the rig, N2b, begun and ended by the pairing), `codec` (`HEVC`, `H.264`), `bitrate`, `width`, `height`, `fps`, `folder` |
| `recording.minute` | Each minute of a recording, and at its end the minute it ended in, from the CSV's rows of those seconds. | `minute` (from 1), `seconds` (60, fewer in the last), `fps` (the sensor's, the mean), `dropped`, `droppedShare`, `queueMax`, `latencyP50Ms` and `latencyP95Ms` (from the sensor's timestamp to the encoder's output: the medians of the seconds' medians and 95th percentiles), `thermal` (the worst status, by name), `batteryPercent` (at its end), `batteryCelsius` (the highest), `light` (`ok`, or `short`: the exposure at its limit with a high ISO for most of it), `exposureMs`, `iso`, `focusDioptres`, `readBackMs` (medians), `segments` (files closed so far), `lock` (as `recording.lock`'s `stage`, or a step on the way to one) |
| `recording.stopped` | Its files are closed. | `why` (`person`, `background`, `error`; `rig`: the pairing ended; `mode`: the capture mode changed while paired, N4, and another recording follows), `seconds`, `frames`, `dropped`, `verdict` (the worst of the checks: `PASS`, `CHECK`, `FAIL`), `checks` (each check of the report with its verdict, as one text; a recording under 30 minutes is a `CHECK` for its duration), `files` and `bytes` (of its folder, the videos too), `folder` |
| `recording.lock` | Lock found how far the camera obeys, or Unlock; recording or not. | `stage` (`manual`, `held`, `not-held`, `unlocked`) |
| `diagnostics.sent` | A folder's small files are all in the bucket. | `folder`, `files`, `bytes`, `ms`, `tries` (of this sending: one held by a recording or by the network goes on as another) |
| `diagnostics.failed` | A folder was given up until the next occasion, after three tries in a row in vain, or at once at a refusal of the function (the quota). One refusal is for good: at `invalid-argument`, a request the function cannot take, the folder is dropped and never tried again (its files stay on the phone). A failure in the report. | `folder`, `reason`, `files` (still to send), `tries` |
| `error.app` | What the app's log has as an error. | `where` (`camera`, `encoder`, `recorder`, `rig`, `signin`, `diagnostics`), `message` |
| `rtc.paired`, `rtc.connected`, `rtc.disconnected`, `rtc.failed` | As the web companion's on a phone (the table above), since N2b. | The phone's facts of that table; `rtc.failed`'s `step` is `session`, `check`, `connect`, `hello` or `version` |
| `remote.cut` | A cut the host asked for that could not be made, since N2b. | As the phone's in the table above: `outcome` (`failed`), `camera`, `segment`, `reason`, `delayMs` |
| `preview.started`, `preview.stopped` | The host began or ceased to have the phone's picture, since N2b: thumbnails, not the web companion's video, so with facts of their own. | Both `kind` (`thumbnail`); started: `width`, `height`, `everyMs`; stopped: `why` (`off`, `connection`), `seconds`, `frames`, `bytes`, `costMs` and `costP95Ms` (each reading on the preview's thread), `sentWidth`, `sentHeight` |

**The files.** When a recording ends, the phone sends its report and log, its CSV, its frames files and the
app's own log so far (a recording of the rig has no video and no frames files here: its clips are the host's) to `users/<uid>/diagnostics/<installation>/<folder>/`, `<folder>` being the events'
`folder`; a log sent with "Send diagnostics" is under `app-<start>`. The videos are never there. A
recording whose process died before it was finished has no `recording.stopped`: the next start sends what files it
has with the log of the start that recorded it, and only a `diagnostics.sent` with its `folder`, after that start's
`app.start`, says so. The
coordinator, with the credentials of the round report, lists them and copies a folder:

```
gcloud storage ls -r gs://cubetrace-data/users/<uid>/diagnostics/
gcloud storage cp -r gs://cubetrace-data/users/<uid>/diagnostics/<installation>/<folder> .
```

The round report has the phone as a device of its own, with its kinds counted and, under them, its last five
recordings with their verdicts and whether their files came. Its events tick no item of the checklists below,
which are the web app's: its start would pass for Chrome's app installed, and a soak for a camera of the rig.

## The checklists, read from the events

The items of `docs/MANUAL-TESTS.md` (rounds 1 to 3, the items after T3.7, T4.1, T4.2 and T4.3, the desk rig's after T4, the items after T5.1, T5.2, T5.2a, T5.3, T5.5 and T5.6, and the whole rig's after T5), each with the kinds
whose presence, with their facts, is its evidence, and what still needs the owner's eyes. The round
report evaluates the same table (`functions/scripts/report.mts`, `CHECKLIST`; the test holds the
two to each other): ✅ the evidence is there, with the facts beside it; ⬜ it is not; ❗ the events
show a failure (an `error.*`, a `clip.failed`, an `upload.state` failed, a `sync.check` failed, a
`cube.failed` other than the user's, a `remote.cut` failed, a `remote.clip.missing`). An item whose evidence is `–` has no event that could show it:
the owner does it with the round, as before. The owner does nothing else for the rounds: solving,
with the camera on and signed in, on both devices, is the round.

#### Round 1 (v0.1.0) — T1.5 — cube connection

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 1.5.1 | GAN 12 ui on a laptop with the flag on: no address asked, connected within 5 s | `cube.connected` | – |
| 1.5.2 | Flag off: the address typed connects; a wrong one fails within 5 s; remembered, the next connection does not ask; Cancel says no address was given | `cube.connected`, `cube.failed` | that the failure names the address typed, and the dialog with the flag folded under it |
| 1.5.3 | Chrome's picker closed without choosing: "No cube was chosen…", no dialog | `cube.failed` | the Details dialog with the hint, Connect cube and Demo cube |
| 1.5.4 | The same on the ThinkPhone | `cube.connected` | – |
| 1.5.5 | The same with the GAN 356 i3 | `cube.connected` | – |
| 1.5.6 | Scramble the cube, then connect: the state shown is the cube's | – | the net right after connecting |
| 1.5.7 | Faces turned slowly and fast: every move in order, cube time increasing, packets flagged | `attempt.done` | the move log itself (Gap, Host, ■) |
| 1.5.8 | Walk away 30 s, turn: the connection is still alive | `cube.disconnected`, `cube.connected` | – |
| 1.5.9 | Cube turned off and on: Reconnect connects it again | `cube.disconnected`, `cube.connected` | – |
| 1.5.10 | Disconnect from the app, then connect again without reloading | `cube.disconnected`, `cube.connected`, `app.start` | – |
| 1.5.11 | Mark as solved (T1.14): the net solved at once, the attempt begun again, nothing added, no stray moves after | `cube.reset`, `attempt.done` | whether the net matched the cube after the reconnection, and the two moves after the reset |
| 1.5.12 | Idle disconnection (T1.14): set to 1, the cube disconnects after a minute without a turn; Reconnect takes one click | `settings.changed`, `cube.disconnected`, `cube.connected` | – |
| 1.5.13 | Disconnect diagnostics (T1.14): 10 minutes in another tab or app, idle at 0: whether the cube stays connected, and the facts of the disconnection | `cube.disconnected` | – |

#### Round 1 (v0.1.0) — T1.6 — timer

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 1.6.1 | Connected while scrambled: "Solve the cube first"; solved: attempt 1 begins, the picture matches | – | the status line and the scramble picture |
| 1.6.2 | Ten attempts in a row: armed when the cube matches, started on the first turn, stopped on solved, the next scramble at once | `attempt.done` | the time against a stopwatch (0.2 s) |
| 1.6.3 | A mis-scramble: the undo list, then the attempt arms and its row says Corrected | `attempt.done` | the undo list greying out |
| 1.6.4 | Scramble colours (T1.13) keep up with fast turning | – | the boxes on the scramble text |
| 1.6.5 | CFOP breakdown looks right for a solve narrated: eight phases in order | `attempt.done` | the phases against the solve narrated |
| 1.6.6 | Esc during a solve: DNF; Delete right after: the row goes; N before the first turn: a new scramble | `attempt.done`, `attempt.deleted` | N before the first turn (nothing is recorded, so nothing is shown) |
| 1.6.7 | 15-second inspection: the countdown once armed, started again from the pickup on the 12 ui | `settings.changed`, `attempt.done` | whether putting the cube down after the scramble already counts as the pickup |
| 1.6.8 | "Next scramble right after a solve" off: the time stays, Next begins the next attempt | `settings.changed`, `attempt.done` | – |
| 1.6.9 | Cube turned off mid-solve: the time stops; back on and reconnected, the same attempt ends | `cube.disconnected`, `cube.connected`, `attempt.done` | – |
| 1.6.10 | Reload mid-session, close and reopen: the solve list is back and the next attempt has the next number | `app.start`, `attempt.done`, `session.started` | – |
| 1.6.11 | Sessions page: the session listed; Export downloads the JSON; Delete asks first, then removes it | `page.viewed`, `files.downloaded`, `session.deleted` | that the export validates against the schemas (the coordinator, with ajv) |
| 1.6.12 | "Screen on" while a cube is connected during a session; "Screen may sleep" after it disconnects | `wake.lock`, `cube.disconnected` | – |

#### Round 1 (v0.1.0) — T1.7 — PWA on the phone

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 1.7.1 | Installed on the ThinkPhone: opened from the home screen, standalone | `app.start` | the icon and the name on the home screen |
| 1.7.2 | Rotate the phone: the app follows, nothing scrolls sideways | – | the layout in landscape |
| 1.7.3 | Keep the screen on: "Screen on", kept past the timeout and across apps; off: "Screen may sleep" | `wake.lock` | the screen staying on past the timeout |
| 1.7.4 | Keep my data in the installed app: Persistent | `app.start`, `storage.persistence` | – |
| 1.7.5 | The footer shows the build; after a deploy the new commit appears from the second launch | `app.start` | – |
| 1.7.6 | Airplane mode, opened from the home screen: it opens from the cache | `app.start` | – |
| 1.7.7 | Laptop: installed as a window; no banner about missing APIs | `app.start` | the banner |
| 1.7.8 | Firefox or Safari: the banner names the missing APIs; the pages render | – | the banner (those browsers record nothing) |

#### Round 2 (v0.2.0) — T2.1 — camera panel

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 2.1.1 | MacBook, FaceTime camera: 1920×1080 at 30 fps, no manual controls | `camera.on`, `recording.started` | the preview (not mirrored) and the controls line |
| 2.1.2 | ThinkPhone: Front and Rear cameras, the front mirrored; upright frames at about 30 fps | `camera.on`, `camera.switched` | the mirroring and the measured size |
| 2.1.3 | ThinkPhone: Exposure, Focus, White balance, Zoom; Torch on the rear camera | – | the controls |
| 2.1.4 | Manual exposure on the phone: time and ISO, kept across off, on and reload; Reset to auto | – | the picture and the controls |
| 2.1.5 | Focus on the front camera: Manual, then Auto again (reopened if needed) | – | the preview blinking |
| 2.1.6 | "Exactly 60 fps" on each camera and resolution: 60 fps measured, or the notice and 30 | `settings.changed`, `camera.on`, `camera.switched`, `recording.started` | the measured frame rate and the notice |
| 2.1.7 | Sharpness meter: the numbers with the cube sharp, covered, moving, and the threshold between them | `settings.changed` | the numbers (the meter is not in the events) |
| 2.1.8 | Framing rectangle: dragged, kept per camera across reloads and orientations | `sync.check` | the rectangle itself |
| 2.1.9 | Camera on across reloads: on, it opens again by itself; off, it stays off | `app.start`, `camera.on` | the camera light on the other pages |
| 2.1.10 | Permission denied: the panel says so and how to allow it (the system setting on a Mac) | `error.app` | the words |
| 2.1.11 | Another app holding the camera: "in use by another app" | `error.app` | – |

#### Round 2 (v0.2.0) — T2.3 — clips

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 2.3.1 | Capture lab: a 3 s clip plays with its sound; its codecs written down | `page.viewed` | the lab (its clips are not events) |
| 2.3.2 | Capture lab: a 30 s cut, its time and size; no frame dropped | `page.viewed` | the lab |

#### Round 2 (v0.2.0) — T2.4 — recording

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 2.4.1 | Camera on, cube connected: recording, with H.264 and AAC; without Record audio, "no audio" | `recording.started`, `settings.changed` | – |
| 2.4.2 | Three solves: each row gets "2 clips" about a second after; about 20 MB per attempt | `attempt.done`, `clip.saved` | – |
| 2.4.3 | The badge opens the viewer: the clips play with sound, the moves follow, a click seeks | `clips.viewed` | the highlighted move against the picture |
| 2.4.4 | The scramble clip begins 2–3 s before the first turn, the solve clip 3–4 s; both end 1 s after | `clip.saved` | the first move's time in the viewer's list |
| 2.4.5 | Download in the viewer gives five files, six with gyro.json; the MP4s play | `files.downloaded` | the MP4s in the system player |
| 2.4.6 | A DNF during a solve: both clips; a DNF right after the scramble: the scramble clip only | `attempt.done` | – |
| 2.4.7 | Mark as solved mid-solve: no row, no clip left; the restarted attempt gets its own | `cube.reset`, `attempt.done` | the attempt's folder |
| 2.4.8 | Sessions page: the storage meter and "N clips, … MB" per session; the export is one JSON file | `page.viewed`, `files.downloaded` | the meter |
| 2.4.9 | Twenty minutes of solves with the camera on, the phone on its stand: warmth, slowdowns, frames dropped, storage used | `recording.started`, `recording.stopped`, `attempt.done` | how warm the phone got |
| 2.4.10 | A clip at the edge: camera off right after a solve still saves the clip; a scramble within 2 s of Turn on gets a late clip | `clip.saved`, `camera.off` | – |

#### Round 2 (v0.2.0) — T2.9 — a long scramble, a reconnection, the sound

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 2.9.1 | A scramble with a 3-minute pause: both clips, the scramble clip about 61 s, not late | `attempt.done`, `clip.saved` | – |
| 2.9.2 | A solve after a reconnection: the clock fit from the moves after it (a 0.99–1.01, residual tens of ms) | `cube.disconnected`, `cube.connected`, `attempt.done` | – |
| 2.9.3 | The sound: the audio codec in the Codecs line; a clip plays with sound, or the notes say why not | `recording.started`, `audio.missing`, `clip.saved` | the sound itself |

#### Round 2 (v0.2.0) — T2.7 — layout

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 2.7.1 | MacBook: scramble, time and preview in view together, the line under the preview | – | the layout |
| 2.7.2 | ThinkPhone in portrait with the scramble over the picture off: all in view, nothing sideways | `settings.changed` | the layout |
| 2.7.3 | The preview stays in view through an attempt; the front camera mirrored | – | the layout |
| 2.7.4 | The sharpness number stays the same during a solve | – | the meter |
| 2.7.5 | Fifteen solves or more: the last 12 listed, See all opens the session page with the same ao12 | `attempt.done`, `page.viewed` | the ao12 on both pages |
| 2.7.6 | The session's page: its facts, a clip badge that opens the viewer and downloads the files, Export, Delete | `page.viewed`, `clips.viewed`, `files.downloaded`, `session.deleted` | – |
| 2.7.7 | Camera settings: closed until the camera is on, then open; kept as left across reloads | – | the disclosure |

#### Round 2 (v0.2.0) — T2.13 — the scramble over the picture (phone)

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 2.13.1 | The picture at the top with the scramble over it; readable while solving; the setting off and on | `settings.changed`, `attempt.done` | the strip, the hands and the moves on it |

#### Round 2 (v0.2.0) — T2.5 — sync check

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 2.5.1 | The framing hint (T2.8): with the whole frame as the rectangle, the check asks for one first | `sync.check` | the hint and its buttons |
| 2.5.2 | A check: "Hold still", the countdown, "Turn n of 10", then "Camera lags the cube by X ms (±Y)"; the attempt back on its scramble | `sync.check` | the panel through the check |
| 2.5.3 | The offset is stable: two checks of one camera within 25 ms, both spreads under 83 ms | `sync.check` | – |
| 2.5.4 | A failure says why (did not move, no motion, fewer than 4 matches), with Retry and the check data | `sync.check`, `files.downloaded` | – |
| 2.5.5 | Not offered once a scramble has begun, nor during a solve, nor without a cube | – | the line under the picture |
| 2.5.6 | Three solves after a check: clock.cameras in the export, the later clips with syncResidualMs | `sync.check`, `clip.saved` | the export (the coordinator) |
| 2.5.7 | Capture lab: the motion bars, the pixel format, the lag and the cost per frame | `page.viewed` | the lab |
| 2.5.8 | The "Camera lag" table of docs/DEVICES.md | `sync.check` | the coordinator writes it from the checks above |

#### Round 2 (v0.2.0) — T2.10 — video quality

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 2.10.1 | Standard quality: 4 Mbps, a 20 s solve clip about 10 MB, about 20 MB per attempt | `recording.started`, `clip.saved` | – |

#### Round 2 (v0.2.0) — T2.12 — the microphone

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 2.12.1 | A clip's sound has the cube's clicks; the panel says mic raw, no notice that the browser kept processing on | `recording.started`, `recording.notice`, `clip.saved` | the clicks in the sound |

#### Round 2 (v0.2.0) — T2.14 — two cameras in one session

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 2.14.1 | FaceTime then the Logitech then FaceTime again: laptop and laptop-2, a check each, the clips named after them | `camera.switched`, `sync.check`, `clip.saved` | the export (the coordinator) |

#### Round 3 (v0.3.0) — T3.0 — account

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 3.0.1 | Signed out: Sign in in the header; no request to Firebase over a reload and a demo solve | – | DevTools → Network (events signed out are written later, and say nothing of requests) |
| 3.0.2 | Sign in opens Google's window; the header shows the account; users/{uid} has the laptop's label | `account.signin` | users/{uid} in the Firebase console (the coordinator) |
| 3.0.3 | Reload: still signed in; Sign out, then Google's window closed without choosing: the cancellation said | `account.signin`, `account.signout` | – |
| 3.0.4 | The ThinkPhone, the installed app: Sign in with Google comes back signed in (T3.6) | `account.signin` | – |
| 3.0.5 | Signed in, airplane mode, the installed app opens signed in, the timer works and a solve is saved | `app.start`, `account.signin`, `attempt.done` | – |
| 3.0.6 | Sign out: Sign in again; a reload stays signed out, no Firebase request | `account.signout`, `app.start` | the Network panel |

#### Round 3 (v0.3.0) — T3.1 — the session index

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 3.1.1 | Signed in, a solve on the real cube: sessions/{id} and its attempt in the console, with device, video and upload | `attempt.done`, `error.app` | the documents in the Firebase console (the coordinator, or the QA view) |
| 3.1.2 | On the ThinkPhone, the MacBook's session as "cloud" (read-only), the phone's own as "both", the device filter | `page.viewed` | the badges and the filter |
| 3.1.3 | A solve on the phone, then the MacBook's Sessions page reloaded: the phone's session as "cloud" | `attempt.done`, `page.viewed` | the badge |
| 3.1.4 | Sessions recorded signed out: once signed in, the catch-up writes them ("both") | `account.signout`, `attempt.done`, `account.signin` | the document appearing in the console |
| 3.1.5 | Airplane mode on the phone, a solve: a dashed badge, a write waiting; back online, the document reaches the console | `network.changed`, `app.start`, `attempt.done` | the dashed badge |
| 3.1.6 | The QA view on each device: today's attempts per device, and this device's last sync | `page.viewed` | the numbers |
| 3.1.7 | Signed out on a device: the Sessions page without badges, filter or QA link | – | the page (the events say nothing of the account) |

#### Round 3 (v0.3.0) — T3.3 — uploads

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 3.3.1 | The MacBook: Upload sessions and Keep local copies on, no Wi-Fi only | `settings.changed` | Settings → Uploads |
| 3.3.2 | A solve with the camera on: ↑ 1 then nothing, "Up to date", the files in the bucket, upload.state done | `attempt.done`, `upload.state` | the bucket (the coordinator, with gcloud or rclone) |
| 3.3.3 | The QA view: today's row counts the attempt, its bytes uploaded, Pending 0 B | `page.viewed` | the numbers |
| 3.3.4 | Twenty solves in a row: the attempts upload as they come; session.json again two minutes after the last | `attempt.done`, `upload.state` | the functions' log for session.json (the coordinator) |
| 3.3.5 | Wi-Fi off during an upload: "Offline", then on by itself; a reload resumes without a second signature | `upload.paused`, `upload.resumed`, `app.start` | the functions' log (the coordinator) |
| 3.3.6 | Keep local copies off: the uploaded clips leave the device, "in the cloud", storage down | `settings.changed`, `storage.deleted` | the badges and the viewer |
| 3.3.7 | ThinkPhone, Wi-Fi only on, on mobile data: "Waiting for Wi-Fi"; Wi-Fi on: uploaded, the clips in the cloud | `upload.paused`, `upload.resumed`, `storage.deleted` | – |
| 3.3.8 | Wi-Fi only off on the phone, on mobile data: it uploads | `settings.changed`, `upload.state` | navigator.connection, if it waited anyway |
| 3.3.9 | A demo session signed in: nothing in the panel, nothing in the bucket | `session.started`, `upload.state` | – |
| 3.3.10 | Upload sessions off: a new solve stays on the device; on again, it goes; sign out mid-upload, sign in, it resumes | `settings.changed`, `upload.state`, `account.signout`, `account.signin` | – |
| 3.3.11 | Storage past 70% on the phone: the oldest uploaded clips deleted until under 60% | `storage.deleted` | – |

#### Round 3 (v0.3.0) — T3.4 — the cubes' MAC addresses, synced

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 3.4.1 | The ThinkPhone before signing in: the cube typed in round 1 still listed | – | Settings → Cube MAC addresses |
| 3.4.2 | Sign in on the ThinkPhone: "Synced with your account", the document in the console | `cubes.synced` | the document (the coordinator) |
| 3.4.3 | The MacBook, reloaded: the phone's cube listed; with the flag off it connects without asking | `cubes.synced`, `cube.connected` | – |
| 3.4.4 | Edit and Remove on the MacBook follow in the console; the ThinkPhone, reloaded, follows; typed again, it comes back | `cubes.synced` | the console and the lists |
| 3.4.5 | Airplane mode on the ThinkPhone, Remove: "1 change waits to be sent"; online, it goes | – | Settings (the merges carry no deletions) |
| 3.4.6 | Sign out on the MacBook: the list stays; a cube added signed out reaches the console at the next sign-in | `account.signout`, `cubes.synced` | the console |
| 3.4.7 | No MAC address in an export, nor in the uploaded attempt.json and session.json | – | the files (the coordinator searches them); the events themselves carry none by construction |

#### After T3.7 — the cube's whole record

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 3.7.1 | One attempt with the camera on: gyro.json beside the record, six files downloaded, the build and the moves' counters in attempt.json, the QA view's Gyro column | `attempt.done`, `files.downloaded`, `upload.state` | attempt.json's fields and the session's battery in the console (the coordinator) |

#### After T4.1 — T4.1 — remote cameras

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 4.1.1 | The pairing: the QR scanned on the ThinkPhone, "Connected" within a few seconds, the MacBook lists the phone with a picture every 2 s and its report | `rtc.paired`, `rtc.connected` | the picture and the report line; the time from the scan to "Connected" |
| 4.1.2 | The clock sync: synced within about 25 s, the round trip and the offset on both devices, synced over five minutes | `rtc.clock` | the phone's Clock line against the MacBook's |
| 4.1.3 | The code typed: Remove, Add camera again, the code typed on the phone: connected again, the same label | `rtc.disconnected`, `rtc.paired`, `rtc.connected` | the code typed in lower case with spaces |
| 4.1.4 | Walk away and back: reconnecting on both within half a minute, connected again within a minute without a new code | `rtc.disconnected`, `rtc.connected` | how long each took |
| 4.1.5 | Lock and unlock the phone: 20 s survived; 6 minutes let go after 5 and paired again with a new code; the screen on while connected | `rtc.disconnected`, `rtc.paired`, `wake.lock` | what Android did to the page in the background |
| 4.1.6 | Leave: the list empty at once, the entry kept, `session.json` with `remote` and the clock fit | `rtc.disconnected` | the session's page and the export (the coordinator) |
| 4.1.7 | A second phone listed as `phone-rear-2`; a phone with a used code refused | `rtc.paired`, `rtc.failed` | – |
| 4.1.8 | A demo session pairs, and is listed as "both" | `rtc.paired`, `session.started` | the Sessions page |

#### After T4.2 — T4.2 — remote clips

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 4.2.1 | Three solves with the phone paired: each attempt gets the phone's two clips within seconds of its end, its window widened by the margin, the clock sync converged or not | `remote.cut`, `remote.clip` | the phone's Clips line, back to none after each attempt |
| 4.2.2 | The attempt's folder has four clips, the laptop's and the phone's, attempt.json names them by label; the clip viewer switches between the cameras | `attempt.done`, `clips.viewed` | the viewer's buttons and pictures; attempt.json (the coordinator) |
| 4.2.3 | The bucket: the attempt's folder lists nine files, the phone's clips beside the laptop's | `upload.state` | the bucket's listing (the coordinator) |
| 4.2.4 | Walk away right after a solve, the phone's clip on its way: back in reach, the clip comes, its transfer resumed where it stopped | `remote.clip`, `rtc.connected` | the phone's Clips line while away |
| 4.2.5 | The phone's Wi-Fi off once its clip is cut, for three minutes: two minutes after the end the attempt is uploaded without it and the notes name the camera; Wi-Fi on, the clip comes late and is uploaded as an addition | `remote.clip.missing`, `remote.clip.late`, `upload.state` | the session's notes; the bucket's listing after the addition (the coordinator) |
| 4.2.6 | "Record remote cameras" off: the phone stays connected and records nothing for the session; on again, the next attempt has its clips | `settings.changed`, `remote.cut` | the phone's Clips line |

#### After T4.3 — T4.3 — remote sync check and live preview

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 4.3.1 | A sync check on the paired phone: its rectangle drawn around the cube on the phone, Sync check on its line under the MacBook's preview, five flicks: the phone's lag and its spread | `sync.check` | the panel naming the phone; the lag beside the MacBook's own camera's |
| 4.3.2 | The phone's later clips take its lag: the solves after the check have the phone's clips with its lag as their `syncResidualMs`, the moves in step with its picture in the clip viewer | `remote.clip` | the moves against the phone's picture in the clip viewer |
| 4.3.3 | The live preview: the phone's picture in a tile over the MacBook's preview within seconds of the pairing, moving with the phone's camera; a tap swaps it with the main picture, and back | `preview.started` | the tile's picture moving, its framing rectangle, the swap at a tap |
| 4.3.4 | "Live preview from phones" off and on in turns, a few minutes each, while the phone records: the recording's frame rate with and without the preview, and the encoder's time per frame | `settings.changed`, `preview.stopped`, `preview.started` | the phone's temperature, and the Camera page's frame rate |
| 4.3.5 | Twenty minutes of solves on the rig, the phone paired and its preview on: the clock sync stays converged for 20 minutes (issue #61), every attempt has the phone's clips | `rtc.clock`, `remote.clip` | the phone's temperature after 20 minutes (by hand), and the rig |

#### After T4 — T4.4 — the desk rig

The whole rig once (`docs/MANUAL-TESTS.md`, "After T4"), in the order the owner goes through it; the
second phone's item only if one is at hand.

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 4.4.1 | The rig paired: the ThinkPhone on its stand at another angle than the MacBook's camera, the lamp on, the framing rectangles around the cube; Add camera, the QR scanned, "Connected", synced within seconds, the phone's tile over the MacBook's preview | `rtc.paired`, `rtc.clock`, `preview.started` | the angle, the light and both framings; the time from the scan to "Connected" |
| 4.4.2 | The sync checks: the MacBook's own, due by itself before the first scramble, and the phone's, from its line under the preview with its rectangle drawn on the phone: both pass (spreads under 83 ms) in the session | `sync.check` | the two lags side by side, and the phone's clock line during its check |
| 4.4.3 | Three solves on the rig: each attempt has four clips within seconds of its end, the phone's Clips line back each time, the phone's clips taking its lag; each attempt uploaded with every file (ten with gyro.json) | `attempt.done`, `remote.clip`, `upload.state` | the phone's Clips line after each solve |
| 4.4.4 | The clip viewer of one of them: four buttons naming the cameras, the phone's solve playing with its moves and the 3D cube in step with its picture; Download gives the four clips with their frame times, gyro.json and attempt.json | `clips.viewed`, `files.downloaded` | the moves and the 3D cube against the phone's picture: early or late, by how much |
| 4.4.5 | "Live preview from phones" off for a minute: the tile shows the phone's picture every 2 s; on again: live again within seconds | `settings.changed`, `preview.stopped`, `preview.started` | the tile, live and every 2 s |
| 4.4.6 | Twenty minutes of solves on the rig, the preview on: the clock sync converged throughout (issue #61), every attempt in that time with the phone's clips | `rtc.clock`, `attempt.done` | the phone's temperature and battery after 20 minutes (by hand), and whether its Camera page said it may be hot |
| 4.4.7 | Walk out of the Wi-Fi's reach with the phone right after a solve, for a minute, and back: both connect again without a new code, and the clip on its way comes, resumed where it stopped | `rtc.disconnected`, `rtc.connected`, `remote.clip` | how long each device took to say connected again |
| 4.4.8 | The phone's Wi-Fi off for three minutes right after a solve: two minutes after the end the attempt is uploaded without the phone's clip, the notes naming the camera; Wi-Fi on: the phone back, its clip late and uploaded as an addition | `remote.clip.missing`, `rtc.connected`, `remote.clip.late` | the session's notes; the bucket's listing after the addition (the coordinator) |
| 4.4.9 | New session right after a solve: the MacBook lists the phone as "waiting for the phone's last clips" for a few seconds, the last attempt gets them, then the phone is let go ("the session ended"); Add camera again pairs it to the new session | `session.started`, `remote.clip`, `rtc.disconnected`, `rtc.paired` | the waiting line on the MacBook, and the phone's words |
| 4.4.10 | The second phone, if at hand (a name of its own in Settings → This device): paired while the first is connected, listed as phone-rear-2 with a tile and a sync check of its own; each attempt with six clips, uploaded with every file (fourteen with gyro.json) | `rtc.paired`, `attempt.done`, `upload.state` | the two tiles over the preview, and the second phone's check |

#### After T5.1 — T5.1 — the phone's picture and its status line

The phone's health on the host's line comes from its `state` messages, and the host's `rtc.clock` of
each minute carries the last of them (`report`): the facts beside each item are the phones' minute
records, by the phone's name.

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 5.1.1 | The phone's picture as large as the MacBook's, with the ThinkPhone, then with the Moto g60: side by side in the wide window, one under the other once it is narrowed, the phone's status line under its picture | `rtc.clock` | the two pictures' sizes, side by side and narrowed; the line's words against the phone's Camera page |
| 5.1.2 | The phone's focus set to manual on its own Camera page and left out of focus for two minutes: the sharpness soft (amber) on the line under its picture, then good again back on automatic | `rtc.clock` | the amber value on the line, and in the tile's caption |
| 5.1.3 | The phone unplugged with its battery under 20%: the line's battery in amber, red under 10%; plugged in again: charging | `rtc.clock` | the colours of the battery on the line |
| 5.1.4 | Twenty minutes on the rig: the phone's health over them on its line: its pressure word if its Chrome has the Compute Pressure API ('PressureObserver' in window in its console), the frame rate dropped if it did | `rtc.clock` | the phone's temperature by hand after twenty minutes, and whether 'PressureObserver' is in its window |
| 5.1.5 | "Pictures from phones" on small tiles: the phone's picture a tile over the MacBook's, its caption saying what is wrong in short; then the same size again | `settings.changed` | the tile's caption |

#### After T5.2 — T5.2 — remote camera controls and the watchdog

The changes made from the MacBook are its `remote.controls` (one per change, with the phone's
answer); what a camera changed by itself is the `controls.drift` of the device whose camera it is
(the phone's, or a host's for its own camera). A drift is provoked behind the app's back, from the
device's console (`docs/MANUAL-TESTS.md`, "After T5.2", says how): a change made on the app's own
panel is what the app applied, and no drift.

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 5.2.1 | From the MacBook, the Moto g60's controls in Camera settings → Cameras: its focus set to manual and a distance chosen, then Reset to auto, its zoom, its torch; each change answered within a second and seen on the phone's picture | `remote.controls` | the phone's picture as each change took (blurred and sharp again, zoomed, the torch's light) |
| 5.2.2 | The drift provoked on the Moto g60 (its focus set to manual behind the app's back, from its console through chrome://inspect) with Keep the camera's modes on: set back within 4 s, said on both devices | `controls.drift` | the words on the phone's Camera page and the red word flashing on the MacBook's line under its picture |
| 5.2.3 | Keep the camera's modes off on the phone's Camera page, the drift provoked again: said and left; on the MacBook "focus went manual on the phone" in red under its picture, and Reset beside it sets it back | `settings.changed`, `controls.drift`, `remote.controls` | the red word and the Reset beside it on the MacBook, and the phone's words |
| 5.2.4 | The same on the ThinkPhone (its rear camera; and its front camera, whose focus lists only manual) | `remote.controls`, `controls.drift` | the front camera's focus back to auto from the MacBook (it opens again: its recording starts again) |
| 5.2.5 | The host's own camera's watchdog with its own panel: the drift provoked on a host whose camera has controls (the ThinkPhone as the host, its rear camera on): set back, said in its Camera settings and on its line | `controls.drift` | the words in Camera settings and on the line under the preview |

#### After T5.2a — T5.2a — the watchdog against the camera's own readings

From 2026-10-10 to 10-12 the phones' watchdogs called 37 drifts, 4 given up, and none was a change the
camera made by itself: every focus distance and manual exposure set from the MacBook on the Moto g60
(and the manual exposure on the ThinkPhone's front camera as a host) was taken for a drift and set
again, up to three times before it was given up, since the cameras report them otherwise than they
were set (`docs/DEVICES.md`, "Control quirks"). After T5.2a a change held for two minutes leaves no `controls.drift` at all; a drift that
comes says how what the camera was held to was taken (`baseline`). The phone's presence over the
two minutes is the MacBook's minute `rtc.clock` of it; a drift without `baseline` is from a build
before T5.2a, and no evidence either way.

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 5.2a.1 | From the MacBook, the Moto g60's focus set to manual and a distance chosen, held for two minutes: no drift on the phone (its camera reads the distance as its reciprocal), the distance set on both panels with the camera's reading beside it | `remote.controls`, `controls.drift`, `rtc.clock` | the distance on the two panels, and "the camera reports …" beside it |
| 5.2a.2 | The same with a manual exposure (its camera calls it none): an exposure time set from the MacBook, held for two minutes without a drift; the panel says Manual | `remote.controls`, `controls.drift`, `rtc.clock` | the exposure's mode on the two panels |
| 5.2a.3 | The torch on and off from the MacBook with the focus set: the focus kept (set back by the watchdog within 4 s where the torch reset it), never given up | `remote.controls`, `controls.drift` | the phone's picture in focus after each change of the torch |
| 5.2a.4 | The real drift provoked on the Moto g60 from its console (its focus set to manual behind the app's back) still caught: set back within 4 s with Keep the camera's modes on, said and left with it off | `controls.drift` | the words on the phone's Camera page and on the MacBook's line under its picture |

#### After T5.3 — T5.3 — the capture latency and the motion lag

What issue #67 asks of a round on the rig, now that the app measures it (`docs/DATA-MODEL.md` §6 and
§7): each check's anchors (`sync.check`'s `motionPeakMs` and `captureLatencyMs`), each clip's
latencies and motion lag (`clip.saved`; `remote.clip` for the phone's), a drift of a camera's capture
latency (`recording.latency`, for the host's own camera and for each phone) and the restart that
answers one (`recording.restarted`). Whether a drift comes at all is the round's finding: its items
stay ⬜ while the latency holds, and the clips' facts say whether their motion lag held with it.

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 5.3.1 | The rig's two checks with the motion meter on (the default): the MacBook's own sync check and the phone's, each keeping where the motion peaked around its turns and the camera's capture latency then | `sync.check` | the two lags on the lines under the pictures |
| 5.3.2 | Forty solves or more on the rig in one session: each solve clip of the MacBook's camera, and of the phone's, with its capture latency and its motion lag, within 30 ms of its camera's check while the latency held | `clip.saved`, `remote.clip` | the lines under the pictures after each solve; the attempts where a word came |
| 5.3.3 | A drift of the MacBook's capture latency, if one comes (it came at the 38th attempt of both sessions of 2026-10-09): `latency +75 ms` in amber on the line under its picture within seconds, the next solve's `motion lag … (check …)` beside it, and where the frames waited | `recording.latency` | the words on the line; a `motion lag …` without `latency …` beside it (the lag grew before the frames were timed), and what the camera turned off and on did to it |
| 5.3.4 | The drift held through a whole attempt: the recording started again once its solve clip was saved, `restarted` on the line and in the session's notes, and the latency back within 30 ms after it, or not | `recording.restarted`, `recording.started`, `recording.latency` | `restarted` on the line, and the session's note |
| 5.3.5 | The phone's capture latency on the rig: in the MacBook's minute records of it, and `latency …` on the line under its picture only if it drifts | `rtc.clock`, `recording.latency` | the line under the phone's picture |

#### After T5.5 — T5.5 — the MacBook's two cameras

Since T5.5 the host records with every camera of its own that is turned on (Camera settings: a
switch per camera), each with its own pipeline, sync check, picture and line: the MacBook's FaceTime
camera and a USB webcam together, beside the phones. Each of its events says which camera
(`recording.started`, `recording.stopped`, `recording.notice`, `clip.saved`, `clip.failed`,
`audio.missing` and `sync.check` by its label in the session, `camera.on` and `camera.off` by the
browser's name), `settings.changed` says how many are on (`camerasOn`), and a camera that cannot keep
up says so once (`recording.notice`: "… records 21 of its 30 frames a second. Two cameras may be
more than this laptop encodes: …"). The items read a session of the MacBook with two of its cameras.

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 5.5.1 | Both of the MacBook's cameras on in Camera settings, each with its switch, its resolution and its frame rate: each records in the session under its own label (laptop, laptop-2), the first with the microphone's sound, the other without | `settings.changed`, `recording.started`, `camera.on` | the list of cameras with their switches, each camera's own section, and its mode kept across a reload |
| 5.5.2 | Each camera's own sync check: the first camera's due by itself before the first scramble, the webcam's from its line under the pictures ("laptop-2 has no check in this session"), each passing with its own lag | `sync.check` | the lines under the pictures, one per camera |
| 5.5.3 | Twenty solves or more with both cameras recording: every attempt with both clips of each of the MacBook's cameras (eight clips with the two phones), the webcam's without sound | `clip.saved`, `attempt.done` | the solve list's badge, the clip viewer's eight buttons, the webcam's clips silent |
| 5.5.4 | Twenty minutes or more with both cameras recording: each camera's clips at its frame rate (their cadence), and the load notice if one recorded under 80% of its frame rate for 10 s ("encodes N of M fps" on its line) | `clip.saved`, `recording.notice` | the status lines under the pictures, and whether a lower resolution sent the words away |
| 5.5.5 | The webcam turned off mid-session and on again: its recording stopped, the attempts between without its clips, then its clips again under the same label | `recording.stopped`, `recording.started`, `clip.saved` | its picture, section and block going and coming back |
| 5.5.6 | Upload sessions on: every file of the attempts of four cameras uploaded (eighteen files, nineteen with the session's), within the day's quota of 8,000 files and 40 GB | `upload.state`, `upload.paused` | the day's count in users/{uid}.quota (the coordinator) |

#### After T5.6 — T5.6 — two phones of one name

On 2026-10-15 the owner paired the ThinkPhone and the Moto g60 to the MacBook at once: both said
"Android phone" (the default name of a phone then) and both rear cameras "camera 0, facing back", so
they were one camera to the session (one label, one cut per segment, one phone's clips) and one
device in this report (one phone with three builds). Since T5.6 each phone says its installation (the
first eight characters of an id its browser made once) and its model, the MacBook's pairings say
which phone they were (`rtc.paired`'s `peerInstallation`, `peerModel` and `camera`), and this report
gives each installation its own section of the Events table. The items read a session of the two
phones with their default names, which are now their models.

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 5.6.1 | The ThinkPhone and the Moto g60 paired at once with their default names (their models): each listed with a label of its own (phone-rear, phone-rear-2), two pictures with their status lines on the MacBook, each phone's Camera page saying "you are … here" | `rtc.paired` | the two pictures and their lines on the MacBook, each caption naming its phone's model; the words on each phone's Camera page |
| 5.6.2 | Every attempt with the two phones paired: four remote clips, two of each phone under its own label, beside the MacBook's two, uploaded with every file | `remote.clip`, `attempt.done`, `upload.state` | – |
| 5.6.3 | The clip viewer of such an attempt: six buttons, the MacBook's two and each phone's two, each phone named by its label and its model | `clips.viewed` | the buttons' names |
| 5.6.4 | The round report with the two phones: a section of the Events table per phone, each with its installation and its model, and their items telling them apart | `app.start` | the sections of this report |

#### After T5 — T5.4 — the rig's eyes and hands

The whole rig once, for 0.5.0 (`docs/MANUAL-TESTS.md`, "After T5"): the MacBook with its FaceTime
camera and a USB webcam, the ThinkPhone and the Moto g60 paired, four cameras and eight clips in
every attempt. The items read the rig's sessions: a session of the host with two of its own cameras
recording or more (`recording.started`, T5.5) and two phones or more paired that said who they are
(`rtc.paired` with `peerInstallation`, T5.6); the controls' item tells two phones of one name apart
by their installations. A drift of a phone within the two minutes after a change of its focus
distance from the MacBook, from a build after T5.2a (its `controls.drift` has a `baseline`), is the
false drift T5.2a removed, and fails item 5.4.3 when no distance held; the torch's own reset of the
focus, which the watchdog sets back, comes after those two minutes in the round's order. The
latency's item takes the session with the most cameras of forty solve clips or more, with each
camera's facts as item 5.3.2 gives them, the drifts (`recording.latency`) and the restarts; the
uploads' item weighs each day's uploads against the quota of 8,000 files and 40 GB (`functions/.env`,
T5.5), from the upload events, which leave out the signatures of `session.json`.

| # | Item | Evidence | Still needs eyes |
|---|---|---|---|
| 5.4.1 | The rig paired: the MacBook's FaceTime camera and USB webcam both on and recording (laptop, laptop-2), the ThinkPhone and the Moto g60 paired in the same session, each under a label of its own with its model; each device's build | `recording.started`, `rtc.paired` | the four pictures the same size on the MacBook's window (two to a row from 1,552 px, one under the other in a narrower one), each with its caption and its status line |
| 5.4.2 | Each camera's sync check in that session: the FaceTime camera's due by itself before the first scramble, the webcam's and each phone's from its line under its picture: four passed, each with its lag | `sync.check` | the four lines under the pictures, and the lags against docs/DEVICES.md's |
| 5.4.3 | From the MacBook, each phone's camera controls (Camera settings → Cameras): its focus set to manual and a distance chosen and left two minutes, Reset to auto, the zoom, the torch: each answered, and no drift from a change made on the MacBook | `remote.controls`, `controls.drift`, `rtc.clock` | each change on the phone's picture, and the distance on both panels with "the camera reports …" beside it |
| 5.4.4 | A drift provoked on a phone from its console (its focus set to manual behind the app's back) with Keep the camera's modes on: set back within 4 s, and said | `controls.drift` | the words on the phone's Camera page, and the red word with Reset on the MacBook's line under its picture |
| 5.4.5 | Forty solves or more in one session of the whole rig: every attempt with eight clips (the scramble's and the solve's of each of the four cameras), none missing; the clip viewer's eight buttons | `attempt.done`, `remote.clip.missing`, `clips.viewed` | the solve list's badge ("8 clips"), the clip viewer's eight buttons, the webcam's clips silent |
| 5.4.6 | Twenty minutes or more of those solves: each phone's health on its line, from the MacBook's minute records of it: its frame rate, its battery, the pressure word where its Chrome has the Compute Pressure API, the frame rate dropped if it did | `rtc.clock` | each phone's temperature by hand after twenty minutes, and, if a pressure or a hot word came, what the heat routine of README's desk rig did to it |
| 5.4.7 | The forty solves' latency, camera by camera: each solve clip with its capture latency and its motion lag against its check's lag, the words on the lines (latency +75 ms, motion lag … (check …)) where a drift came, and the restarts | `clip.saved`, `remote.clip`, `recording.latency`, `recording.restarted` | the lines under the pictures after each solve: the attempts where a word came, and where it went |
| 5.4.8 | Upload sessions on: every file of the rig's attempts uploaded (eighteen with gyro.json, nineteen with session.json), each day's uploads within the 8,000 files and 40 GB of the raised quota | `upload.state`, `upload.paused` | the day's count in users/{uid}.quota (the coordinator) |

## The QA view

Sessions → QA view, signed in, has a Diagnostics section under the attempts' table: the account's
last 500 events (`orderBy('tsMs', 'desc')`, no composite index needed), aggregated on the device
(`apps/web/src/app/diagnostics/diagnostics-summary.ts`): per device its last `app.start` with the
build, its events and failures; the counts by kind over the last 7 days; the last 20 failures, with
what their facts say went wrong. Refresh reads them again.

## The round report

For the coordinator, with a service-account key of the project (never an agent's, `docs/USER-ACTIONS.md`):

```
GOOGLE_APPLICATION_CREDENTIALS=/path/to/key.json npm run round-report -- --days 7 > report.md
```

`functions/scripts/round-report.mts` (Node 22 runs it as it is; it lives under `functions/` because
`firebase-admin` is the functions' dependency, and the deploy ignores the folder) reads every
account's `users/{uid}/events` of the last `--days` (7 by default; `--limit`, 20,000 per account;
`--uid`, one account) with the Admin SDK, past the rules, and prints Markdown: the events per device
(a device is its label and, since T5.6, its installation, so that two phones of one name are two
sections, each with its model; its facts name such devices with their installations; the native
camera app has its last recordings under its own)
and UTC day (attempts, clips, uploads done, failures, every kind's count), the checklists above
with ✅ ⬜ ❗ and the facts (the builds, the counts, the values measured), and the last 20 failures.
The key's path comes from `GOOGLE_APPLICATION_CREDENTIALS` alone, read by the Admin SDK; nothing
prints it, and the report names an account by the first characters of its uid, never an email.
`functions/scripts/report.test.ts` runs the table's logic over a fixture of events, without
Firestore (`npm test` runs it with the packages' tests).
