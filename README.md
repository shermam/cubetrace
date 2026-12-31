# cubetrace

cubetrace is a Chrome web app that times speedcube solves on a GAN Bluetooth cube. It works like
Cubeast: it shows a scramble, follows the cube while you scramble it, starts the time with your
first turn, stops it when the cube is solved, and breaks each solve into its CFOP phases. Its side
effect is a dataset: every attempt is kept with its scramble, every move on the device's clock and
on the cube's, its phases and, with the device's camera on, two video clips of it in sync with the
moves. Signed in, the sessions of every device end up in one dataset in the cloud, and a phone can
film a laptop's session as a second camera, from another angle.

**Status:** version 0.6.0: phase 6 of the [plan](docs/PLAN.md) (all the eyes at once: the clip viewer plays
every camera of an attempt as one picture, and a native Android camera app, [`android/`](android/README.md),
films at 120 frames a second as a camera of the rig) on top of phases 1 (the timer), 2 (the device's own
camera), 3 (the cloud), 4 (remote cameras: a phone signed in to the same account joins a laptop's session by a
QR code, and its clips of each attempt come into the attempt on the laptop's clock) and 5 (the desk rig: every
camera of the laptop and every phone at once, each with its health and its controls on the laptop), before the
owner's daylight round ([`docs/MANUAL-TESTS.md`](docs/MANUAL-TESTS.md), "After N3"). What each version does is
listed in [`docs/CHANGELOG.md`](docs/CHANGELOG.md).

## Use it

Open **https://shermam.github.io/cubetrace/** in Chrome on Android, macOS or Windows. The cube talks
to the app over Web Bluetooth, which Safari, Firefox and Chrome on iPhone and iPad lack; Chrome on
Linux has it behind `chrome://flags/#enable-experimental-web-platform-features`.

**Connect a cube.** Turn the cube on, click "Connect a cube" on the Timer page or the cube pill in
the header ("Connect cube"), and choose the cube in Chrome's list of Bluetooth devices, which opens
at once. The GAN driver also needs the cube's MAC address:

- With `chrome://flags/#enable-web-bluetooth-new-permissions-backend` enabled, Chrome reads it by
  itself, and choosing the cube is all it takes. To enable it, paste that address in Chrome's
  address bar, set the flag to Enabled and relaunch Chrome.
- Without the flag, a dialog asks for the address once the cube is chosen: six hex bytes such as
  `AB:12:CD:34:EF:56` (`chrome://bluetooth-internals` lists nearby devices with their addresses).
  The flag's steps are folded under it, with a Copy button. With "Remember it for this cube" on,
  Settings keeps it, and the next connection does not ask. Signed in (Cloud, below), the account
  keeps Settings' list too, so that an address typed on one of your devices is known on the others
  from their next start.

Once the cube is connected, no dialog is left open: the pill shows the cube's model and battery
(click it for the cube's details and Disconnect). If connecting fails, the reason appears under the
button, with a Details link. Scramble the cube as the Timer page shows: the progress counts the
moves, and a wrong turn brings up the moves that undo it. The time starts with the first turn after
the scramble and stops when the cube is solved. `N` skips the scramble, `Esc` marks a DNF, `Delete`
removes the last attempt.

If the net in the Timer page's Cube section and the cube in your hands disagree (turns made while
the cube was asleep or disconnected), solve the cube and click "Mark as solved" there or in the
pill's details: the cube's own state is set to solved, and the attempt under way begins again with
its scramble, without a record. A cube left 5 minutes without a turn is disconnected to save its
battery (Settings → Idle cube; 0 never does it); the pill and the Timer page say why, and Reconnect
takes one click.

**Demo mode.** Without a cube, https://shermam.github.io/cubetrace/?demo=0&speed=20 connects a fake
cube that replays recorded solve 0 (of 30, `?demo=0` to `?demo=29`) at 20 times its speed: the
scramble, the solve, the time and the breakdown. "Try the demo", next to "Connect a cube" on the
Timer page, replays a random one at the speed set in Settings. The demo solves are downloaded when a
demo starts, so demo mode needs the network.

**Install it** from Chrome's menu (Install app, or Add to Home screen on Android) or with the
install button in the address bar on a laptop. The installed app opens offline, and Chrome grants it
persistent storage more readily (Settings → Keep my data).

**Your data** stays in the browser, in the site's origin private file system (OPFS): a folder per
session with its `session.json` and a folder per attempt with its `attempt.json` and its clips
([`docs/DATA-MODEL.md`](docs/DATA-MODEL.md)). Signed out, nothing is uploaded. The Sessions page, and
each session's page, export a session's records as one JSON file, without the video, or delete the
session with its clips; an attempt's clips are downloaded from its clip badge (Recording, below).
Clearing the site's data in Chrome deletes all of them. Signed in, the sessions are also uploaded to
your account's storage in the cloud (Cloud, below), so that the sessions of every device end up in
one dataset.

## Recording

**Turn the camera on** in Camera settings, below the Cube section of the Timer page: Turn on turns on
the first camera of the device (the front one on a phone), and the list under it has a switch per
camera ("Front camera" and "Rear camera" on a phone), each with its own resolution and frame rate;
on a laptop with more than one (a USB webcam beside its own), every camera switched on records
(Two cameras of the laptop, below). Chrome asks for the camera
once, and for the microphone when recording starts (Record audio, in Camera settings and in Settings
→ Camera, leaves the sound out). The camera stays on across reloads until Turn off. Its picture then
stays beside the time, mirrored for a front camera, so that the cube can be kept in frame while
scrambling and solving, with one line under it: the frame rate measured, the sharpness (green when
good, amber when soft), what the recording does (idle, recording, saving) and how full storage is.
On a phone the picture is at the top of the page instead, as wide as the screen, with that line over
its top left corner and the scramble over its lower part, on a dark strip through which the picture
shows; both stay at the top of the window while the page scrolls, and with the camera off the
scramble stays there alone. Settings → Timer → "Scramble over the picture (phone)", turned off, puts
the picture under the time and pins nothing. Camera settings also show what the camera claims next
to what it delivers (a phone may claim 60 fps and deliver 30), and the manual controls it has:
exposure and ISO, focus, white balance, zoom and torch, with Reset to auto. Settings → Camera has
the resolution (1920×1080 or 1280×720) and the frame rate asked for of a camera without its own,
the video quality and the microphone (below) and the sharpness meter's threshold.

