# cubetrace camera (Android)

A native camera for the desk rig, for the 120 frames a second that the browser's capture never gives
on the Moto g60 (`docs/DEVICES.md`). It previews, records at the camera's best rate with every frame's time,
and measures itself while it does (the soak, N1 of `docs/PLAN.md`); it signs in to the account of the web app
and sends the evidence of each recording there by itself (N2a); and it pairs with a host as a camera of its rig,
which gets each attempt's clips from it (N2b, `docs/RTC.md` §12).

## Build

JDK 17 or newer and the Android SDK (platform 37.0, build-tools 37.0.0; Gradle downloads what is missing
once the licenses are accepted). Point the build at the SDK with `ANDROID_HOME`, or with
`sdk.dir=/path/to/sdk` in `android/local.properties` (not committed). Then, in `android/`:

```
./gradlew :app:testDebugUnitTest :app:assembleDebug
```

The APK is `app/build/outputs/apk/debug/app-debug.apk`. The workflow `android.yml` does the same on
every push that touches `android/` and keeps the APK as the run's artifact `cubetrace-camera-debug`.
Its version is the root `package.json`'s, and the commit it was built from goes into every file.

### The shared key

Two files make a build the project's own, and neither is in the repository (`.gitignore` names both):

- `android/keystore/debug.keystore`, the key that signs every debug build of the project (the usual
  password `android` and alias `androiddebugkey` of Android's debug keys). Android lets a build replace
  another only when one key signed both, and Google's sign-in knows the app by this key's fingerprint,
  which the Firebase project has.
- `android/app/google-services.json`, the Firebase config of the app `io.github.shermam.cubetrace.camera`.

On a machine they are files put there by hand; in CI `android.yml` writes them from the repository's secrets
`ANDROID_DEBUG_KEYSTORE_B64` (the keystore in base64, one line) and `GOOGLE_SERVICES_JSON` (the file as it
is). `docs/USER-ACTIONS.md` has the steps, and those for another key.

Neither is needed to build. Without the keystore the machine's own debug key signs, so the build does not
install over the project's, nor can it sign in. Without the config the app has no account: it says "No account
in this build", records as ever, and sends nothing. CI says in the run's notices which of the two was missing.

## Install

USB debugging on, the phone on a data cable (`docs/PLAN.md`, N0):

```
adb install -r app-debug.apk
```

A build installs over the one before, recordings, settings and account kept, because one key signs them all
("The shared key" above). **The first build with that key needs one uninstall**, since the builds of N1 were
each signed with a key of their own: Android answers `INSTALL_FAILED_UPDATE_INCOMPATIBLE`. Pull the
recordings first, because uninstalling deletes them, then
`adb uninstall io.github.shermam.cubetrace.camera` and install again. The same answer later means that one of
the two builds was made without the shared key.

## Sign in

**Sign in**, at the top of the screen, opens Google's own sheet: choose the account the host is signed in to,
since the evidence and the pairing are the account's. The line beside it then shows the account's
email, and the phone stays signed in across starts and updates until **Sign out**. The button rests while a
recording runs, because the sheet opens over the app and leaving the app ends a recording.

Recording never waits for the account. Signed out, the app records as before: a recording's small files wait
in its folder and go after the next sign-in, whenever it comes, while the events wait only in memory, the
last 500, and are lost when the app is closed. If the sign-in fails, the line says why, and so does
the log. "Not signed in" is what Google reports as cancelled: the sheet closed by you, but also refusals of its
own, such as "Account reauth failed". Such a message, or an error that names the developer or the
configuration, usually means that the build was not signed with the shared key.

## Pair with a host

On the host: Camera settings, Cameras, **Add camera**. On the phone, signed in to the same account: **Pair**, then the
eight characters under the QR code (any case, spaces and hyphens ignored, I and L read as 1, O as 0), or **Scan the
QR code**, which opens Google Play services' own scanner over the app. Pair rests while a soak records.

From then on the phone is on its own. The line at the top says whose camera it is, the label the host gave it ("you are
phone-rear-2 here"), the clock as the host measures it (the offset is a huge number, because this phone counts its
time from its boot) and how many clips still wait for the host. The host has the phone's state and a picture every
2 s, runs its sync check, asks for each attempt's clips, can change its capture mode, and can lock its focus, exposure
and white balance: that is Focus set to Manual on its panel of the phone; nothing else of its controls works in a
high-speed session.

**The recording is the pairing's**: it begins with it, and ends with it, by itself, and Record rests meanwhile
("In the rig"). It writes no video of its own. The encoder's frames go into a ring of files of 10 s in `files/ring`,
of which the last three minutes are kept, about 270 MB at 12 Mbps, and each clip is copied out of it, from the
keyframe before its window: nothing is encoded twice, and no memory is filled. The recording's folder has the CSV and
the log alone, which are sent once the pairing is over.

**The clips wait on the phone** in `files/camera-clips` until the host says that it has them, or does not want them:
through a lost connection, and through the app's end. They go when the phone joins another session, or after a day.

The phone may be paired in the hand and mounted after: once it has stayed turned for a second and a half, the clips
and the pictures turn with it. Mount it before the first solve, since a clip across the turn keeps only its longer part.

If the connection is lost, the phone calls again by itself for five minutes, without a new code. If the camera fails, it is
opened again after 10 s. Keep the app on the screen: elsewhere its camera is closed, and the host is told that it does
not record. **Leave** ends the pairing.

**The mode can be changed while paired**, by its button here or by **Capture → Mode** on the host's panel of the phone.
The recording ends, the camera opens again in the new mode and another recording begins, by itself, in a second or
two. Change it between attempts: a clip across the change keeps only its longer part. Lock again after it, since the
camera opens in auto. If the camera does not open in the new mode, or gives no frame in it, the app goes back to the one before and tells the
host. Holding the button for the encoder's settings works only before Pair.

The app keeps speaking the web companion's protocol because both are tested against the same examples,
`packages/rtc/fixtures` (`docs/RTC.md` §12).

## What leaves the phone, and what never does

To the host, over the Wi-Fi (encrypted, from device to device): the clips it asks for, and a small picture every 2 s
while it wants one. To the account's own space, signed in, two things, both by itself:

- **Events** (`docs/DIAGNOSTICS.md`, "The native app's evidence"): facts such as the app's start, the camera
  on, a recording's start, each of its minutes and its verdict, and errors. They carry the phone's name, its
  model and the first eight digits of an id made at the installation.
- **Each recording's small files**, once it is over: its CSV, its log with the report, its frames files, and
  the app's own log of that start, copied into the folder as `log-<start>.txt`. They go to
  `users/<account>/diagnostics/<installation>/soak-<start>/` in the project's bucket. The line under the
  account says when they are there. A `pending.json` in the folder lists what has not been sent yet: it goes
  on at the next start, at the next sign-in, when the app comes back to the screen and when the network
  returns. No file is sent while a recording
  runs, so that the encoder shares nothing with an upload; one under way stops, and that file begins again.

A recording whose app died before finishing it (a crash, the system ending the process) is found at the next
start and sent as the others are, with what files it has: the CSV and the log up to the last second, and the
frames files of the minutes already closed. The log beside them is that of the start that recorded it, where
the end is, or of this start when that one is no longer kept.

**Send diagnostics** sends the log of this start now, without a recording, as `app-<start>`: for when the app
does something wrong and there is no recording to show it.

**No video goes to the account from the phone**: a soak's stay on it, and `adb pull` is still how to get them
(below); the rig's clips go to the host, which uploads them with its own. Nor does a picture go there, or
the whole installation id, which only the host is told, or the account's email, which is on the screen and in no
log, event or file; what looks like an email or a MAC address is cut out of an event's texts.

## Use

The preview fills the screen, with the status over it. The left button is the mode: on the g60,
**1080p120** (the default) and **720p240**; a phone with no high-speed configuration for 1080p gets a
normal session at its highest range instead. Only hardware encoders are used: a phone with none that
takes the mode says so. The right button is **Record**, the
middle one **Lock** (below). Above them, Sign in and Pair have sections of their own. Keep the app on the screen:
going to another app or locking the phone closes the camera and ends the recording (its files are kept).

Each recording is a folder, `soak-<start>`, in the app's own storage:

| File | What it is |
|---|---|
| `phone-rear.soak.000.mp4`, `.001.mp4`, … | the video, a minute each, begun at a keyframe; no sound |
| `phone-rear.soak.000.frames.json`, … | its frames' times, `docs/DATA-MODEL.md` §9 |
| `soak-<start>.csv` | the meter, a row a second |
| `soak-<start>.log` | the phone, the camera, the encoder chosen and why, the exposure every 20 s, and the report |
| `log-<start>.txt` | the app's own log of that start, up to the recording's end (with an account in the build) |
| `pending.json` | while there: what of the small files is still to be sent |

```
adb pull /sdcard/Android/data/io.github.shermam.cubetrace.camera/files/soaks
```

The frames files keep to schema 2 but for `segment`, which is `"soak"`: `frames.schema.json` lists
`scramble` and `solve` only, so a reader that checks against it refuses them for that one field. With an
`UNKNOWN` timestamp source (not the g60's) `t0HostMs` goes through the arrival fit; the schema has no field
to say so, and the log does.

A 1080p120 recording takes about 90 MB a minute, 2.7 GB for a soak; it stops by itself when under
300 MB are free.

The milestones and errors are in the app's log, `files/logs/log-<start>.txt` beside `files/soaks`, one a start (at
most 5 MB each, the last 20 kept), and in logcat too, which is the quickest way to see a run:

```
adb logcat -s cubetrace
```

A good start is: `opening camera`, `session configured`, `the first frame on the preview`, `the first frame out
of the encoder`, then every 10 s the two streams' rates (30 and 120 fps at 1080p120). If either stream gives
nothing for 3 s the app says so on the screen and closes the camera. `adb shell dumpsys media.camera`, run
while the app is stuck, then lists each stream's buffers and who has them.

### Lock

The continuous autofocus hunts while hands move over the cube: from 2.4 to 14.3 dioptres in 3.5 minutes on the
g60's first recording. Lock holds the focus, the exposure and the white balance until Unlock, or until the mode
changes or the app closes; Record and Stop leave it as it is. Lock **before** Record, holding the cube still
where it will be solved, and look at the picture first: what is held is what the autofocus had settled on, which
at 720p240 was once 0.22 dioptres, over 4 metres away. (Near is a large number: 5 dioptres are 20 cm.)

Behind the button: the app waits for the autofocus to settle, triggers it so that it holds, then tries the
autofocus off at that distance. Android does not promise manual focus in a high-speed session, so the capture
results decide: if they do not say OFF, the app goes back to the trigger. The screen and the log say which it
was ("locked: manual focus", "locked: the autofocus holds" or "NOT locked"), and later "the focus MOVED while
locked" if the lens goes a quarter of a dioptre away.

### The encoder's settings

**Press the mode button for long**: the format (HEVC, the default, or H.264) for every mode, and the bitrate
(12 Mbps by default at both modes) for the one on the button. The camera opens again with them; the log's
`encoder` line says what was used.

## The soak

0. Ask whether the phone reports its heat at all, with it on the cable:
   `adb shell dumpsys thermalservice`. It should say `HAL Ready: true` and list a temperature of the skin
   (`mType=3`). Without them Android's thermal status is `none` whatever the heat, and says nothing: judge by
   the battery's temperature, the drops and your hand.
1. The g60 on its tripod over the desk, **on its charger** as in a session, the ring light on, the cube
   where it is solved; other apps closed, the case as in a session.
2. Mode **1080p120**, Record, **a little over 30 minutes**. Solve during it, a few fast bursts (10 turns a second)
   among the solves. Then Stop, and wait for the report.
3. Signed in, leave the phone online until the line at the top says that the folder's files are sent; for the
   picture, pull the folder. The same with **720p240** (ten minutes are enough to compare) once the phone is cool.

It passes when:

| What | Limit | Where |
|---|---|---|
| Heat | no thermal status above `moderate`, on a phone that reports it, and a battery under 45 °C | `thermal`, `batteryCelsius`, the report |
| The stream | it lasts until you stop it: two seconds without a frame end the recording as failed | the report |
| Dropped frames | under 0.1 % | `dropped`, the report |
| The encoder's latency | p95 under 100 ms | the report |
| Light | the exposure not at its longest with an ISO over 800 for most of the recording, else CHECK: more light, or expect noise | `exposureMs`, `iso`, the report |
| The picture | a 10 tps burst without the blur of the 30 fps clips | your eyes, frame by frame |

The report, on the screen and at the end of the log, says PASS, FAIL or CHECK for each but the picture.
CHECK is for you to judge: on the duration, under 30 minutes of frames; on the heat, a battery at 45 °C or more,
whose temperature the report says, or a status that never left
`none` on a phone that gave no thermal headroom either, so perhaps one that reports nothing (step 0); on the
latency, only the approximate one of its two measures under the limit (below); on the frame times, no capture
result to check them against. If the stream fell silent before the stop, the frames of the silence count as
dropped.

On the g60 the heat is always CHECK while its status is `none`: it lists a skin sensor (step 0) but gives apps no
headroom. **Go by the battery's temperature**, which is on the screen while it records, on the host's line of the phone
and in the CSV: on its charger in daylight one g60 went from 35.5 to 54.8 °C in 27 minutes with the status `none`
throughout. From 45 °C the app calls the phone hot, here and to the host.

### The frames lost at 720p240

The first recording at 720p240 lost 144 of 24,686 frames, in whole bursts of 8, all between seconds 80 and 99.
They are missing from the capture results too, so the camera never took them: the encoder did not drop them. The
likely reason is the room between the two. The g60 gives the encoder's stream 48 buffers, 12 bursts at 1080p120 but
only 6 at 720p240, where a frame already takes 75 ms (18 frames) from the sensor to the encoder's output; in those
seconds it took up to 124 ms (30 frames), and what the camera holds for the bursts ahead comes on top. When no
buffer is free, a burst is skipped. The whole phone was slower then, the GPU's read-back too, while the motion in
the picture and the bitrate were not higher.

To compare encoders, record two minutes at 720p240 with each of HEVC at 12 Mbps, H.264 at 12 and HEVC at 8, the
same light and the same solves, and compare `dropped`, `queueMax` and `sensorToOutputP95Ms`: the less time from
sensor to output, the more room.

### The frames lost while paired

In the first session with two phones (2026-12-31, by daylight) one of them lost 208 frames in 96 minutes, all in
minutes 4, 13 and 14, its encoder's queue at up to 153 frames where 10 to 12 is usual. **The storage did it, through a
lock of the app's.** Its CSV has a long write into the ring wherever the queue grew; where frames were lost:

| Second | `writeMaxMs` | `queueMax`, then and the second after | `readBacks` (30 usual) | Frames lost |
|---|---|---|---|---|
| 220 | 720 | 53, 35 | 17 | 4 |
| 723 | 1,393 | 63, 103 | 2 | 56 |
| 775 | 1,411 | 87, 86 | 3 | 40 |
| 796 | 1,661 | 69, 153 | 2 | 108 |

The flash stopped taking writes for up to 1.7 s, seconds after or while the clips' tens of megabytes were copied. That
alone should cost nothing, for the frames wait in memory. But the ring wrote under the lock of its index; the thread that
times the frames waited for that lock while it held the recorder's; and for the recorder's waited the encoder's callback,
which gives the encoder its buffers back, and the preview's thread, whose pictures stopped in the same seconds. So the
encoder stopped, and the camera, out of buffers, skipped bursts. Since the timing runs once a second, a stall of over a
second always met it and a shorter one only sometimes: writes of 393, 398 and 549 ms cost nothing.

Since N4 no thread touches the storage under the ring's lock (`SampleRing`, and its test with a storage that does not
answer), so a write that waits holds up only the thread that writes. In the CSV a long `writeMaxMs` beside a `queueMax` of
10 is then as it should be.

It was not the clips' copying and sending as such: their seconds had the latency of the idle ones on both phones. The
other phone's single loss, a burst of 8 as a cut began while another clip was being sent, is another matter: 190 ms from
the sensor to the output in that second and no write over 30 ms, so the phone was slow for a moment.

## The CSV

Empty cells were not measured in that second.

| Column | Meaning |
|---|---|
| `second`, `bootMs` | seconds since Record; the phone's clock (`SystemClock.elapsedRealtimeNanos()`), ms |
| `sensorFps` | the frame rate the sensor's timestamps say, from the measured capture results (one a burst, below) |
| `sensorFrames`, `sensorDropped` | frames the capture results stand for, and frames missing between them; a loss inside a burst shows only in `dropped` |
| `encodedFrames`, `dropped` | frames in the files, and frames missing between them (gaps of over 1.5 intervals), wherever they were lost: the soak's number |
| `queueMax` | the most frames captured and not yet out of the encoder, seen as each burst's result comes |
| `encoderMedianMs`, `encoderP95Ms` | from a measured capture result reaching the app to its frame out of the encoder: the last frame of each burst |
| `sensorToOutputMedianMs`, `sensorToOutputP95Ms` | from the frame's time on the sensor's clock to the frame out of the encoder |
| `thermal`, `thermalName` | `PowerManager`'s thermal status, 0 to 6 |
| `thermalHeadroom` | every 5 s, where Android 11 or newer gives one: 1 is the severe status |
| `batteryPercent`, `batteryCelsius` | the battery's charge and temperature |
| `readBacks`, `readBackMedianMs`, `readBackP95Ms` | pictures the GL pipeline scaled to 64 × 36 and read back, and the cost of each |
| `motionMean`, `motionChanged`, `sharpness` | the second's means of the web capture's metrics on those pictures (another size: not comparable with the web's numbers) |
| `focusDioptres`, `exposureMs`, `iso` | the second's last measured result: the lens (1 / metres), the exposure, the sensitivity |
| `afState` | Camera2's number: 0 inactive (also with the autofocus off), 1 scanning, 2 focused, 6 not focused, 4 held in focus, 5 held out of focus |
| `aeLocked` | 1 when the device says its exposure is locked, whatever was asked |
| `writeMaxMs` | the longest from a frame out of the encoder to its write into the file: the storage and the app, which hold no camera buffer (until N4 they could: "The frames lost while paired") |

**The two latencies.** The camera writes straight into the encoder's surface, so the moment a frame
enters the encoder cannot be seen. The time from the sensor's timestamp includes the exposure and the
camera's own pipeline: it is never less than the encoder's latency, so under 100 ms it passes for certain.
The time from the capture result is only near it: the result and the buffer reach their ends separately, so
it can be short of the encoder's latency, or over it. It is taken on each burst's last frame alone, whose
result is the measured one: on the others it would be short by up to 3 intervals at 120 fps and 7 at 240.

## What the high-speed session gives, and what it does not

Read in Android's own documentation and source; the g60 may add limits of its own.

- **While recording, the preview gets 30 frames a second, not 120.** The burst that
  `createHighSpeedRequestList` makes for a preview and an encoder has the encoder in every request and the
  preview in the first alone, and a high-speed session takes no other requests. So the motion and
  sharpness metrics are read back from every frame *the preview gets*, while recording: 30 a second at
  1080p120 and at 720p240, all 60 in a normal session. The rig's sync check measures on those (`docs/RTC.md` §12).
- **The encoder runs from the moment the camera opens**, recording or not, and what is not recorded is
  dropped as it comes out. A high-speed burst for the preview alone stalls the g60: in the first run on it
  (2026-12-30, a black preview and no frame recorded) the camera's own dump had frame 0 done and frames 1 to 8
  each holding a preview buffer, "stuck" on the second frame of the first burst. The stream has 8 such buffers
  (the encoder's has 48), so nothing moved again, not even the bursts that Record sent for both. The likely
  reading is that its high-speed pipeline fills the preview once a burst. With the encoder in every request
  the platform asks for the preview once a burst, which is what that pipeline is built for.
- **Only one capture result in a burst is measured.** For such a burst the platform receives one real result
  and turns it into one a request, their `SENSOR_TIMESTAMP`s counted back from the real one at the nominal
  interval: 3 of 4 at 120 fps and 7 of 8 at 240 are made up. So the app does not time the frames by their
  results. **A frame's time is the timestamp the camera gave its buffer**, which the encoder hands back as
  the presentation time, and the measured results serve for three things: the clock (next), `arrival` in the
  frames file (each burst's last frame), and a check, whose worst difference is in the report.
- **The encoder's presentation times are on another clock.** Android puts the buffers of a video encoder on
  the monotonic clock, which stops while the phone sleeps, and `SENSOR_TIMESTAMP` is on the boot clock. The
  app finds the constant between them by matching the first frames with the measured results, logs it, and
  adds it to every presentation time.
- **Manual controls.** The documentation of the constrained high-speed mode says that auto-exposure, auto
  white balance and continuous autofocus are forced on: no manual exposure time, sensitivity or focus. What
  it says keeps working: exposure compensation, the AE and AWB locks, the metering regions, the AF trigger,
  zoom and crop, and the torch.

**To be tested on the g60**, none of it tried yet: whether the times inside a burst are each frame's own
(any variation of `dtMs` inside a burst would show it; exactly even intervals there beside uneven ones between
bursts would mean that the camera makes them up); whether both
streams flow at each mode, from the opening and after a change of mode; the exposure the auto picks under the ring light (the log
has it every 20 s; at 120 fps it cannot be over 8.3 ms); which of the lock's two ways the
camera obeys, and whether the lens then stays; whether a lock costs a burst.
A normal session at 60 fps is where the manual exposure and focus of the g60 would work.