**Two cameras of the laptop.** With a second camera's switch on (Camera settings), both record:
each has its own picture beside the time (captioned with its label and its name, `laptop · FaceTime
HD Camera` and `laptop-2 · …`, the first camera of the list first) with its own line, its own section in Camera settings (framing, sharpness, controls) and
its own recording block, and every attempt gets two clips of each, `laptop.solve.mp4` beside
`laptop-2.solve.mp4`. The microphone records with the first camera's clips only: the second's have
no sound, which its block says ("no sound (the microphone records with laptop)"). Each camera has its
own sync check: the first one's is due by itself as before, the second's is started from its line
under the pictures ("Sync: laptop-2 has no check in this session", then Sync check). Turned off in
the middle of a session, a camera's clips stop with the next attempt; turned on again, it is
`laptop-2` again, with its check. Two encoders may be more than a laptop does at full speed: a camera
that encodes under 80% of its frame rate for 10 s says so once ("encodes 21 of 30 fps" on its line,
and in its block "laptop-2 records 21 of its 30 frames a second. Two cameras may be more than this
laptop encodes: turn one off or lower its resolution.").

**The framing rectangle** is the part of the picture the model will learn from, drawn on the
camera's picture. Framing → Edit, in Camera settings, shows a larger picture on which it is dragged
and resized with the mouse, a finger or the arrow keys (with Shift for its size); Full frame resets
it. It is kept per camera and frame size, the sharpness meter measures inside it, and every clip
records it as its `crop`; the video itself keeps the whole frame. Keep the cube and the hands inside
it.

**What is recorded.** While the camera is on and a session is under way, the camera and the
microphone are encoded without pause into the last 90 s kept in memory (at most 160 MB): H.264 where
Chrome has an encoder for it, else VP9, and AAC, else Opus, for the sound, with a keyframe every
second. Nothing of it is stored but the attempts' clips: each attempt gets two, cut from memory
without re-encoding about a second after their end.

| Clip | From | To |
|---|---|---|
| scramble | 2 s before the scramble's first turn, but at most 60 s before the cube matches it | 1 s after the cube matches the scramble |
| solve | 3 s before the solve's first turn | 1 s after the cube is solved, or the DNF |

A clip begins at the keyframe at or before its start, so up to a second earlier. A DNF before the
solve's first turn has the scramble clip only, and an attempt that goes (Delete last, Mark as
solved) takes its clips with it. Each clip is an MP4 file named after the camera's label (`laptop`,
or `phone-front` and `phone-rear` on a phone; `laptop-2` for another camera of the laptop in the
same session) and the segment, such as `laptop.solve.mp4`, with the
time of each of its frames on the device's clock (`laptop.solve.frames.json`), and is listed in the
attempt's `attempt.json` (`video`); the attempt's timing never waits for them. A clip that could not
be saved is said once in Camera settings, in Chrome's console (`cubetrace: clip failed: …`) and in
the session's `notes`. A clip whose start is older than the 90 s in memory (the first scramble right
after the camera is turned on, a solve longer than that) begins at the oldest frame there instead:
it is marked "late" on its badge and in the viewer (`truncatedStart` in its entry), and said in
Camera settings and in the session's `notes` (`clip truncated: …`); turn the camera on a few seconds
before scrambling. The sound is recorded when Chrome gives the microphone: when it is not, Camera
settings say where it is (no sound from the microphone yet, stopped, and why), and a clip without
sound says why in a notice and in the session's `notes`.

**The microphone is recorded raw**, so that the sound has every turn's click: Chrome's voice
processing (echo cancellation, noise suppression, automatic gain control), which keeps speech and
takes a cube's clicks for noise, is asked off (with it, a phone's clips had a TV's voices and none of
the cube's sounds). Microphone, next to Record audio in Camera settings and in Settings → Camera, has
Raw, the default, and Voice, the browser's defaults, for someone who wants speech. Camera settings
say which after the codecs ("mic raw", "mic voice"), and "mic: the browser kept processing on", with
a notice naming it, when the browser keeps some of it on anyway; the session keeps what the browser
applied (`microphone` in its camera's entry, `docs/DATA-MODEL.md` §6).

**The sync check** measures how far the camera's frames lag the cube. When the camera records in a
session that has no check of it yet, with a cube connected, the check is due by itself before the
next scramble's first turn: a panel under the camera's picture asks first for a framing rectangle
around the cube while the rectangle is the whole frame ("Edit the framing", or "Start anyway"), then,
after a second of holding still, to hold the cube still and flick one face with one finger, flick it
back a second later, and so five times, counting the turns ("Turn 3 of 10"). Meanwhile, and until
the cube has been still for a few seconds after it, the timer tracks no attempt, so the check's turns
are in no record; then the attempt begins again with its scramble and number. A second after the
tenth turn the panel says "Camera lags the cube by X ms (±Y)": X is how much later the middle of a
turn's motion shows in the camera's frames than the cube's report of the turn arrives over
Bluetooth (the median over the turns kept), and Y the range of those lags (the fifth of the turns
whose lags are farthest from the median are left out). A frame at host time t thus shows the cube as
the move log has it at t − X. The lag is
kept in the session (`clock.cameras`) and in every later clip of that camera (`syncResidualMs`), for
the training to subtract. A check that fails says why (the cube did not move, no motion in the
framing rectangle, fewer than 4 matches, a spread over 50 ms plus a frame), with Retry and "Download
check data", a file of what the camera saw around each turn to attach to an issue; Later hides it,
and "Sync check", under the camera's picture, runs it again between attempts.

**Video quality**, in Camera settings and in Settings → Camera, sets the video's bitrate, and so
what the clips take: Standard, the default, 4 Mbps at 1920×1080 and 30 fps, about 20 MB per attempt
(its two clips last about 40 s); High, 8 Mbps, about 40 MB; Maximum, 12 Mbps, about 60 MB. 1280×720
takes 0.44 times as much, and 60 fps 1.5 times as much; each choice says its bitrate and size at the
resolution and frame rate chosen. Standard is plenty for the hands and the cube: the first recordings
on a MacBook, at the 8 Mbps then asked for, took 35–42 MB per attempt, which would fill the browser's
10 GB in two days of the owner's solves (`docs/DEVICES.md`). Camera settings give the bitrate in use
next to the codecs ("avc1.640028 at 4 Mbps, mp4a.40.2, mic raw") and, under the storage meter, what
an attempt takes at it. A change starts the recording again, as one of Record audio or Microphone
does: make it between attempts.

**Storage.** Camera settings and the Sessions page have a storage meter: how much of the browser's
quota the site uses (about 10 GB on the owner's laptop and phone, `docs/DEVICES.md`). From 80% it
warns; from 95% the camera stops recording, while the timer goes on, until sessions are exported and
deleted. Each clip badge, each row of the Sessions page and each session's page say how much its
clips take.

**Where the files are.** In the site's origin private file system, next to the records:
`sessions/<session id>/attempts/0001/` holds `attempt.json`, the attempt's four clip files and, for a
cube with a gyroscope, `gyro.json`, the gyroscope's samples over the attempt (T3.7). The
Timer page lists the session's last 12 solves; "See all" under them, or a session's date on the
Sessions page, opens the session's page, with all its attempts, its statistics (ao100 too) and the
storage its clips take. Each list shows a badge on each attempt with clips ("2 clips, 1.6 MB"),
which opens the clip viewer: every camera's clip of the solve at once, a tile each in a grid, played
as one picture (T6.1), and two buttons above it, Scramble and Solve, to choose the segment. The tiles
follow one clock, the attempt's own time: each camera's picture is placed by its frames' times less
its lag from the sync check, so that a turn of the cube falls at the same moment in all of them.
Under the grid: play and pause (Space), a bar to go anywhere, a step of a frame back and forward (`,`
and `.`), the speed (0.25×, 0.5×, 1×) and whose sound is heard (the laptop's at first; one tile at a
time, or none; it is held back until its picture, so after Play or a jump it comes a moment later); a double click on a tile shows it on the whole screen. Next to it, the attempt's moves
by time, the one on screen highlighted (a click on a move goes to it), and under it a 3D cube follows
the same clock (T3.8): it turns with the moves as the pictures show them and, when the attempt has a
`gyro.json`, tilts and turns as the real cube did, upright at the start ("Re-zero" makes the current moment upright; "Raw" shows the gyroscope's own frame, whose
yaw is arbitrary); without one, a line says the orientation is not recorded. The cube is seen
straight on, from the front (T3.10); under it, Turn ◀ ▶, Tilt ▲ ▼, Behind and Reset view move the
viewpoint in quarter turns, a drag with the mouse or a finger turns it freely, and Mirror reflects
the orientation shown, for a camera behind or beside the cube (or a cube whose gyroscope's axes
differ): the view and the mirror are kept per camera (the first tile's), on the device and, signed in, in the account.
To calibrate, pause where the cube is square to the camera and press Re-zero; if tilts go the other
way, choose a mirror. Download saves the attempt's files: every MP4 and frames file, `gyro.json`
when there is one, and `attempt.json` (Chrome may ask once to allow multiple downloads).

## Remote cameras

A phone can film a session from another angle (phase 4, [`docs/RTC.md`](docs/RTC.md)). Both devices
sign in to the same account. On the host, Camera settings → Cameras → Add camera shows a QR code
(the app's Camera page with the session and a one-time code, good for 10 minutes, for one phone) and
the code under it; on the phone, scan it with the camera app, or open cubetrace → `/camera` and type
the code or paste the link. The phone turns its rear camera on, keeps the last 90 s in memory from
then on, and connects to the host directly over the Wi-Fi (WebRTC, Google's STUN server, no relay: a
guest network with client isolation does not connect). The host lists it in the Cameras section with
its name (the phone's host label: by default its model where Chrome gives it, such as "moto g60"),
its label and its model, a picture every 2 s, its state, what it reports (recording, frame
rate, sharpness, framing, battery) and the clock sync: the host measures the offset and the drift of
the phone's clock with pings (every 500 ms until it is synced, then every 2 s), from the answers of
least round trip, and calls it synced once ten of them over ten seconds agree within 5 ms; the phone
shows the same line. The camera goes into the session's `cameras[]` with `remote` naming the phone,
and its clock fit into `clock.cameras[<label>].remote`, as `docs/DATA-MODEL.md` §6 has them; its
label is the session's (`phone-rear`, a second phone `phone-rear-2`; the phone's Camera page says it,
"you are phone-rear-2 here"), each phone known by an installation id its browser made once (Settings →
This device shows its first characters), so that two phones of one name are two cameras, and a
phone paired again gets its label back; a phone on an older build is known by its name alone ("named
only" in the list: update it). The phone keeps the screen on and asks to be plugged in; a connection that drops
is made again by itself for five minutes (the host lists the camera as reconnecting meanwhile), then
the phone says the host is gone and the host lets the camera go; Leave on the phone, Remove on the
host or the session's end part the two at once (New session right after a solve keeps the phone
until its last clips are in, 15 s at most).

Each attempt's clips from the phone come into the host's attempt folder (T4.2): the host asks for
the scramble's and the solve's clips at the moments it cuts its own, the window in the phone's clock
through the clock sync (synced or not: on a busy Wi-Fi the sync may never say synced, and the window
is widened by half a second or more on each side for the estimate's error); the phone cuts each from
its 90 s, keeps it until the host has it, and sends it over the connection, going on after a drop.
An attempt filmed by the laptop and a phone has four clips (`laptop.solve.mp4`,
`phone-rear.solve.mp4`, …), all uploaded with it; it waits up to two minutes after its end for the
phone's, then goes without them and the session's notes say which are missing (a clip that comes
later is added and uploaded then). Camera settings → Cameras → "Record remote cameras" (on by
default) turns this off. The clip viewer shows the cameras' clips side by side, each named.

Each phone has a sync check of its own (T4.3): its line under the Timer page's preview runs the
laptop's check on the phone's camera (draw the phone's framing rectangle around the cube first, on
its Camera page), and its lag goes into the session for its later clips, as the laptop's does. And
each phone sends a small live picture of its camera (a fifth of its resolution, at most 300 kbps;
its recording is not touched), shown on the Timer page as large as the laptop's own preview (T5.1):
beside it, under it in a narrower window, with the phone's framing rectangle, and under it the
phone's status line, the twin of the laptop's own: its frame rate, its sharpness (green good, amber
soft, by the laptop's threshold), recording or not, its battery (amber under 20% and unplugged, red
under 10%), whether it runs hot (its frame rate dropped; its Compute Pressure state where its Chrome
has the API, `fair` in amber, `serious` and `critical` in red: the web has no temperature reading),
`reconnecting…`, and `no report for N s` in red when it stops reporting. Camera settings → Cameras →
"Pictures from phones" chooses that ("Same size as mine", a laptop's default) or "Small tiles" (a
phone's default): a tile in the top right corner of the preview, its caption saying in short what is
wrong; tap it to make it the main picture, and the laptop's tile to swap back; without the laptop's
camera the phone's picture is the main one. A phone's Timer page with the scramble over its picture
always has tiles. "Live preview from phones" (on by default) turns the live picture off.

## The desk rig

The owner's rig at his desk, as phase 5 left it: the MacBook hosts the session with the GAN 12 ui
and two cameras of its own, its built-in FaceTime camera (`laptop`) and a USB webcam on a stand of its
own (`laptop-2`, a Logitech C930e), and two phones film from other angles, the ThinkPhone and the Moto
g60 (`phone-rear` and `phone-rear-2`, in the order they pair): four cameras, eight clips in every
attempt. What the owner needs to see of the phones while he solves is on the MacBook's Timer page,
each phone's picture as large as the MacBook's own with its health under it, and what he needs to
change on them (focus, exposure, white balance, zoom, the torch) he changes from the MacBook, the
phones staying on their tripods out of reach. [`docs/MANUAL-TESTS.md`](docs/MANUAL-TESTS.md), "After
T5", goes through the whole rig once as a checklist.

**Before pairing.** All the devices on one Wi-Fi (the home network: a guest network that keeps its
devices apart does not connect them), signed in to the same account, the phones plugged in. Each
phone is known by an installation id its browser made once (Settings → This device: "Installation
1f2e3d4c · model moto g60") and named by its model where Chrome gives it ("moto g60"), so two phones
need no name typed to be told apart; a name typed there still wins. On the MacBook, connect the cube
(the session begins with it) and turn both cameras on: Camera settings lists each camera of the
MacBook with its switch, its resolution and its frame rate (Two cameras of the laptop, above).

**Pair the phones.** On the MacBook, Camera settings → Cameras → Add camera shows a QR code, its link
and its 8-character code, "Good for 10 min, for one phone". Scan the QR code with the phone's camera
app: cubetrace's Camera page opens there (in Chrome, or in the installed app), asks once for the
camera, the rear one, and the microphone, and connects: its line says "Connected · <the MacBook's
name> (macOS)", "you are phone-rear here", and its Clock line "syncing · …", then "synced · round trip
… · offset …". Without the camera app, open https://shermam.github.io/cubetrace/camera on the phone
and type the code (in any case, with or without the space). The MacBook lists the phone by its label
and its model, `phone-rear · moto g60`, "connected for …", its picture every 2 s, what it reports
("recording · 29.9 fps · sharpness … · framing … · battery …") and the clock sync, "syncing · n samples
· round trip …" until "synced · round trip … · offset … · drift … ppm": within seconds on a quiet
Wi-Fi (11 s after pairing on the owner's home Wi-Fi, where it then stayed synced for the 21 minutes
of the pairing, `docs/DEVICES.md`). On a busy Wi-Fi, or with the phone saving power on it, the sync
may stay syncing: the clips are cut all the same, their windows widened by the clock estimate's
margin (half a second or more on each side), and the records say the sync had not converged. Then
Add camera again for the second phone, while the first is connected: `phone-rear-2`.

**The Moto g60 at 120 fps: the native app.** Chrome gives the g60's camera 30 frames a second; the native camera
app ([`android/README.md`](android/README.md)) records it at 120, each frame timed by the sensor, and is a camera of
the rig like any phone.

1. *Install.* On GitHub, Actions → Android → the latest run on `main` (a run comes with each change of the app; Run
   workflow makes one of the current version) → the artifact `cubetrace-camera-debug`; unzip it and, the phone on its cable with USB debugging on, `adb install -r app-debug.apk` (it installs over the
   one before, sign-in and settings kept).
2. *Sign in*, at the top of its screen, with the MacBook's account.
3. *Pair.* On the MacBook, Add camera as above; on the phone, **Pair**, then the 8 characters or "Scan the QR code"
   (the phone's camera app would open the web page instead). It says "you are phone-rear here" and records by itself
   until Leave. Keep the app on the screen: elsewhere its camera closes.
4. *Lock the focus*, once the cube is where it is solved: on the MacBook, the phone's Camera controls → Focus →
   Manual, which holds the focus, the exposure and the white balance together. Its other controls do not work at 120 fps.

A second g60 is set up the same way, and is `phone-rear-2`: each has an installation id of its own, so two of one
model are two cameras. What differs from a phone in Chrome: the MacBook shows a still of it every 2 s, not a live
picture; its clips have no sound and are three times as large (a 20 s solve about 30 MB, 13 s to come over the
owner's Wi-Fi, `docs/DEVICES.md`); it has no framing rectangle, so its sync check says "Start anyway"; and its lag is
negative, about −40 ms, because its frames are timed before they are delivered. It wants light: at 120 fps a frame
has 8 ms at most, and in a room lit at night the focus hunts.

**The phone's web page is the fallback**: with the native app closed (one of the two has the camera at a time), the QR
code scanned with the phone's camera app pairs the same phone from Chrome at 30 fps, with its live picture and all
its controls, as a camera of its own installation.

**Where to put the cameras.** Each phone on a stand (a tripod with a phone clamp), at an angle the
MacBook's cameras do not have: from above, which sees every face as it turns, or from the side at
about 45°, which sees the hands' grip; the webcam on a stand of its own at a third angle; mark each
stand's place on the desk, so that the next sessions look the same. Each camera has its framing
rectangle around the cube and the hands: the MacBook's two in their own sections of Camera settings
(Framing → Edit), each phone's on its Camera page (Camera settings → Edit the framing); its sharpness
meter measures inside it, and its sync check watches it.

**The pictures.** On the Timer page, the four cameras' pictures are the same size, the MacBook's two
first, each with its label (and a phone's model) over its corner and its line under it: two to a row
beside the time in a window of 1,552 px or more, one under the other in a narrower one ("Pictures
from phones" on "Same size as mine" and "Live preview from phones" on, Camera settings → Cameras,
the MacBook's defaults). Keep the cube inside the framing rectangle on all four while scrambling and
solving. A phone's picture is its live preview (a fifth of its camera's resolution, at most 15 fps
and 300 kbps): what it records is not touched.

**The lines under the pictures** are each camera's health, a phone's from its report of 2 s before:
its frame rate; its sharpness, green when good and amber when soft, a focus to fix (from its controls,
below); whether it records; for a phone, its battery (amber under 20% and unplugged, red under 10%: a
charger to plug in); and, in amber or red, what went wrong: `focus went manual on the phone` (a mode
its camera changed by itself, with Reset beside the line, below), `hot: the frame rate dropped` or a
Compute Pressure word, `pressure fair`, `serious` or `critical` (a phone to let cool, below),
`latency +75 ms` and `motion lag 133 ms (check 58)` (the latency words, below), `encodes 21 of 30 fps`
on a MacBook camera's line (Two cameras on the MacBook, below), `reconnecting…`, and `no report for N
s` in red, a phone that stopped talking (its page in front again, or Leave and pair again). A line
with none of them is the good outcome.

**The phones' controls from the MacBook.** Camera settings → Cameras: under each phone, "Camera
controls" is the panel of its camera (exposure and ISO, focus, white balance, zoom, the torch, Reset
to auto), each change applied on the phone within a second and kept for its camera as its own panel's
changes are, "The phone did not answer." after 3 s if it does not (`docs/RTC.md` §11). Once the cube
is sharp, set the focus to manual at that distance, so that it does not hunt while the hands move:
the panel keeps the distance set, with "the camera reports …" beside it where the camera reads it
otherwise (the Moto g60 gives its reciprocal, `docs/DEVICES.md`, "Control quirks"). The torch resets
the Moto g60's focus and white balance, which the phone sets back by itself. A mode the phone's
camera changes by itself (the Moto g60's focus went manual at solve 31 on 2026-10-09 and blurred twenty
solves) is said in red on its line, `focus went manual on the phone`, with Reset beside it; with
"Keep the camera's modes" on (the default; on the phone's Camera page and in Camera settings) the
phone sets it back within seconds, three times a minute at most, then leaves it and says so.

**The lamp.** Light makes sharp frames: in a bright scene the camera exposes each frame for less
time, so a fast turn blurs less. A desk lamp with a diffuser, aimed at the cube and the hands from
beside the cameras, until every sharpness meter says good. The light must be steady: a lamp that
flickers with the mains (some LED bulbs and dimmers pulse at twice its 50 or 60 Hz) makes the
picture's brightness pulse from frame to frame, or roll through it in bands. The sync check counts a
pixel as moving only when its brightness changes by more than 12 levels, which a faint flicker never
does, but a flicker strong enough to see moves whole bands by more than that, which the check takes
for motion; if bands roll through a picture, change the bulb, or turn the dimmer to full.

**When a phone runs hot.** A phone that films for an hour beside a lamp warms up, and a hot phone
drops frames. Its line says so: `hot: the frame rate dropped` when its frame rate fell under 80% of
its camera's, and, where its Chrome has the Compute Pressure API, `pressure fair` in amber, `serious`
or `critical` in red (the web platform has no temperature reading; the Moto g60's Chrome has no such
API, and whether the ThinkPhone's has is the "After T5" round's to tell). Then: the live preview off
(Camera settings → Cameras: "Pictures from phones" on "Small tiles", and "Live preview from phones"
off, so that the phone stops encoding its picture for the MacBook; its thumbnail every 2 s stays),
the phone's screen dimmed (its Camera page keeps the screen on), its stand away from the lamp's heat,
and a break of a few minutes between sets.

**The sync checks.** Each camera has its own (Recording, above), each lag kept for that camera's
clips. The FaceTime camera's is due by itself before the first scramble of each session; the
webcam's and each phone's are started from their lines under the pictures ("Sync: laptop-2 has no
check in this session", then Sync check; a phone's once its framing rectangle is drawn), one at a
time. All go alike: hold the cube still in front of the cameras, then flick one face and back, five
times. "Camera lags the cube by X ms (±Y)", or "phone-rear lags the cube by X ms (±Y)": X is how much
later a turn shows in that camera's frames than the cube reports it, for a phone on the MacBook's
clock once its frames' times are converted (so its delivery and the clock sync's error are in it),
and the camera's later clips keep it as their `syncResidualMs`, for the training to subtract; Y is
the range of the lags kept, and a check fails over 50 ms plus a frame (83 ms at 30 fps). Measured so
far (`docs/DEVICES.md`): the FaceTime camera about 20 to 40 ms, the Logitech C930e 177 ms (±12), the
ThinkPhone's rear camera 25 ms (±46, as its own host), the Moto g60 about 30 ms by its video, against
37 to 92 ms by its checks of 2026-10-09, which matched only 5 to 7 of their 10 turns there. A new
session needs its checks again.

**The latency words** (issue #67). On 2026-10-09 the MacBook's frames came about 75 ms later from the
38th attempt of both sessions, with nothing said. Each camera's line now says it in amber:
`latency +75 ms` when the camera's capture latency (the time from the camera's own time for a frame
to the frame's arrival in the recording) sits more than 30 ms from its value at the camera's sync
check for 5 s, and `motion lag 133 ms (check 58)` when a solve's own turns put the camera's lag more
than 30 ms from its check's. For the MacBook's cameras, "Restart the recording when its latency
drifts" (Settings → Camera, on by default) starts that camera's recording again once the solve clip
of an attempt the drift held through is saved (`restarted` on its line, and a note in the session).
`motion lag …` without `latency …` beside it means the delay arose before the frames were timed,
inside the camera or Chrome's capture, which the restart does not reach: Camera settings → Turn off,
Turn on, and a new sync check. Nothing restarts a phone's recording; its line says the same words
of its own camera.

**Each attempt.** Solve as usual. The MacBook cuts its two cameras' clips a second or so after each
segment ends and asks each phone for its two at the same moments: a phone's Clips line says "1 clip
waits for the host; kept on this phone until it has them" until the clip is across, then "each
attempt’s clips go to the host as they are cut" again (a clip took 1.4 s at the median and 5.7 s at
most on the owner's Wi-Fi, `docs/DEVICES.md`). The attempt then has eight clips, which its badge
counts and the clip viewer plays four at a time, a 2×2 of the segment chosen; the files are
`laptop.scramble.mp4` to `phone-rear-2.solve.mp4`, each with its frames file; the webcam's have no sound, the microphone recording with the FaceTime camera's
alone. Signed in, it uploads once the phones' clips are in: eighteen files with the cube's
`gyro.json` (seventeen for a cube without a gyroscope), nineteen with `session.json` now and then,
about 85 MB, each a file of the day's quota (Cloud, below): 8,000 files and 40 GB a day hold about
420 such attempts. A phone that misses a clip (out of reach, its Wi-Fi off) never holds an attempt
back: two minutes after the attempt's end it goes without that clip, the session's notes saying
which is missing, and a clip that comes later is added and uploaded then.

**Two cameras on the MacBook.** Each of the MacBook's cameras has its own encoder: two at 1080p30,
beside two phones' live pictures to decode, may be more than the MacBook does. A camera that encodes
under 80% of its frame rate for 10 s says so once, `encodes 21 of 30 fps` on its line and in its
recording block: lower that camera's resolution (its own, in the list of cameras; 1280×720 for the
webcam) or turn it off. Whether the MacBook keeps both at 1080p30 is the "After T5" round's to
measure (`docs/DEVICES.md`, "Two cameras of the laptop").

**Ending a session.** New session lets the phones go, once their last clips are in: right after a
solve, the MacBook lists a phone as "waiting for the phone's last clips (n)" for a few seconds (15 s
at most), its clips go into the attempt just ended, and the phone says the host let it go. A phone
belongs to the session it was paired in, so the next session needs Add camera again for each phone
(on the phone, Join again with the new code, or the new QR code scanned); it gets the same label if
it pairs in the same order. A reload of the MacBook's page needs new codes too, and a phone, paired
again to the same session, first offers the clips the MacBook did not get, and gets its label back
(after a reload the MacBook knows a phone by its model; two phones of one model may swap labels then,
which a name typed on one of them avoids). Leave on the phone, or Remove on the MacBook, part them at
once; a connection that drops is made again by itself within five minutes, without a new code.

**What the records hold.** A phone's camera is a camera of the session like the MacBook's two: its
entry in `session.json`'s `cameras` names the phone (`remote`: its name, its platform and its
model), its clock sync is in `clock.cameras["phone-rear"].remote` beside its sync check's lag, and
each of its clips' frames files keeps the phone's own time of the first frame (`t0RemoteMs`) beside
the MacBook's (`t0HostMs`), with the clock estimate that converted it (`remote`); each clip of each
camera has its capture latency and, a solve's, its motion lag (`docs/DATA-MODEL.md` §5, §6, §7 and
§9).

## Known limitations

Open in [`docs/PLAN.md`](docs/PLAN.md)'s follow-ups and its tasks' open questions, or waiting for
measurements:

- The MacBook's frames came 75 ms later from the 38th attempt of a session on 2026-10-09, and the
  cause is not found (issue #67): the app now measures it and says so (The desk rig, the latency
  words), and restarts a MacBook camera's recording for a drift after its timestamps; a delay inside
  the camera is seen by the motion lag only, and a restart that reopened the camera is not built.
  A restart can also begin the next attempt's scramble clip late, when that scramble starts within a
  few seconds of the solve's end (marked, and noted). Whether Chrome gives the FaceTime camera's
  frames a capture time is the round's to say.
- A capture worker made after the laptop or the phone slept may count time apart from its page by
  the length of the sleep (each has its own time origin, and the monotonic clock stops in sleep), so
  that its clips' frame times are off by that much, which a sync check then reports as "frame times
  are off by … s: the frame clock is wrong": reload the page after a sleep (follow-up (a)).
- A change of video quality, Record audio or Microphone during an attempt starts the recording again
  and empties its memory, so that attempt's clips begin late, marked so: change them between
  attempts (follow-up (c)).
- The clips keep the whole frame, the framing rectangle being metadata: recording only the rectangle
  (crop at the source), the biggest saving left on their size, is not built (follow-up (d)).
- The clip viewer's drag turns cubing.js's camera about the cube, which stops at the poles and never
  rolls, so some orientations of the cube cannot be reached by dragging (issue #57, follow-up (f)).
- The diagnostics can lose the events of the last seconds before a reload or a closed tab (follow-up
  (h)), a setting changed right before one among them, or the wake lock's or the storage
  persistence's change; and a switch toggled before the account is attached waits in memory, which
  turning Diagnostics off then clears (follow-up (i)). With the whole rig a device writes about 20
  events per attempt, so a day of more than about 600 attempts reaches the cap of 12,000 events a day
  per device, past which only errors are recorded (`docs/DIAGNOSTICS.md`): the round report then
  misses the rest of that day.
- "attempt N could not be indexed: Missing or insufficient permissions" can still come into a
  session's notes when an older attempt is saved again in a later page load (a phone's clip that came
  after the MacBook's page reloaded): the attempt's document in the index then misses that change
  (follow-up (n)); and an attempt's document can stay "uploading" although all its files are in the
  bucket, which the QA view then counts as not uploaded (follow-up (r)).
- An update whose reader adds a field to the records makes the uploads sign each older attempt's
  `attempt.json` once more, at the next load of its session, a file of the day's quota each
  (follow-up (o)).
- The peer documents of a call no MacBook page took stay in Firestore (follow-up (p)); and the phone's
  goodbye reads twice, "The host let this camera go: The host let the camera go: the session ended."
  (follow-up (q)).
- A phone's warmth is only what its browser says: the Compute Pressure API's state where its Chrome
  has it (the Moto g60's has none; whether the ThinkPhone's has is the "After T5" round's to tell:
  `'PressureObserver' in window` in its console), and the frame rate dropping under 80% of its
  camera's; no temperature reading exists in the web platform.
- The watchdog of the camera's modes was tried on the changes the app made, which it now takes as
  the camera reports them (T5.2a); whether Chrome for Android reads a change the camera makes by
  itself, as the focus of 2026-10-09, is the round's to show. A drift set back shows on the MacBook's
  line for about 2 s only (the phone's page keeps it a minute), and a camera that called its manual
  exposure `none` and refused Auto by a constraint would not be opened again when its exposure is set
  back to Auto (not seen).
- On a phone host, its front and rear cameras are two switches, but most Android phones cannot open
  both at once: the second says it could not open, and the first keeps recording.
- The native camera app (`android/`) was tried in one session of 12 minutes, at night, with one phone: Lock from the
  MacBook, thirty minutes of it, two phones at once and solves in quick succession (the transfers, at about 2 MB/s,
  may queue) are the "After N3" round's to show. It sends the MacBook no live video, and its sharpness is not on the
  scale of the MacBook's threshold, so the green or amber of its line says nothing.
- Measurements still to come from the "After T5" round (`docs/DEVICES.md`): the MacBook's capture
  latency over forty solves, the MacBook with two cameras recording (its load), the USB webcam's
  latency, the phones' lags as remote cameras, a phone's warmth after twenty minutes, and what the
  live preview costs the ThinkPhone's recording (the span without it).

## Cloud

An account is optional. Signed in, the sessions of all your devices end up in one dataset: an index
of them in Firestore, their files in a Google Cloud Storage bucket, and the cubes' MAC addresses
known on every device. Signed out, the app works as before: nothing leaves the device, and Firebase
is never downloaded.

**The account.** Sign in, in the header or in Settings → Account, signs in with Google (in a popup;
over the app installed on Android, a Chrome tab of its own that closes itself). The account records
your name, your email and each device's label, and stays signed in across reloads, offline too,
until Sign out.

**What syncs**, through Firestore, whose cache on the device keeps each change while offline and
sends it once the network is back:

- **The session index.** Every session of a real cube, as it is recorded: the session's record and
  each attempt's, without the moves, with the device that recorded it and the state of its upload.
  Sessions recorded signed out are added at the next sign-in. The Sessions page then lists the
  sessions of all your devices, each with a badge ("this device", "cloud" or "both") and a filter by
  device; a session recorded on another device opens read-only, since its clips and moves are on
  that device (and in the bucket). Sessions → QA view counts the attempts by day and device, with
  what their clips take, what is uploaded and what is pending, and when this device last synced.
- **The cubes' MAC addresses** of Settings → Cube MAC addresses (where the connect dialog's
  "Remember it for this cube" keeps one too): each device merges its list with the account's as it
  signs in and as it starts, the latest change of each cube winning, and sends each change as it is
  made, so that an address typed on the phone is known on the laptop, and a cube removed on one
  device goes on the others. Settings says when the list last merged.
- **The clip viewer's view and mirror per camera** (T3.10): each device merges its choices with the
  account's as it signs in and as it starts (its own for the cameras it has set, the account's for
  the others) and sends each change a second after the last, so that a camera's view chosen once
  opens the same on every device.

**What uploads.** Each attempt of a real cube's session, once it is over and its clips are saved:
its `attempt.json` (with the moves), each clip's MP4 and frame times (a paired phone's too), its
`gyro.json`, and the session's `session.json` (again when it changes, once the session has been
quiet for two minutes: with a phone paired, whose clock sync changes it every minute, once the phone has
left, or at the app's next start), into the
bucket under `users/<your id>/sessions/<session id>/`. The files go two at a time, each through a
URL that the account's Cloud Functions sign for its exact size and type, valid 15 minutes; a failure
is tried again after 1 s, 2 s, 4 s, … up to 5 minutes, and a file the bucket refuses waits for
Retry. A reload, or the next start, goes on where the uploads were (`uploads.json` on the device,
and the index, say what is uploaded), without sending a file twice; only one tab uploads at a time.
The Sessions page has the uploads' panel (the attempts still to upload with their progress and
errors, Retry, those uploaded last, paused by the quota or waiting for the network), the header an
arrow with the attempts still to upload, and a session's page each attempt's upload.

**What never leaves the device**: demo sessions (the fake cube), anything while signed out, and the
settings. The cubes' MAC addresses are the account's, in documents of their own, never the
dataset's: no record holds one, so no export, upload or document of the index does.

**Diagnostics.** Signed in, the app also keeps a log of its own use in your account
(`users/<your id>/events`, [`docs/DIAGNOSTICS.md`](docs/DIAGNOSTICS.md)): when it starts and which
build, when a cube connects or disconnects and why, each attempt's outcome and timing, each clip
saved or failed, the sync checks, the uploads' progress, the settings changed and the errors it
meets, each with the device's label, never a MAC address, an email, a video or a user agent. The
owner's round report reads it in place of the manual test checklists. Settings → Account →
Diagnostics, on by default, turns it off; nothing is kept while signed out either way, and a device
writes at most 12,000 events a day.

**The policies**, in Settings → Uploads: Upload sessions turns the uploads off; Wi-Fi only, on a
phone whose browser tells Wi-Fi from mobile data (on by default there), waits for Wi-Fi; Keep local
copies, on by default on a laptop and off on a phone, keeps the clips on the device once they are
uploaded: off, an attempt's clips are deleted from it once all its files are uploaded (its
`attempt.json` and frame times stay, and the clip says "in the cloud"). In any case, once the
browser's storage is 70% full, the oldest uploaded clips are deleted until it is under 60%. Each
account may have 40 GB and 8,000 files signed per UTC day (since 2026-10-15; 15 GB and 3,000
before), every signature counted: about 1,300 attempts of one camera with their clips and gyro files
(six files each: `attempt.json`, two MP4s, two frames files and `gyro.json`), 800 with a paired
phone's clips too (ten files each), about 420 with two cameras of the laptop and two phones
(eighteen files each, 19 with `session.json`, about 85 MB); past it, the uploads wait for the next
UTC day, and the panel says until when.

**Whose cloud.** The account, the index and the bucket are the owner's: the Firebase project
`cubetrace-cacd9` (Authentication with Google, Firestore in `nam5`, the Cloud Functions in
`us-central1`) and the bucket `cubetrace-data` (Google Cloud Storage, `us-central1`), which is
private and which only the functions' URLs write to. Each account reads and writes only its own
documents (the Firestore rules, [`docs/DATA-MODEL.md`](docs/DATA-MODEL.md) §10), and its uploads go
into its own folder of the bucket alone. Anyone can sign in, but until phase 7 of the
[plan](docs/PLAN.md) brings a consent flow and a way to delete one's data, the cloud is meant for
the owner's own devices.

**Costs.** The project runs on a Google Cloud free trial whose credit pays, until 2026-12-27,
Firestore, the functions, the bucket's storage and its egress: one solver's camera makes roughly 100
to 130 GB a month, a few dollars of storage (the bucket held 54 GB on 2026-10-15, after 13 days of
one to two cameras; the desk rig's four make about 85 MB an attempt), and downloading the dataset to
the training machine costs about US$ 0.12 per GiB; `docs/USER-ACTIONS.md` has the cost per month and
a lifecycle rule that halves it for the clips older than 30 days. Before the trial ends, the owner chooses between Cloud Storage, paid,
and Cloudflare R2, without egress fees, which the functions support by configuration
(`BUCKET_PROVIDER`, [`functions/README.md`](functions/README.md)). Without a choice, the functions
and the bucket stop with the trial: the uploads wait, and the app goes on recording on the device.

## Screenshots

Demo mode at real-time speed, taken with Playwright from a production build served as GitHub Pages
serves it, with Chrome's test camera standing in for a real one. The timer on a laptop after two
solves: the next scramble and its picture, the last time with the camera's picture beside it, the
CFOP breakdown and the solve list.

![The Timer page on a laptop: a scramble with its picture at the top left, under it the time 14.99 with "#2 · Saved · Attempt 3" and, beside it, the camera's picture (Chrome's green test pattern) with its frame rate, sharpness, recording and storage under it; on the right the CFOP breakdown of the last solve and of the session average, and the solve list with its statistics and "2 solves in this session · See all"](docs/screenshots/timer-laptop.png)

The same on a phone in portrait, 390 px wide, the camera's picture at the top with the scramble over
it, and the connect dialog in Chrome without the MAC address flag, once the cube is chosen:

<p>
  <img src="docs/screenshots/timer-phone.png" width="260" alt="The Timer page on a phone: at the top, the camera's picture (Chrome's green test pattern) as wide as the screen, with its frame rate, sharpness, recording and storage over its top left corner and the next scramble over its lower part on a dark strip; under it the time 14.98 with “#2 · Saved · Attempt 3”, the line of the sync check and the start of the breakdown, in one screen">
  <img src="docs/screenshots/connect-dialog.png" width="400" alt="The connect dialog asking for the cube's MAC address, with an address typed, Connect and Cancel, and under it, unfolded, the flag that lets Chrome read the address: its address with a Copy button and the three steps to enable it">
</p>

The Sessions page, with Export and Delete for each session:

![The Sessions page: two sessions with their date, device label, cube, number of attempts and mean, each with Export and Delete buttons](docs/screenshots/sessions.png)

A session's page, opened from "See all" under the Timer's solves or from its date on the Sessions
page: its facts and statistics, the storage its clips take, and every attempt with its clip badge:

![A session's page: its date, marked current, its device (office laptop), cube (Fake cube), camera (laptop, fake_device_0) and clips (6 clips, 14.7 MB), its statistics (3 attempts, no DNF, mean 18.62, best 14.99; ao5, ao12 and ao100 not yet), Export and Delete, and its three solves, newest first, each with its time, its phases as a bar and a badge such as "2 clips, 4.3 MB"](docs/screenshots/session-page.png)

## Development

Requirements: Node.js 22.22.3 or a later 22.x release (the Angular CLI's minimum; `engines` also
accepts 24.15 and later) with npm 10. Run the commands from the repository root.

| Command | What it does |
|---|---|
| `npm ci` | install everything (npm workspaces: `apps/*`, `packages/*`, `functions`) |
| `npm start` | dev server on http://localhost:4200 (`ng serve`) |
| `npm run build` | production build into `apps/web/dist/web/browser` (`ng build`) |
| `npm test` | package tests (Vitest), then the app's tests (`ng test`, single run, jsdom) |
| `npm run test:rules` | the Firestore rules' tests against the Firestore emulator (needs Java 21; the Firebase CLI comes through npx) |
| `npm run test:functions` | builds the Cloud Functions, then runs their tests against the Firestore emulator (needs Java 21) |
| `npm run test:watch` | package tests in watch mode; for the app, `npm run test -w @cubetrace/web` |
| `npm run e2e` | Playwright end-to-end tests in Chromium (starts `ng serve` on port 4200 and a production build on port 4300, unless servers already run there) |
| `npm run e2e:cloud` | the end-to-end tests' cloud project: the app's own Firebase SDK against the Auth, Firestore and Functions emulators, the uploads into a bucket on this machine (needs Java 21; builds the functions, starts the emulators, then `ng serve` and the bucket on port 4600) |
| `npm run lint` | type-check, `eslint .`, then `ng lint` for the app |
| `npm run format` / `npm run format:check` | Prettier write / check |

`npm run e2e` needs the Chromium build that Playwright 1.56.1 drives. On a new machine, install it
once with `npx playwright install chromium`. The versions and the reasons behind the setup are in
[`docs/TOOLCHAIN.md`](docs/TOOLCHAIN.md); the rules for contributors, human or agent, are in
[`CLAUDE.md`](CLAUDE.md).

Every push to `main` builds the app with `--base-href /cubetrace/` and publishes it to GitHub Pages
(`.github/workflows/pages.yml`), and deploys the Firestore rules and the Cloud Functions when it
changes them (`.github/workflows/firebase.yml`). Pull requests and pushes run
`.github/workflows/ci.yml`: lint, format check, tests, the rules' and the functions' tests, build,
the end-to-end tests and their cloud project against the emulators.

## Repository layout

```
apps/web/          the Angular app (standalone components, signals, SCSS, PWA); Playwright tests in apps/web/e2e/
packages/core/     @cubetrace/core: notation, cube simulator, scrambles, CFOP phases, attempt state machine, records, statistics, JSON Schemas
packages/gan/      @cubetrace/gan: GAN Bluetooth driver wrapper, Bluetooth support check, fake cube
packages/storage/  @cubetrace/storage: the session store over the origin private file system
packages/upload/   @cubetrace/upload: the upload queue (phase 3): the attempts' files into the bucket through
                   signed URLs, retried and resumed, its state in uploads.json
packages/rtc/      @cubetrace/rtc: the connection to a remote camera (phase 4): the data channel's protocol, the
                   file transfer, the clock sync's pings, the pairing token, the signaling over Firestore
packages/capture/  @cubetrace/capture: the camera and the recording
  src/camera.ts, sharpness.ts, framing.ts   constraints, manual controls, snapshots; the sharpness meter; the framing rectangle
  src/pipeline.ts, protocol.ts              startCapture(): the window's side of the capture, and its messages to the workers
  src/capture-worker.ts, ring-buffer.ts, cut.ts   the capture worker: the encoders, the last 90 s in memory, the cuts
  src/clip-worker.ts, mux.ts, clip-writer.ts      the clip worker: MP4 muxing with mediabunny, the files written into OPFS
  src/motion.ts, clapperboard.ts            the sync check: the motion in the framing rectangle, and the lag it gives
  src/latency.ts, motion-lag.ts             the capture latency of each frame, and a solve's lag from its own moves (T5.3)
firebase/          the Firestore rules and their tests (firebase.json and .firebaserc at the root: the project cubetrace-cacd9)
functions/         the Cloud Functions: signUpload and confirmUpload, the signed uploads into the bucket (functions/README.md)
android/           the native Android camera app (phase 6), in Kotlin: capture at 120 fps, sign-in, pairing (android/README.md)
bucket/            the bucket's CORS policies, for Google Cloud Storage and Cloudflare R2, and how to set the bucket up
fixtures/          real solves, cube identities, the round 1 exports (hardware/) and a second of encoded video (media/): the tests' reference data (read-only)
docs/              plan, architecture, data model, toolchain, manual tests, devices, owner's actions, changelog, screenshots
```

The packages are plain TypeScript, tested in Node, and never import Angular.

## Documentation

- [`CLAUDE.md`](CLAUDE.md): rules for everyone working in the repository
- [`docs/PLAN.md`](docs/PLAN.md): phases, tasks and acceptance criteria
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md): modules and their contracts
- [`docs/DATA-MODEL.md`](docs/DATA-MODEL.md): the JSON the app produces
- [`docs/RTC.md`](docs/RTC.md): the remote cameras' connection: the protocol, the transfer, the clock
  sync, the signaling and the failure modes
- [`docs/DIAGNOSTICS.md`](docs/DIAGNOSTICS.md): the app's events in the account, and the round report
  that reads the manual checklists from them
- [`docs/TOOLCHAIN.md`](docs/TOOLCHAIN.md): versions, commands and toolchain decisions
- [`docs/MANUAL-TESTS.md`](docs/MANUAL-TESTS.md): checks that need a real cube or phone
- [`docs/DEVICES.md`](docs/DEVICES.md): what the owner's devices and their cameras can do, measured
- [`docs/USER-ACTIONS.md`](docs/USER-ACTIONS.md): things only the owner can do
- [`docs/CHANGELOG.md`](docs/CHANGELOG.md): what each version changed

## Data

- **Records.** An attempt is an `attempt.json`: its scramble and the scrambled state, its events
  (scramble shown, started and done, pickup, solve start and end), every move with its host and cube
  time, the result, the eight CFOP phases and its clips. A session is a `session.json`: the device,
  the cube, the cameras, the settings, the clock fits, and a summary. Both are specified in
  [`docs/DATA-MODEL.md`](docs/DATA-MODEL.md) (schema version 2) and as JSON Schemas (draft 2020-12)
  in [`packages/core/schema/`](packages/core/schema/), which the tests check records against.
- **Schema 2** (0.2.0). Every `attempt.json` has `clock`, the fit of the host time on the cube time
  over its own moves, which places each move on the device's clock without the Bluetooth jitter (the
  cube's clock runs about 0.7% slow while it is turned, so one fit per session drifts across the
  pauses), and `video[]`, its clips: camera and segment, the MP4 file and its size, the codecs, the
  frame size, the framing rectangle (`crop`), the number of frames, the host time of the first one,
  the frames file and the camera's lag from the sync check (`syncResidualMs`). `session.json` lists
  the cameras (`cameras`: label, facing, the browser's settings, capabilities and constraints, the
  framing) and their sync checks (`clock.cameras`). Each clip's `<camera>.<segment>.frames.json`
  gives the host time of its first frame (`t0HostMs`) and the interval before each of the others
  (`dtMs`, from the frames' own timestamps), and its keyframes. Later versions added optional fields
  only: the cube's whole record (0.4.0, T3.7: a `gyro.json` per attempt, each move's counter, the
  resyncs, the battery, the build in every file) and a paired phone's camera (0.4.0, phase 4: its
  entry with `remote`, its clock sync in `clock.cameras[label].remote`, and in its clips' frames
  files the phone's own time, `t0RemoteMs`, with the clock estimate, `remote`), and each clip's
  capture latency and a solve clip's lag from its own moves (0.5.0, T5.3: `captureLatencyMs`,
  `encodeLatencyMs`, `motionPeakMs`, `motionSpreadMs`, `motionLagMs`, anchored by a sync check's
  `motionPeakAtCheckMs` and `captureLatencyAtCheckMs`) and a phone's model (0.5.0, T5.6:
  `remote.model`). Records of version 1
  (written by 0.1.0) are read as version 2 and never rewritten; [`docs/DATA-MODEL.md`](docs/DATA-MODEL.md)
  has every field.
- **Fixtures.** `fixtures/solves.json` holds 300 real solves from the owner's Cubeast export: the
  scramble, the scrambled state, the raw move stream on the cube's clock, and Cubeast's results and
  phase times. `fixtures/identities.json` holds reference cube states for the simulator's tests. A
  private script generated both; they are read-only. The tests compare against them, and demo mode
  replays the first 30 solves.

## Licence

MIT ([`LICENSE`](LICENSE)), copyright 2026 shermam. The app bundles cubing.js (MPL-2.0 or
GPL-3.0-or-later), the owner's fork of gan-web-bluetooth (MIT), mediabunny (MPL-2.0), Angular (MIT),
RxJS (Apache-2.0) and the Firebase JavaScript SDK (Apache-2.0), each under its own licence.
