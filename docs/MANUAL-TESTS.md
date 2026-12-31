# Manual tests (real hardware)

Agents cannot run these; the owner does, after the coordinator asks. Each task that adds a
hardware path appends its checklist here. Record the date, the device, the browser version
and the result next to each item.

**Since T3.9, the rounds are read from the diagnostics events** (`docs/DIAGNOSTICS.md`): signed
in, the app records what the items below ask to write down (the build, the cube and how its address
came, each attempt's outcome and clips, the sync checks, the uploads, the errors), and the
coordinator's round report (`npm run round-report`) ticks the items from them, with the facts. The
owner only solves as usual, signed in on both devices with the camera on, and looks at the items
whose "Still needs eyes" column in `docs/DIAGNOSTICS.md` names something (the layout, the colours,
the controls, the sound), writing those down as before; everything else needs no notes, no console
lines and no screenshots.

## Round 1 (v0.1.0)

The first release's round (`docs/PLAN.md`, T1.10): the T1.5, T1.6 and T1.7 sections below, on
https://shermam.github.io/cubetrace/, on one laptop (Chrome, macOS or Windows) and on the
ThinkPhone (Chrome for Android), with both cubes. The coordinator tags `v0.1.0` after it.

1. Before starting, fill in one row of the table per device and cube. Chrome's version is the first
   line of `chrome://version`; the cube's strings are in the connect dialog once it is connected
   (Model, Hardware, Firmware); the app's version and commit are in the page footer.
2. Tick an item below when it passes on every row. When it fails or does something unexpected on
   a row, write the row (such as "ThinkPhone, 356 i3") and what happened next to it.
3. Every failure becomes a GitHub issue with the row's device, Chrome version and cube, the steps,
   what happened and what was expected (a screenshot, or the move log, when it shows it).
4. At the end, export each device's session (Sessions → Export) and attach the files to one issue.
   Attach them rather than paste them: an export takes about 16 kB per attempt, and an issue holds
   65,536 characters (zip the files if GitHub refuses `.json`).

| Date | Device, OS | Chrome | Cube: model, hardware, firmware | App (footer) | Result |
|---|---|---|---|---|---|
| 2026-09-27 | MacBook Pro 2021, macOS 26.6.2 | 153.0.8010.53 | GAN 12 ui FreePlay: `uiFp 138`, 0.5, 8.62 | 0.1.0 · ec373da | no issue found; 12 solves; export in issue #19 and `fixtures/hardware/` |
| 2026-09-27 | MacBook Pro 2021, macOS 26.6.2 | 153.0.8010.53 | GAN 356 i3: `GANi3I1w`, 0.1, 7.76 | 0.1.0 · 21c7bca | connects and times as expected; 5 solves with clips; export in issue #32 and `fixtures/hardware/`; one issue reported separately |
| 2026-09-27 | ThinkPhone, Android 16 | 155.0.8059.16 | GAN 12 ui FreePlay: `uiFp 138`, 0.5, 8.62 | 0.1.0 · 25d22c7 | no issue found; 3 solves; MAC typed once (flag off); export in issue #20 and `fixtures/hardware/` |
| | ThinkPhone, Android: | | GAN 356 i3: | | pending (the cube was flat) |

## Round 2 (v0.2.0)

The second release's round (`docs/PLAN.md`, T2.6): the device's own camera, on
https://shermam.github.io/cubetrace/ once its footer reads `cubetrace 0.2.0 · <commit>`, on the
MacBook Pro 2021 (Chrome, its FaceTime camera) and on the ThinkPhone (Chrome for Android: the front
camera, the phone on its stand as the owner solves, then the rear camera), with the GAN 12 ui
FreePlay (and the GAN 356 i3, once charged, for its rows of Round 1). The coordinator asks the owner
to create the `v0.2.0` release from GitHub after it.

1. Before starting, fill in one row of the table per device and camera. Chrome's version is the
   first line of `chrome://version`; the cube's strings are in its details (click the cube pill once
   it is connected); the camera is the one chosen in Camera settings; the app's version and commit
   are in the page footer.
2. Go through the sections below in this order: **T2.1** (camera panel), **T2.4** (recording),
   **T2.10** (video quality), **T2.5** (sync check), **T2.7** (layout), **T2.13** (the phone's
   scramble over the picture), **T2.9** (a long scramble, a reconnection, the sound), **T2.12** (the
   microphone), then **T2.3** (clips, in the capture lab). Since T2.7, the "Camera section" of the
   T2.1 and T2.4 items is Camera settings, a disclosure below the Cube section, and the framing
   rectangle is moved after Framing → Edit. Tick an item when it passes on every row. When it fails
   or does something unexpected on a row, write the row (such as "ThinkPhone, rear") and what
   happened next to it.
3. Every failure becomes a GitHub issue with the row's device, Chrome version, camera and cube, the
   steps, what happened and what was expected (a screenshot, or the console line, when it shows it).
   The known limitations below are expected: report one only if it behaves otherwise than said.
4. At the end, attach to one issue (zip the files if GitHub refuses them):
   - one session export per device, of a session recorded with the camera on (Sessions → Export, or
     Export on the session's page): the records, with the clips' `video` entries and the sync
     check's `clock.cameras`;
   - the clips of one attempt per device: its clip badge, then Download (both MP4s, both frames files
     and `attempt.json`);
   - every console line that starts with `cubetrace:` (Ctrl+Shift+J, or ⌥⌘J on a Mac; for the phone,
     `chrome://inspect` on the laptop, as in T1.5): `cubetrace: clip failed: …` for a clip that
     could not be saved, `cubetrace: the cube disconnected …` for a disconnection, `cubetrace: sync
     check …` for every sync check that ended (since T2.8); and, for a sync check that fails, the
     file its "Download check data" saves (`cubetrace-sync-check-<time>.json`);
   - screenshots of the Timer page during a session with the camera on: on the MacBook at the size
     Chrome's window opens with, and on the phone in portrait, in Chrome and in the installed app.
5. Write into `docs/DEVICES.md`, "Manual round 2", or paste into the round's issue for the
   coordinator: per camera, the frame rate measured (Camera settings, Measured) and the sharpness
   with the cube in its rectangle, in focus, moving and covered, with the threshold that would
   separate them; per camera, the sync check's lag and spread, twice (its "Camera lag" table); after
   20 minutes of solves with the camera on, the phone on its stand, how warm it got, how much battery
   it used, the frames dropped (Camera settings, Recording) and how much the storage meter went up;
   the sizes of one attempt's clips per camera (scramble and solve, in MB) and the codecs Chrome
   chose; the capture lab's `clock` values of its "VideoFrame.timestamp" section; and each device's
   `cameras[].microphone` from its export (the "Audio" table).

| Date | Device, OS | Chrome | Cube: model, hardware, firmware | Camera | App (footer) | Result |
|---|---|---|---|---|---|---|
| | MacBook Pro 2021, macOS: | | GAN 12 ui FreePlay: | FaceTime HD | | |
| | ThinkPhone, Android: | | GAN 12 ui FreePlay: | front | | |
| | ThinkPhone, Android: | | GAN 12 ui FreePlay: | rear | | |

**Known limitations** (from the phase 2 pull requests), not to be reported as surprises:

- H.264 and AAC are untested in CI: Playwright's Chromium has neither encoder, so every automated
  test records VP9 and Opus, and the round's clips are the first H.264 ones. The codecs are in Camera
  settings (Recording, "Codecs") and in each clip's `video` entry. Where Chrome has no AAC encoder the
  sound is Opus, which is fine: write it down.
- The sync check waits for a clean attempt start: it is due by itself only before a scramble's first
  turn, with a cube connected and the camera recording, once per session and camera, so a camera
  turned on mid-scramble or mid-solve gets its check at the next attempt. It matches single turns
  only: a turn with another move less than half a second before or after it does not count, so pause
  about a second after each turn. With the whole frame as the framing rectangle (or most of it) it
  asks first for a rectangle around the cube (T2.8).
- The first scramble after the camera is turned on needs 2 s of recording before its first turn: a
  scramble begun sooner gets a clip that begins late, marked "· late" on its badge (since T2.9; it
  used to be lost), which a T2.4 item uses on purpose.
- Demo mode needs the network: its solves are downloaded when a demo starts.
- A clip begins at the keyframe at or before its margin: 2 to 3 s before the scramble's first turn,
  3 to 4 s before the solve's.
- The sharpness threshold, 20, was set on Chrome's test camera only; this round sets it per camera.
- ~~The clip viewer places each move at the time its Bluetooth packet arrived, without the camera's
  lag: the highlighted move can lead the picture by the sync check's X ms.~~ Since T3.8 the viewer
  applies the clip's `syncResidualMs`: a move is highlighted, and the 3D cube turns, when the picture
  shows it.
- From 95% of the storage quota the camera stops recording while the timer goes on. Exporting frees
  nothing (the export is the JSON records only): delete sessions, after downloading the clips to
  keep.
- Turning the phone while it records restarts the recording at the new frame size: the attempt under
  way can lose its clips. So does a change of Video quality, Record audio or Microphone: change them
  between attempts.

## Round 3 (v0.3.0)

The third release's round (`docs/PLAN.md`, T3.5): the cloud, two devices and one dataset, on
https://shermam.github.io/cubetrace/ once its footer reads `cubetrace 0.3.0 · <commit>`, on the
MacBook Pro 2021 (Chrome, its FaceTime camera, and the Logitech C930e for T2.14) and on the
ThinkPhone (the installed app, its front camera; a Chrome tab where an item says so), both signed in
with the same Google account, with the GAN 12 ui FreePlay. Before it, the coordinator makes sure
that `main`'s rules, indexes and functions are deployed and the bucket `cubetrace-data` is set up
(done on 2026-10-01, `docs/USER-ACTIONS.md`, phase 3), and runs the T3.2 check; after it, the
coordinator asks the owner to create the `v0.3.0` release from GitHub.

1. Before starting, fill in one row of the table per device. Chrome's version is the first line of
   `chrome://version`; the cube's strings are in its details (click the cube pill once it is
   connected); the app's version and commit are in the page footer.
2. Go through the sections below in this order, on both devices unless an item names one: **T3.0**
   (the account; on the ThinkPhone, do the first item of **T3.4** before signing in), **T3.4** (the
   cubes' MAC addresses), **T3.1** (the session index), **T3.3** (uploads), then **T2.14** (two
   cameras in one session, on the MacBook). The round as a whole, which those sections detail:
   - Sign in on the MacBook (a popup) and on the ThinkPhone, in the installed app, where the popup
     opens as a Custom Tab over the app and closes itself when Google is done (T3.6, after issue
     #50): write down whether the app comes back signed in. If it says instead that Google's window
     did not finish, sign in from a Chrome tab at the same address and open the installed app again,
     which is then signed in too; report the Custom Tab that did not come back.
   - The cube's MAC address typed on the phone in round 1 is in the MacBook's Settings → Cube MAC
     addresses, which says "Synced with your account"; with the flag off on the MacBook, the cube
     connects without asking for it.
   - Two attempts on each device with the camera on and the real cube (a demo session never leaves
     the device): once each attempt's clips are saved, the header shows ↑ with the attempts to
     upload, then nothing.
   - One merged Sessions list on both devices: its own sessions "both", the other device's "cloud"
     (opening read-only), the device filter with both labels; Sessions → Uploads, the queue's panel,
     says "Up to date: every attempt of this device is uploaded." and lists the attempts uploaded
     last.
   - The files in the bucket, under `users/<uid>/sessions/<session id>/`: each attempt's folder
     (`attempts/0001/`) with `attempt.json`, the two MP4s and their two frames files, and
     `session.json` beside `attempts/`. In Cloud Shell (the Google Cloud console of
     `cubetrace-cacd9`, the terminal button at the top right): `gcloud storage ls -l -r
     gs://cubetrace-data/users/` lists them with their sizes, and `gcloud storage du -s
     gs://cubetrace-data/users/` totals them. From the training machine: `rclone ls
     cubetrace:cubetrace-data/users/` with a remote set up as below.
   - The QA view (Sessions → QA view) on each device: today's row for each device with its two
     attempts, the bytes uploaded, Pending 0 B, and "This device … last synced at" a time of today.
   - Settings → Uploads → Keep local copies off on the ThinkPhone: the clips of its uploaded
     attempts leave it (Settings → Storage goes down by their size), and their badges say "2 clips
     in the cloud".
   - The T2.14 check on the MacBook with both cameras: the export has `laptop` and `laptop-2`.
3. Tick an item when it passes on every row. When it fails or does something unexpected on a row,
   write the row and what happened next to it. Every failure becomes a GitHub issue with the row's
   device, Chrome version and network, the steps, what happened and what was expected (a screenshot,
   the panel's error, or the console's line, when it shows it). The known limitations below are
   expected.
4. At the end, attach to one issue (zip the files if GitHub refuses them): each device's session
   export (Sessions → Export); the bucket's listing (`gcloud storage ls -l -r …` or `rclone ls …`);
   every console line that starts with `cubetrace:` (Ctrl+Shift+J, or ⌥⌘J on a Mac; for the phone,
   `chrome://inspect` on the MacBook); and, on each device, screenshots of the Sessions page with
   its badges and the queue's panel, and of the QA view.
5. Write into `docs/DEVICES.md`, "Manual round 3", or paste into the round's issue for the
   coordinator, per device and network (the MacBook on Wi-Fi; the ThinkPhone on Wi-Fi, and on mobile
   data with Wi-Fi only off): the upload speed seen (DevTools → Network, or `chrome://inspect` for
   the phone: a solve clip's PUT, its size over its time), the bytes per attempt (one attempt's five
   files in the bucket's listing), and the time to confirm (in the Firebase console, Firestore
   Database → `sessions/<id>/attempts/0001`: the latest `doneMs` of `upload.files` minus
   `events.solveEnd`, both in ms since 1970, on the server's clock and on the device's).

**rclone on the training machine.** rclone (https://rclone.org) reads the bucket as the owner's
Google account: `rclone config create cubetrace "google cloud storage" bucket_policy_only=true`
opens Google's page in the browser to allow it (on a machine without a browser, `rclone authorize
"google cloud storage"` on another one prints the token to paste). Then `rclone ls
cubetrace:cubetrace-data/users/` lists every object with its size, `rclone size
cubetrace:cubetrace-data/users/` totals them, and `rclone copy cubetrace:cubetrace-data/users/
<folder>` downloads them: about US$ 0.12 per GiB of egress, paid by the trial's credit until
2026-12-27 (`docs/USER-ACTIONS.md`).

| Date | Device, OS | Chrome | Cube: model, hardware, firmware | Camera | App (footer) | Result |
|---|---|---|---|---|---|---|
| | MacBook Pro 2021, macOS: | | GAN 12 ui FreePlay: | FaceTime HD; Logitech C930e | | |
| | ThinkPhone, Android: | | GAN 12 ui FreePlay: | front | | |

**Known limitations** (from the phase 3 pull requests), not to be reported as surprises:

- The installed app on Android signs in with the same popup as a Chrome tab, opened as a Custom Tab
  over the app (T3.6: the redirect it used before never came back signed in on the ThinkPhone, issue
  #50). A Custom Tab that does not come back signed in is the thing to report; meanwhile a sign-in
  from a Chrome tab at the app's address signs the installed app in too (`docs/ARCHITECTURE.md`,
  "Account").
- An attempt uploads once its clips are saved, a second or two after it ends; `session.json` goes
  again about two minutes after the session's last change, not with every attempt; with a phone paired,
  whose clock sync changes it every minute, about two minutes after the phone left (keep the page open), or
  at the next start.
- The day's quota, per account and UTC day: 15 GB and 3,000 files signed (6 GB and 1,200 before 2026-10-03), every signature counted. An
  attempt with its clips and its gyro file is six files (T3.7), so at most 500 attempts a day upload
  (300 with a paired phone's clips too, ten files each; fewer with `session.json`); past it, the
  uploads wait until 00:00 UTC (21:00 in Brasília), and the panel says until when.
- Only one tab uploads at a time (a Web Lock); another tab's attempts go at the queue's next look at
  the device's sessions, within 10 minutes, or at the next start.
- The QA view's "last synced" is this device's; another device's is not stored.
- Wi-Fi only is shown only where Chrome tells Wi-Fi from mobile data (the phone): a laptop uploads
  on any network.
- A session of the other device opens read-only, without its clips and moves, which are on that
  device and in the bucket.
- Demo sessions never leave the device, and the cubes' MAC addresses are the account's, never the
  dataset's: no export, upload or document of the index holds one.

## T1.5 — cube connection

In a current Chrome (the driver needs the Observable API). Connecting takes one click (T1.12):
"Connect a cube" on the Timer page, or the cube pill in the header ("Connect cube", or "Reconnect"
once a cube has been connected), opens Chrome's list of Bluetooth devices at once; choosing the cube
there connects it, and the page stays as it was, with the pill showing the cube. While it connects,
the button says "Connecting…" next to a Cancel. The app's dialog opens by itself only when the
driver asks for the cube's MAC address, which it does when Chrome cannot read it: without the flag
`chrome://flags/#enable-web-bluetooth-new-permissions-backend` (`docs/TOOLCHAIN.md`, "GAN driver"),
whose address and steps, with a Copy button, are folded under the prompt ("Let Chrome read the
address by itself"). A failure is written under the button, with a Details link to the dialog, and
in the pill's tooltip, whose dot turns red. Clicking the pill of a connected cube opens its details
(model, hardware, firmware, battery, gyroscope) and Disconnect. The moves are read in the Timer
page's Cube section (click "Cube", under the solve list, to open it), whose move log lists the last
20 moves, newest first: the move, its cube ms, the gap to the move before on the cube's clock
("Gap") and on this device's clock ("Host"), and ■ on the last move of each Bluetooth packet.

- [ ] Connect the GAN 12 ui FreePlay on a laptop (Chrome, macOS or Windows) with the flag on:
  one click on "Connect a cube" opens the picker, which lists the cube; choose it: no MAC address
  is asked for, no dialog opens, and the pill shows the model and the battery within 5 s (click it
  for the firmware). Write down the model string the cube reports.
- [ ] Same with the flag off: after the picker, the dialog asks for the MAC address, with the flag
  folded under it; typing it connects and closes the dialog (`AB:12:CD:34:EF:56`,
  `ab-12-cd-34-ef-56` and `ab12cd34ef56` are all accepted). A wrong address fails within 5 s with a
  message under the button that names the address. With "Remember it for this cube" on, the next
  connection does not ask (Settings → Cube MAC addresses lists it). Cancel on the prompt closes the
  dialog, and the message under the button says that no address was given.
- [ ] Close Chrome's picker without choosing: "No cube was chosen…" appears under the button, and no
  dialog opens; Details opens it with the message, the Bluetooth hint (and the flag's steps when the
  flag is off), Connect cube and Demo cube.
- [ ] Same on the ThinkPhone (Chrome for Android).
- [ ] Same with the GAN 356 i3.
- [ ] Scramble the cube, then connect: the state shown right after connecting is the cube's.
- [ ] Turn faces slowly and fast: every move appears in the move log in order, with
  `cubeMs` increasing; slices appear as two moves a few ms apart (Gap). In fast bursts, moves that
  arrived in one Bluetooth packet share `hostMs` (Host 0) and only the last has `packetLast` (■).
- [ ] Walk away 30 s, turn: the connection is still alive (or reconnects and says so).
- [ ] Turn the cube off and on: the pill says "Reconnect" (its tooltip gives the reason); one click
  on it opens the picker, and choosing the cube connects it again.
- [ ] Disconnect from the app (the pill, then Disconnect), then connect again without reloading the
  page.
- [ ] Mark as solved (T1.14). Disconnect the cube (the pill, then Disconnect), scramble it while it
  is disconnected, and connect it again: write down whether the net (the Cube section) matches the
  cube in your hands. Solve the cube in your hands, then click "Mark as solved" (in the Cube section,
  or in the pill's details): the net shows solved at once, the attempt on screen begins again with
  the same scramble and number, and nothing is added to the solve list; scrambling as shown arms it
  as usual, and its solve is recorded. Then turn one face and back: the move log shows exactly those
  two moves and the net follows them (no stray moves after the reset). (Without a cube:
  `/?demo=0&speed=0.25`, open the Cube section and click it during the scramble: the demo cube stops,
  solved.)
- [ ] Idle disconnection (T1.14). Settings → Idle cube shows 5. Set it to 1, connect the cube and
  leave it still: after one minute the pill says "Reconnect", and its tooltip and the Timer page,
  under the button, say "Disconnected after 1 minute without a turn, to save the cube's battery."
  One click on Reconnect connects it again. Turning a face now and then keeps it connected. In a
  background tab the disconnection can come up to a minute late: Chrome throttles the timers of
  hidden tabs, which is fine. Set it back to 5 (0 never disconnects).
- [ ] Disconnect diagnostics (T1.14). With Settings → Idle cube at 0, connect the cube, switch to
  another tab or app and leave the cube untouched for 10 minutes, then come back. Write down whether
  the cube was still connected. If it was not, the reason under Reconnect (and in the pill's
  tooltip) says how long the cube had gone without a turn and whether this tab was in the
  background. Open Chrome's console (Ctrl+Shift+J, or ⌥⌘J on a Mac; for the phone, chrome://inspect
  on a laptop, with the phone plugged in over USB and USB debugging on) and paste into the issue the
  line that starts with `cubetrace: the cube disconnected`, with the reason shown. It looks like this
  (the times in ms; `hiddenMs` is how long the tab had been hidden, `null` if it was visible):

  ```
  cubetrace: the cube disconnected {"reason":"The Bluetooth connection was closed.","idleMs":372104,"visibilityState":"hidden","hiddenMs":311875,"connectedMs":905233,"battery":83,"model":"GAN12ui"}
  ```

  Do the same whenever the cube disconnects by itself. If it was still connected, turn a face: the
  move log follows (back in the tab, the app asked the cube for its state).

## T1.6 — timer

On the Timer page, with a cube connected as in T1.5. The page shows the scramble (moves and picture)
with its progress, the time with the attempt's number (under a result, also that attempt's number
and whether its record is saved, such as "#3 · Saved"), the buttons Skip scramble (N), DNF (Esc),
Delete last (Delete) and New session, the CFOP breakdown, the solve list with its statistics, and
the Cube section. Sessions are kept in the browser's origin private file system (a warning under the
time says so when a browser has none).

- [ ] Connect the cube while it is scrambled: the page says "Solve the cube first"; solve it: attempt
  1 begins with the scramble on screen, and the picture matches it (white on top, green in front).
- [ ] Ten attempts in a row: each is armed exactly when the cube matches the scramble (the progress
  reads n / n, the status says Ready); the timer starts on the first turn and stops on solved; the
  time matches a stopwatch within 0.2 s; the next scramble is there at once.
- [ ] Mis-scramble on purpose (one wrong turn): the undo list shows the inverse move, greys it out
  when made and clears; the attempt arms afterwards, and its row in the solve list says Corrected.
  (Without a cube, `/?demo=0&speed=1&misscramble=5` shows the same with the demo cube.)
- [ ] Scramble colours (T1.13), as on Cubeast: each move of the scramble text gets a green box once
  made; a half turn (`R2`) gets a yellow box after its first quarter turn and turns green after the
  second, turned either way. A wrong turn puts a red box on the move where the cube left the
  scramble, with the undo list as above; undoing it removes the red. Once the scramble is complete
  every move is green until the first turn of the solve, then the text is plain. Nothing in the text
  shifts when a box appears. Write down whether the colours keep up with fast turning.
  (Without a cube: `/?demo=0&speed=1&misscramble=5`.)
- [ ] CFOP breakdown looks right for a solve you narrate (cross, four pairs, two-look OLL, PLL): the
  last solve's bar has its eight phases in order; hovering (or tapping) a segment gives its ms and
  moves; "Numbers" lists them next to the session average.
- [ ] Esc during a solve: the time and the row say DNF, and the next attempt begins when the cube is
  solved again. Delete right after a solve: the row goes, and the attempt on screen takes its number.
  N before the first turn: a new scramble, and nothing is recorded.
- [ ] Settings → 15-second inspection on: once armed, the time counts down from 15 (red at 0; no
  penalty is recorded). On the GAN 12 ui (it has a gyroscope), lift the cube once armed: the count
  starts again from the pickup (a turn of more than 15° from where the cube was when armed). Write
  down whether putting the cube down after the last scramble move already counts as the pickup.
- [ ] Settings → "Next scramble right after a solve" off: after a solve the time stays, and Next
  scramble (N) begins the next attempt.
- [ ] Turn the cube off in the middle of a solve: the time stops; turn it on and Reconnect: the same
  attempt goes on and ends when the cube is solved.
- [ ] Reload the page mid-session, then close the browser and open the app again: the solve list is
  still there and the next attempt has the next number (the session is read back from the origin
  private file system).
- [ ] Sessions page: the session is listed with its date, host label, cube model, attempts and mean.
  Export downloads `cubetrace-session-<id>.json` with `session` and `attempts`; it validates against
  `packages/core/schema/` (docs/DATA-MODEL.md §6 and §7). Delete asks first, then removes it.
- [ ] While a cube is connected during a session the header says "Screen on"; after the cube
  disconnects it says "Screen may sleep" again.

## T1.7 — PWA on the phone

On https://shermam.github.io/cubetrace/. The timer keeps the screen on by itself while a cube is
connected during a session (T1.6 section); the switch in Settings keeps it on at any time, which the
wake lock items below check.

- [ ] ThinkPhone (Chrome for Android): menu → Install app (or Add to Home screen). The home
  screen shows the cube icon and the name "cubetrace"; opened from there, the app has no address
  bar (standalone).
- [ ] Rotate the phone: the app follows (`orientation: "any"`) and no page scrolls sideways,
  in portrait or in landscape.
- [ ] Settings → Keep the screen on: the header says "Screen on"; leave the phone untouched
  longer than its screen timeout: the screen stays on. Switch to another app and back: still
  "Screen on" (the lock is requested again). Switch it off: "Screen may sleep", and the screen
  turns off after the timeout.
- [ ] Settings → Keep my data, in the installed app: the status becomes "Persistent" (Chrome
  grants it to installed apps). If it stays "Best effort", write down the Chrome version here.
- [ ] The footer shows `cubetrace <version> · <commit>` with the last commit on `main`. After a
  new deploy, the new commit appears from the second launch (the service worker updates in the
  background).
- [ ] Airplane mode, then open the app from the home screen: it opens, from the service
  worker's cache.
- [ ] Laptop (Chrome, macOS or Windows): the install button in the address bar installs it as a
  window; there is no banner about missing APIs.
- [ ] Firefox or Safari on any device: a banner names the missing APIs and says the app needs
  Chrome; the pages still render.

## T2.1 — camera panel

On https://shermam.github.io/cubetrace/, Timer page, the Camera section below the Cube section, on
the MacBook and on the ThinkPhone (both cameras). Next to each item, write the device, the camera,
Chrome's version and what the panel said (the Track and Measured lines, the sharpness numbers).

- [ ] MacBook, FaceTime camera: Turn on asks for the camera once; the picker shows "FaceTime HD
  Camera (…)"; the preview shows the laptop's view, not mirrored (this camera does not say which way
  it faces); Track "1920×1080 at 30 fps" and Measured about "30.0 fps, frames 1920×1080"; the
  controls say "This camera has no manual controls" (`docs/DEVICES.md`: no exposure, focus or white
  balance on it).
- [ ] ThinkPhone: the picker says "Front camera" and "Rear camera"; the front camera's preview is
  mirrored like a mirror, the rear camera's is not. Held upright, Measured says frames 1080×1920 and
  about 30 fps, whatever Track claims (60 fps on both cameras, `docs/DEVICES.md`).
- [ ] ThinkPhone, front and rear: Exposure (Mode, Time, ISO), Focus, White balance and Zoom appear;
  the rear camera also has Torch, which lights and goes off.
- [ ] Manual exposure on the phone: Exposure → Manual keeps the picture as it was; Time down to
  about 2 ms (1/500 s) darkens it, ISO up brightens it again. Turn the camera off and on, and reload:
  Manual and the same time come back. Reset to auto: the camera reopens, every control on Auto.
- [ ] Focus on the front camera (it lists only manual focus): Focus → Manual, move Distance, then
  Focus → Auto: the focus is automatic again (the panel reopens the camera for it when the camera
  does not go back by itself). Write down whether the preview blinked (it reopened).
- [ ] Settings → Frame rate "Exactly 60 fps", then the Timer page, on each camera, at 1920×1080 and
  at 1280×720: either Measured says about 60 fps (this camera has 60 fps: write it down) or the
  notice says it has no 60 fps mode and Measured says 30. Then back to "Best (asks for 60 fps)".
- [ ] Sharpness meter, with the cube held in the framing rectangle in the room's usual light: write
  down the number. Cover the lens: it drops near 0 and says soft. Turn a face fast: it drops while
  the cube moves. Point it at something sharp and well lit: good. From those numbers, is the
  threshold (Settings, 20 by default) between sharp and soft? Write down the value that would be.
- [ ] Framing rectangle: drag its inside, then a corner, with the mouse on the laptop and a finger on
  the phone; the page does not scroll while a finger drags the rectangle. Reload: the rectangle is
  where it was left, for that camera. On the phone, turn to landscape: the rectangle is the full
  frame there; back to portrait, the portrait rectangle is back.
- [ ] Camera on across reloads: on, reload: it opens again by itself with the section open; off,
  reload: it stays off. While it is on, the Sessions and Settings pages keep it on (the camera light
  stays on); Turn off turns it off.
- [ ] Permission: block the camera for the site (the camera icon in the address bar, or the site
  settings) and Turn on: the panel says the permission was denied and how to allow it. On the Mac,
  with Chrome denied the camera in System Settings → Privacy & Security → Camera, it names that
  setting instead.
- [ ] Another app holding the camera (a video call on the laptop): Turn on says the camera is in use
  by another app.

## T2.3 — clips

On https://shermam.github.io/cubetrace/capture-lab, on the MacBook's FaceTime camera and on both
ThinkPhone cameras (Playwright's Chromium in CI encodes VP9 and Opus only, so H.264 and AAC clips are
muxed nowhere else). Next to each item, write the device, the camera and Chrome's version.

- [ ] Start, wait 5 s, "Mux and save the last 3 s": the status says Saved with the number of frames;
  "Last clip" lists `lab.solve.frames.json` and `lab.solve.mp4`; the video plays the camera's
  picture with its sound, upright on the phone held upright; the line under it says the video
  element's duration and the frames file's, about the same. In the JSON, write down `codec` (H.264,
  `avc1.640028` or `avc1.4d0028`, expected on both devices) and `audio` (`mp4a.40.2` or `opus`).
- [ ] Cut length 30, wait 35 s, "Mux and save the last 30 s": write down the time it says it took
  and the MP4's size; the counters' dropped frames stay as they were.

## T2.4 — recording

On https://shermam.github.io/cubetrace/, Timer page, with the GAN 12 ui FreePlay, on the MacBook's
FaceTime camera and on the ThinkPhone's front camera (the phone on a stand, as the owner solves),
then once with the rear camera. Next to each item, write the device, the camera, Chrome's version
and the numbers asked for. The clips of CI's runs are VP9 and Opus; these are the first H.264 and AAC
clips of the timer.

- [ ] Camera on, cube connected: the Camera section's Recording part says "Recording: every attempt
  gets its clips" (REC next to its title, "recording" in the section's summary), with the frames in,
  encoded and dropped, the seconds in memory and the codecs (write them down: H.264 `avc1.…` and
  `mp4a.40.2` expected). Chrome asks once for the microphone; with Settings → Camera → Record audio
  off, it does not, and the codecs say "no audio".
- [ ] Three solves: each row of the solve list gets a badge "2 clips, … MB" about a second after the
  solve (write down the sizes of one: about 20 MB per attempt at 1080p30 and the Standard video
  quality, T2.10).
- [ ] The badge opens the viewer: the solve's clip plays (Space, or Play), upright, with sound; the
  moves on the right follow the picture (the one it shows is highlighted), and a click on a move goes
  to it. The Scramble button shows the scramble's clip, which plays too. Write down whether the highlighted move matches the cube in the picture
  within a frame or two (the clips' times come from the camera's frames; the moves' from Bluetooth).
- [ ] The scramble clip begins about 2 s (at most 3 s) before the first turn of the scramble, and
  ends about 1 s after its last turn; the solve clip begins about 3 s (at most 4 s) before the first
  turn of the solve and ends about 1 s after the cube is solved. Check it in the viewer: the first
  move's time in the list is the lead (2.xx s for the scramble, 3.xx s for the solve).
- [ ] Download in the viewer gives five files, six with `gyro.json` since T3.7: both MP4s, both frames files and attempt.json (Chrome
  may ask once to allow multiple downloads: Allow). The MP4s play in the system's player (QuickTime,
  VLC or the phone's gallery).
- [ ] A DNF (Esc) during a solve: its row gets both clips, the solve clip ending about 1 s after the
  Esc. A DNF right after the scramble (before the first turn of the solve): only the scramble clip.
- [ ] "Mark as solved" in the middle of a solve: no row, and in the attempt's folder no clip is left
  (the scramble clip saved for it is removed; with the camera still on, the restarted attempt gets
  its own clips).
- [ ] The Sessions page shows the storage meter ("… of … (…%)") and, on each session with clips, "N
  clips, … MB". The export is still one JSON file (the clips are downloaded per attempt).
- [ ] Twenty minutes of solves with the camera on, on the phone on its stand, plugged in: write down
  how warm it gets (touch: cool, warm, hot), whether Chrome or the phone slows down, the dropped
  frames in the Recording part at the end (0 expected), and how much the storage meter went up.
- [ ] A clip at the edge of the recording: with the camera on, turn it off right after a solve
  (within a second): the solve's clip is still saved (the clips waiting for their time are saved at
  once when recording stops). Then start the camera and a solve at once (the first scramble within
  2 s of Turn on): the scramble's clip is saved all the same, beginning late (T2.9): the Recording
  part says "Scramble clip of attempt N starts X s late: the buffer holds Y s" (with Dismiss), the
  badge says "· late", Chrome's console (on the phone, `chrome://inspect`) has one line
  `cubetrace: clip truncated: scramble of attempt N starts X s late (the buffer held Y s)`, and the
  session's export has that line in `notes`; the attempt itself is saved as usual.

## T2.9 — a long scramble, a reconnection, the sound

On https://shermam.github.io/cubetrace/, Timer page, with the camera on, on the MacBook (the GAN 356
i3, whose round found these, then the 12 ui). Next to each item, write the device, Chrome's version
and what the app said. Export the session at the end (Sessions → Export) and attach it.

- [ ] A long scramble: scramble with a 3-minute pause after its first few turns (put the cube down),
  then finish it and solve. Both clips are saved (the badge says "2 clips"): the scramble clip is
  the last minute of the scramble and a second after it (about 61 s, not the whole 3 minutes), with
  no "late" mark; no "A clip could not be saved…". In the export, the attempt has both `video`
  entries and `session.json`'s `notes` has no `clip failed` line for it.
- [ ] A solve after a reconnection: in Settings → Idle cube, disconnect the cube after 1 minute
  without a turn; scramble halfway, wait until the cube pill says "Reconnect", click it, finish the
  scramble and solve. In the export, that attempt's `clock` has `a` between 0.99 and 1.01 (the
  owner's cubes: about 1.001 for the i3, 1.007 for the 12 ui) and `samples` counts the moves after
  the reconnection only; `residualP95Ms` is tens of ms, not thousands. Set the idle disconnection
  back.
- [ ] The sound: the Recording part's Codecs line says the audio codec (`mp4a.40.2` or `opus`) or
  where the audio is ("no audio yet (waiting for the microphone)", "audio stopped", "no audio"): write
  it down. Play a clip in the viewer (Sound, under the picture, on `laptop`, as it is at first): it has
  sound, or the Recording part and the session's `notes` say why not (`notice: …`,
  `clip without audio: … : <reason>`): copy those lines into the round's issue. If a notice says the
  microphone sends no audio, check that no other app holds it and that it is not muted, then try
  again.

## T2.7 — layout

On https://shermam.github.io/cubetrace/, Timer page, with a cube connected and the camera on, on the
MacBook (Chrome at the size its window opens with, not full screen) and on the ThinkPhone (Chrome,
then the installed app). Since T2.7 the Camera section of the T2.1 and T2.4 items above is **Camera
settings**, a disclosure below the Cube section: the camera's picture is beside the time (on the
phone, at the top with the scramble over it since T2.13, or under the time with Scramble over the
picture off), and the framing rectangle is dragged after Framing → Edit. Next to each item, write
the device, Chrome's version and the window's size (`innerWidth` × `innerHeight` in the console, or
`chrome://inspect` on the phone).

- [ ] MacBook: the scramble (moves and picture), the time and the camera's preview are all in view
  together without scrolling, the preview beside the time, about 240 px high, and under it one line:
  the frame rate (about 30 fps), the sharpness (green when good, amber when soft), "recording" with
  a red dot during a session ("saving" for a moment after each scramble and solve), and storage in
  percent.
- [ ] ThinkPhone in portrait, in Chrome and in the installed app, with Settings → Timer → Scramble
  over the picture off (T2.13 has it on by default): scramble, time and preview (under the time, the
  width of the screen) in view together without scrolling, and nothing scrolls sideways. If the
  bottom of the preview is cut off in Chrome (with its address bar), write down by how much.
- [ ] The preview stays in view through a whole attempt, the page not moving: scrambling, armed,
  solving, and after the solve. It shows the framing rectangle; a front camera's preview is mirrored
  like a mirror.
- [ ] The sharpness number under the preview stays the same while a solve is under way (it is not
  measured then, so that no move of the solve waits for it) and changes again after it.
- [ ] Fifteen solves or more: the Timer page lists the last 12, newest first, with "N solves in this
  session · See all"; See all opens the session's page with all of them and the same ao12 as the
  Timer page (ao100 says "–" until the session has 100 attempts).
- [ ] The session's page: its date, device, cube, camera and clips with their size; a clip badge opens
  the viewer, which plays the clip and downloads the five files (six with `gyro.json`, T3.7). The same for an older session,
  opened from the Sessions page (its date is a link). Reload the page: the same. Export saves the
  session's JSON; Delete… then Delete removes it and goes back to the Sessions page.
- [ ] Camera settings: closed the first time, until the camera is on; then open by themselves. Closed
  by hand, they stay closed across a reload, and opened, open. The camera picker, Turn on and off,
  the resolution, the frame rate, Record audio, the exposure, focus, white balance, zoom and torch
  (the ThinkPhone), and the framing (Edit, Full frame) are all in them.

## T2.13 — the scramble over the picture (phone)

On https://shermam.github.io/cubetrace/, Timer page, on the ThinkPhone in portrait (Chrome, then the
installed app), the phone on its stand as the owner solves, with the GAN 12 ui FreePlay connected
and the front camera on, and Settings → Timer → Scramble over the picture (phone) on, as it is by
default. Next to the item, write Chrome's version, the window's size (`innerWidth` × `innerHeight`
through `chrome://inspect`) and anything hard to read.

- [ ] The camera's picture is at the top of the page, as wide as the screen (the upright frames
  between black bars), with the framing rectangle, its line (frame rate, sharpness, recording,
  storage) over its top left corner, and the scramble over its lower part on a dark strip; the time
  is right under it. Scramble and solve a few times while reading the scramble from the strip: the
  hands stay in view while reading the scramble, and the moves are easy to read over the picture
  (green once made, yellow half made, red where the cube left the scramble, and the undo moves when
  it does). Scroll down to the solves: the picture and the scramble stay at the top, the rest goes
  under them. Turn Scramble over the picture off: the preview is back under the time (the T2.7 item
  above); on again, the picture at the top. With the camera off, the scramble's card stays at the
  top as the page scrolls. If the strip hides the cube or the hands, write down where they were in
  the picture.

## T2.5 — sync check

On https://shermam.github.io/cubetrace/, Timer page, with the GAN 12 ui FreePlay, on the MacBook's
FaceTime camera and on the ThinkPhone's front camera (the phone on its stand), then its rear camera.
Next to each item, write the device, the camera, Chrome's version and the numbers asked for. The
check measures how far the camera's frames lag the cube (`docs/PLAN.md`, T2.5; since T2.8 it looks
for each turn's motion in the frames around it, inside the framing rectangle, and since T2.11 it
takes the middle of that motion): the lag goes into the session (`clock.cameras`) and into every
later clip of that camera (`syncResidualMs`), for the training pipeline to subtract. While it runs, and until the cube has been still for a few seconds
after it, the timer tracks no attempt, so its turns are in no record.

- [ ] The framing hint (T2.8): camera on with the framing rectangle as the whole frame (Camera
  settings → Framing → Full frame), cube connected and solved, a new session (Sessions → New
  session, or the day's first attempt): once the line under the camera's picture says "recording",
  "Sync check" appears under that line with "Draw the framing rectangle around the cube first
  (Camera settings → Framing → Edit): the check looks for motion inside it.", "Edit the framing",
  "Start anyway" and "Later", and the timer's scramble is still there to turn. "Edit the framing"
  opens Camera settings to the rectangle over the larger picture: draw it around the cube and the
  hands, as they are while turning (well under two thirds of the frame). The hint then says "The
  framing rectangle is set: start the check with the cube in it." Press Done, then Start.
- [ ] A check: after Start (or by itself, at a new session's start, once the camera has a rectangle
  around the cube), it says "Hold the cube still inside the rectangle. With one finger, flick one
  face; keep your other hand and the cube still; after a second, flick it back. Five times.", then
  "Hold still… wait a second before the first turn" for a second, then counts down the rest of 20 s
  for the first turn; the timer's status line says "Sync check: …" and the scramble waits. A turn
  made in that first second does not count (the panel goes on counting down for the first turn), so
  wait for the countdown. Hold the cube still, flick one face a quarter turn with one finger, the
  other hand and the cube still, wait about a second, flick it back, wait again, five times over: the
  panel counts "Turn 1 of 10 · 1 seen by the camera", and so on (the second number is the turns whose
  motion the camera saw). It never gives up in the middle: take a longer pause once and see that it
  waits. About a second after the tenth turn it says "Camera lags the cube by X ms (±Y)". Write down
  X and Y. The status line then says "Sync check over: the attempt begins once the cube is still":
  turn the face once more and back within two seconds and see that the timer keeps waiting; hold
  still, and the timer is back on the same scramble and attempt number (the cube solved again), with
  none of those turns in the scramble.
- [ ] The offset is stable: "Sync check" (the line under the picture), the same turns: it says "…;
  was X ms". The two offsets are within 25 ms of each other and both spreads under 83 ms (the limit
  at 30 fps: 50 ms plus a frame interval; 67 ms at 60 fps; the spread is that of the turns kept, the
  fifth farthest from the median left out). Write down both checks.
- [ ] A failure says why and offers Retry and "Download check data": 20 s without turning ("the cube
  did not move"); the turns with the lens covered ("no motion seen in the framing rectangle"); the
  turns made quickly, without pauses ("fewer than 4 matches …", which says why the turns it counts
  were not matched). Retry runs it again; Later ends it and hides it, and the line under the picture
  then says "this camera has no check in this session". After each, the timer is back on its
  scramble once the cube is solved and still (turn the face back if it is not). For every failure
  without a clear reason, press "Download check data" and attach the file
  (`cubetrace-sync-check-<time>.json`: the camera, the framing rectangle, how the frames were read,
  every frame's motion, the cube's moves and what the check saw around each turn) to an issue with
  the console's `cubetrace: sync check …` line. After a success the same data is behind the small
  "Download check data" link.
- [ ] "Sync check" is not offered once a scramble has begun, nor during the solve, nor without a
  cube: the reason is written beside it ("Before the scramble's first turn, or after the solve.",
  "After the solve.", "Once a cube is connected."). It is offered again at the next attempt, before
  the scramble's first turn.
- [ ] Three solves after a check, then Sessions → Export: in `session.json`,
  `clock.cameras.<camera>` has `offsetMs` (X), `rttMs` and `driftPpm` 0, `clapperboardResidualMs`
  (Y), `clapperboardSamples` (the turns kept: 8 of 10 matched, the two farthest from the median left
  out; fewer when a turn was not seen, at least 3) and the `samples` kept; the attempts recorded after the check have `syncResidualMs` X in their `video` entries,
  those recorded before it null. The attempt that was waiting for the check has none of its turns in
  `moves`, and `scrambleCorrected` false unless its own scramble went wrong. Paste the
  `clock.cameras` entry here.
- [ ] https://shermam.github.io/cubetrace/capture-lab, each camera: Start, connect the cube with the
  cube button at the top, Sync check. Before turning, wave a hand in front of the camera: the two
  bars ("Mean difference" and "Changed area") jump, and the line under them says the frames' pixel
  format (such as NV12) and "copied out (VideoFrame.copyTo)"; write both down. Then, after "Hold
  still…", the same turns (the lab watches the whole frame: keep the rest of the picture still). Write down the lag it says
  and "Measuring a frame took the capture worker … ms (95th percentile … ms)": the plan allows 2 ms
  per frame. When a check fails for no clear reason, "Download check data" and attach the file to an
  issue.
- [ ] Fill in the "Camera lag" table of `docs/DEVICES.md` from the numbers above (or paste them into
  the round's issue for the coordinator).

## T2.10 — video quality

On https://shermam.github.io/cubetrace/, Timer page, on the MacBook's FaceTime camera with the GAN 12
ui FreePlay. Next to the item, write Chrome's version and the numbers asked for. The first recordings
(`docs/DEVICES.md`) were at 8 Mbps, High since T2.10: 20–25 MB per solve clip.

- [ ] Standard quality, the default (Settings → Camera → Video quality says "Standard (4 Mbps, ≈ 20 MB
  per attempt)"): Camera settings' Recording part says the codecs at 4 Mbps ("avc1.640028 at 4 Mbps,
  mp4a.40.2" expected). After a solve, its "Last clip" line gives the solve clip's frames and size: a
  20 s solve clip (600 frames) is about 10 MB, half of the first recordings'; the row's badge ("2
  clips, … MB") about 20 MB for the attempt. Write down the frames and sizes of one attempt.

## T2.12 — the microphone

On https://shermam.github.io/cubetrace/, Timer page, with the camera on, on the ThinkPhone (the front
camera, the phone on its stand, where the cube's sounds were missing) and on the MacBook. Settings →
Camera → Microphone says Raw (the default). Next to the item, write the device, Chrome's version and
what Camera settings said.

- [ ] A clip's sound has the cube's clicks; the panel says mic raw: Camera settings' Recording part
  ends its Codecs line with "mic raw" ("mp4a.40.2, mic raw" or "opus, mic raw"), with no notice
  "The microphone is not raw: …" (if there is one, copy it: it names the processing the browser kept
  on). After a solve, play its clip in the viewer (Sound on `laptop`, as it is at first): the turns are heard, a click each, a rattle during the solve, also with a TV or voices in the
  room. In the session's export, `cameras[0].microphone` says `"processing": "raw"` with what the
  browser applied: write it in `docs/DEVICES.md`, "Audio", one row per device.

## T2.14 — two cameras in one session

On https://shermam.github.io/cubetrace/, Timer page, on a laptop with two cameras (the MacBook's
FaceTime camera and the Logitech C930e webcam of issue #40), the GAN 12 ui connected. Next to the
item, write the laptop, Chrome's version and the labels and lags the export says. (Since T5.5 a
camera is chosen with its switch in Camera settings: for this item one at a time, the one on
switched off before the other is switched on; both on at once is "After T5.5".)

- [ ] A new session (New session, under the time), the FaceTime camera on (Camera settings →
  Camera): a sync check, then a solve. The Logitech webcam in Camera settings → Camera: the sync
  check is due again (this camera has none in the session), then a solve; the FaceTime camera again:
  no check is due, the line under the picture says its lag, then a solve. Export the session:
  `cameras` has `laptop` (`deviceLabel` the FaceTime camera) and `laptop-2` (the Logitech),
  `clock.cameras` a lag for each (about 20 to 40 ms and 177 ms, `docs/DEVICES.md`), and the three
  attempts' clips are `laptop.*.mp4`, `laptop-2.*.mp4` and `laptop.*.mp4`, each with its camera's
  lag as `syncResidualMs`. A new session with the Logitech webcam first: it is `laptop` there.

## T3.0 — account

On https://shermam.github.io/cubetrace/, on the MacBook (Chrome) and on the ThinkPhone (the installed
app, then a Chrome tab), with a Google account. Next to each item, write the device, Chrome's version
and what happened. The Firebase console (Firestore Database → Data) shows the records.

- [ ] Signed out, on the MacBook: the header shows an empty photo and "Sign in". DevTools → Network,
  filtered on `firebase` and on `googleapis`, over a reload and a demo solve: no request.
- [ ] Sign in (the header) opens Google's window; once the account is chosen the window closes, and
  the header shows the account's photo and name, whose menu has the email and Sign out; Settings →
  Account shows the same. In the console, `users/<uid>` has `schema` 1, `createdMs`, the name, the
  email and, in `devices`, the laptop's label (Settings → This device) with a time.
- [ ] Reload: still signed in ("Signing in…" for a moment). Sign out, then Sign in and close Google's
  window without choosing: Settings → Account says "Signing in was cancelled: the Google window was
  closed first."; nothing else changes.
- [ ] The ThinkPhone, the installed app: Settings → Account → Sign in with Google leaves for Google's
  page and comes back signed in, and `devices` gains the phone's label. If it comes back with
  "Signing in did not finish: Google sent the page back without an account", write it down: Chrome
  kept the outcome away from the app (`docs/ARCHITECTURE.md`, "Account"); then try in a Chrome tab
  (a popup there) and write both results.
- [ ] Signed in, airplane mode, then open the installed app: it opens signed in, the timer works and
  a solve is saved; back online, nothing to do.
- [ ] Sign out (the header's menu or Settings): "Sign in" again; reload: still signed out, and the
  Network panel shows no `firebase` request.

## T3.2 — signed uploads

By the coordinator, once the bucket (`bucket/README.md`) and the functions are deployed
(`functions/README.md`), from its session with the environment's key; the app does not call the
functions before T3.3. Write the date and what came back next to each item.

- [ ] A test account without Google: the Admin SDK's `createCustomToken('t32-check')`, exchanged for an
  ID token at `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=<apiKey>`
  (the web config's key, `apps/web/src/environments/firebase.ts`) with
  `{"token": "<custom token>", "returnSecureToken": true}`; and, written with the Admin SDK,
  `sessions/<a UUID v4>` and its `attempts/0001`, both with `owner: 't32-check'`.
- [ ] `signUpload` (the URL the deploy printed; `POST` with `Authorization: Bearer <ID token>` and
  `{"data": {"sessionId": "<the UUID>", "attemptIndex": 1, "files": [{"path": "attempt.json",
  "bytes": 2, "contentType": "application/json"}]}}`) answers one URL on
  `storage.googleapis.com/cubetrace-data/users/t32-check/…`, with its two headers; the function's log
  has `signUpload: signed`; `users/t32-check` has `quota: {day, bytes: 2, files: 1}` and the attempt
  `upload.state: 'uploading'`. If it answers `internal` and the log says `signBlob` was denied, the
  functions' account lacks Token Creator on itself, or the IAM Credentials API is off.
- [ ] `curl -X PUT -H 'Content-Type: application/json' -H 'x-goog-content-length-range: 2,2'
  --data-binary '{}' '<url>'` succeeds; the same with `--data-binary '{"a":1}'` (7 bytes), or with
  `Content-Type: text/plain`, is refused.
- [ ] `confirmUpload` with `{"files": [{"path": "attempt.json"}]}` answers `state: 'done'`, and the
  attempt's `upload.files['attempt.json'].doneMs` is set. Again without the object (deleted first):
  `not-found`.
- [ ] Without the ID token: `unauthenticated`. Then delete the test's documents, `users/t32-check`,
  the object and the account (`deleteUser('t32-check')`).

## T3.1 — the session index

On https://shermam.github.io/cubetrace/, with the same Google account on the MacBook (Chrome) and on
the ThinkPhone (the installed app), a real cube on each, after the coordinator has deployed the rules
and the composite index (`firebase/firestore.indexes.json`). Next to each item, write the device,
Chrome's version and what happened. The Firebase console (Firestore Database → Data) shows the
documents.

- [ ] Signed in on the MacBook, a solve on the real cube: in the console, `sessions/<id>` has the
  session's fields and `owner`, and `sessions/<id>/attempts/0001` the attempt's without `moves`, with
  `device` (the MacBook's label, its camera's label), `video` with both clips (the camera on) a few
  seconds later, and `upload` as created: `pending`, `attempt.json` with its size and `doneMs` null
  (the clips' files come with the uploads).
- [ ] On the ThinkPhone, signed in with the same account, the Sessions page: the MacBook's session with
  the badge "cloud" (its date opens a read-only page: the attempts, no Export, a clip badge that opens
  nothing and says where the clips are), the phone's own sessions "both" (or "this device" for a demo
  session), and the device filter with both labels; filtered by the MacBook's label, only its sessions.
- [ ] A solve on the phone, then the MacBook's Sessions page reloaded: the phone's session is there as
  "cloud", with its attempts.
- [ ] Sessions recorded signed out (sign out on the MacBook, a solve, sign in again): once signed in,
  the session appears in the console within a few seconds (the catch-up), and as "both" on the
  Sessions page.
- [ ] Airplane mode on the phone, a solve: the Sessions page shows the session as "both" with a dashed
  badge (waiting), and the QA view says a write waits to be sent; airplane mode off: the document
  reaches the console, and the MacBook lists it.
- [ ] The QA view (Sessions → QA view) on each device: today's attempts per device, the clips and the
  bytes they take, everything pending (nothing is uploaded until T3.3), and "This device … last synced
  at" a time of today.
- [ ] Signed out on one device: the Sessions page shows only that device's sessions, without badges,
  filter or QA link, as before T3.1.

## T3.3 — uploads

On https://shermam.github.io/cubetrace/, signed in with the same Google account on the MacBook
(Chrome) and on the ThinkPhone (the installed app), a real cube on each, with the functions and the
bucket deployed (`functions/README.md`, `bucket/README.md`). Next to each item, write the device,
Chrome's version and what happened. The Google Cloud console (Cloud Storage → `cubetrace-data`) shows
the objects, the Firebase console (Firestore Database → Data) the documents, and the functions' logs
each call.

- [ ] The MacBook, Settings → Uploads: Upload sessions and Keep local copies on, no Wi-Fi only (Chrome
  on a laptop does not say the network's type).
- [ ] A solve with the camera on: once its clips are saved (a second or two), the header shows ↑ 1,
  then nothing; Sessions → Uploads says "Up to date: every attempt of this device is uploaded." and
  "Uploaded last: attempt 1 of …"; the session's page says "uploaded" on the attempt's row. In the
  bucket, `users/<uid>/sessions/<id>/attempts/0001/` has `attempt.json`, `laptop.scramble.mp4`, its
  `.frames.json`, `laptop.solve.mp4` and its `.frames.json`, each of the size the clip viewer and the
  device say, and `users/<uid>/sessions/<id>/session.json` beside `attempts/`. The attempt's document
  says `upload.state: 'done'`, every file with its `doneMs`. A downloaded MP4 plays.
- [ ] The QA view (Sessions → QA view): today's MacBook row counts the attempt, its bytes uploaded,
  and Pending 0 B once the uploads are done.
- [ ] Twenty solves or so in a row: the attempts upload as they come; `session.json` goes again about
  two minutes after the last one (the functions' log: one `signUpload: signed` for it, not one per
  attempt).
- [ ] During an upload of several attempts, Wi-Fi off: the panel says "Offline: the uploads go on once
  the network is back.", the indicator is dashed; Wi-Fi on: it goes on by itself. Then reload during an
  upload: it resumes where it was, and the functions' log has no second signature of a file already
  confirmed.
- [ ] Keep local copies off: the clips of the attempts uploaded leave the device (Settings → Storage
  goes down by their size), their badges say "2 clips in the cloud", the clip viewer says "In the
  cloud: …" in the tile, and Download gives the frame times and attempt.json.
- [ ] The ThinkPhone (the installed app), Settings → Uploads: Wi-Fi only shown and on, Keep local
  copies off. On mobile data (Wi-Fi off), a solve with the camera on: the panel says "Waiting for
  Wi-Fi", the indicator is dashed, nothing reaches the bucket; Wi-Fi on: the attempt is uploaded, then
  its clips say "in the cloud", and Settings → Storage goes down.
- [ ] Wi-Fi only off on the phone, on mobile data: it uploads. If it waited anyway, or did not wait
  with Wi-Fi only on, write what `navigator.connection.type` and `.effectiveType` say there
  (chrome://inspect from the MacBook, the app's console).
- [ ] A demo session (`?demo=0&speed=20`) signed in: nothing of it in the panel, nothing in the bucket.
- [ ] Settings → Uploads → Upload sessions off: the panel says the uploads are off, and a new solve
  stays on the device; on again: it goes. Sign out during an upload: the indicator goes and nothing
  more is sent; sign in again: the upload resumes.
- [ ] If the browser's storage passes 70% on the phone (Settings → Storage), the oldest uploaded clips
  are deleted until it is under 60%, newest kept; write the usage before and after.

## T3.4 — the cubes' MAC addresses, synced

On https://shermam.github.io/cubetrace/, with the same Google account on the ThinkPhone (the
installed app; Chrome's MAC address flag off there, as in round 1, so that the connect dialog asks
for the address) and on the MacBook (Chrome), and the GAN 12 ui. Next to each item, write the
device, Chrome's version and what happened. The Firebase console (Firestore Database → Data) shows
the documents under `users/<uid>/cubes`.

- [ ] The ThinkPhone, before signing in with this version: Settings → Cube MAC addresses still lists
  the cube typed in round 1 (the stored list carried over), and says nothing of an account.
- [ ] Sign in on the ThinkPhone: Settings → Cube MAC addresses says "Synced with your account. Last
  merged …" with the time; in the console, `users/<uid>/cubes/<the cube's name>` has `schema` 1, the
  name, `mac` in upper case with colons, `updatedMs` and `device`, the phone's label. If the list
  was empty, connect the cube: the dialog asks for the address; with "Remember it for this cube" on,
  the document appears within a second or two.
- [ ] The MacBook, signed in, reloaded: Settings lists the phone's cube with its address, and "Last
  merged" says now. With the flag off there too (or in a Chrome profile without it), Connect a cube
  connects without asking for the address.
- [ ] On the MacBook, Edit the address (a wrong one, then the right one) and then Remove the cube:
  the console follows each change. The ThinkPhone, reloaded: the cube is gone from its list. Connect
  it there again, typing the address with "Remember it for this cube": the MacBook, reloaded, has it
  back.
- [ ] Airplane mode on the ThinkPhone, then Remove the cube there: Settings says "1 change waits to
  be sent."; airplane mode off: that sentence goes, and the document is gone from the console.
- [ ] Sign out on the MacBook: Settings → Cube MAC addresses says nothing of an account, and the
  list stays as it was. Add a cube (any name and address), sign in again: it reaches the console.
- [ ] A session's export (Sessions → Export) from each device, and the `attempt.json` and
  `session.json` of an uploaded attempt in the bucket (T3.3): search them for the address, with and
  without its colons: it is in none.

## After T3.7 — the cube's whole record

On https://shermam.github.io/cubetrace/ once its footer names a commit after T3.7, on the MacBook
with the GAN 12 ui FreePlay (and once with the GAN 356 i3), signed in. Next to the item, write the
device, the cube and what happened.

- [ ] One attempt with the camera on. A second after the solve, its folder has `gyro.json` beside
  the record: the clip viewer's Download gives six files (both MP4s, both frames files, `gyro.json`
  and `attempt.json`), and `attempt.json` says `gyro` with `samples`, a `rateHz` and
  `truncatedStart` false, `app` with this build's version and commit, each move with its `serial`
  and `packetLast`, and `resyncs` (`[]` unless the cube reported a state the app did not know). The
  frames files name the build too. Sessions → QA view: today's row's Gyro column counts the attempt
  and says its rate; write the rate into `docs/DEVICES.md` (round 1's paragraph). In the bucket,
  the attempt's folder has the six files; the session's document in the Firebase console has
  `battery` (one entry per level the cube reported) and `cube.productDate` null (a Gen2 cube says
  none).

## After T3.10 — the 3D cube's view in the clip viewer

On https://shermam.github.io/cubetrace/ once its footer names a commit after T3.10, on the MacBook
with the GAN 12 ui FreePlay, the camera on, a sync check made and signed in. The 3D cube is under the
video now and seen straight on (the player's camera level with the cube and in front), so that its
tilt can be compared with the hands'; the frame mapping of the gyroscope (the cube's +X through red,
+Y through blue, +Z through white, as the driver documents it and the driver author's own sample
has it) has still to be seen right on a real recording: this item is how it gets corrected, by a
mirror in the viewer, or from one file if no mirror does. Next to the item, write the device, the
cube and what happened.

- [ ] One attempt in which, during the inspection, you hold the cube square to the camera (its faces
  straight on) for a second, tilt it to the right (its white face leaning towards your right hand)
  for a second, bring it back, tilt it forward (the white face away from you), bring it back, and
  turn it a quarter about the vertical. Open its clip from the solve list: pause where the cube is
  square to the camera and press Re-zero; the 3D cube under the video stands upright (white up,
  green in front). Play on: it tilts to the right when the real one does, forward when it does, and
  turns about the vertical with it; the turns of the solve follow the picture, and the highlighted
  move changes when the picture shows the turn, not before. If a tilt goes the other way, choose a
  mirror under the cube (left–right for a tilt to the right shown to the left, up–down for a tilt
  forward shown backward, all when every motion goes the opposite way) and play again. Write which
  of the three motions the 3D cube made the same way with no mirror, and which mirror, if any, made
  all three right; when none does, the correction is `CUBE_TO_PLAYER` in
  `packages/core/src/orientation.ts` (one constant). The choice is kept for the camera: close the
  viewer and open another clip of the same camera, and the view and the mirror are as you left them;
  on the ThinkPhone, signed in, Settings' choices merge with the account's. (Since T6.1 the choice is
  the first tile's camera's.)
- [ ] The view: Turn ▶ shows the cube from its right, Behind from behind, Tilt ▲ from above, Reset
  view from the front, level; a drag with the mouse (and a finger on the ThinkPhone, which does not
  scroll the dialog) turns the view freely, and closing and opening the viewer keeps where the drag
  left it. A click on the cube adds no move. "Raw" off and on; "Re-zero" at a moment the cube is
  tilted: it stands upright from there.
- [ ] Play a clip with a slice move (M, S, E): the middle layer should turn while the outer layers
  hold still in the picture and in the 3D cube; if the 3D cube's outer layers turn instead, the
  orientation is still off (re-zero where the cube is square to the camera, or a mirror).
- [ ] A clip of an attempt before T3.7 (no `gyro.json`): the cube turns with the moves, upright, and
  the line under it says the orientation is not recorded; the view's presets and the drag work all
  the same.

## After T4.1 — remote cameras

On https://shermam.github.io/cubetrace/ once its footer names a commit after T4.1, the MacBook as the
host (the GAN 12 ui, the camera on, signed in) and the ThinkPhone as the camera (the same account,
Chrome or the installed app), both on the home Wi-Fi. The pairing, the picture, the state and the
clock sync are what T4.1 brings; the phone's clips are T4.2's (below), and its sync check T4.3's. The events say most of it (`docs/DIAGNOSTICS.md`, "After T4.1"); write down
what they cannot show, next to the item, with the device and what happened.

- [ ] The pairing: on the MacBook, Camera settings → Cameras → Add camera shows a QR code, the link
  and an 8-character code, "Good for 10 min". On the ThinkPhone, scan the code with the camera app:
  the Camera page opens, asks for the camera (the rear one) and the microphone once, and says
  "Connected · <the MacBook's label>" within a few seconds; the MacBook lists "ThinkPhone" (its host
  label) with a picture that changes every 2 s, "connected for …", and the report line ("recording ·
  29.9 fps · sharpness … · battery …"). Write the time from the scan to "Connected".
- [ ] The clock sync: on the MacBook, the camera's line goes from "syncing · n samples · round trip
  …" to "synced · round trip … · offset … · drift … ppm" within about 25 s; on the ThinkPhone, the
  Clock line says the same round trip and offset. Write both numbers (the round trip of the home
  Wi-Fi, and the offset between the two clocks, which can be any value), and whether it stayed
  synced over five minutes (the line, and `rtc.clock` once a minute in the events). A line that never
  says synced on a quiet Wi-Fi: the ThinkPhone's Wi-Fi power saving (round trips of 100 ms and more
  between bursts), which T4.3 measures; write the round trip shown.
- [ ] The code typed: Remove on the MacBook (the phone says "The host let this camera go"), Add
  camera again, and on the ThinkPhone "Join again", then type the code under the QR (lower case and
  spaces are fine): connected again, the same camera label (`phone-rear`) in the list.
- [ ] Walk away and back: with the phone connected, walk out of the Wi-Fi's reach (or turn its Wi-Fi
  off for a minute): the MacBook's line says "reconnecting for …" within about half a minute, the
  phone "Reconnecting…"; back in reach (or Wi-Fi on), both say connected again within a minute,
  without a new code, and the sync line comes back. Write how long each took.
- [ ] Lock and unlock the phone: locked for 20 s, the picture on the MacBook stops, then goes on when
  unlocked (the connection survives a short background); locked for 6 minutes, the MacBook lets the
  camera go after 5 ("removed after 5 min away"), and the phone, unlocked, says the host is gone or
  reconnecting; a new code pairs it again. The screen stays on while connected ("Screen on" on the
  page); write what Android did to the page in the background (Chrome, or the installed app).
- [ ] Leave on the phone: the MacBook's list is empty at once; Sessions → the session's page says
  the cameras "laptop (…), phone-rear (camera 0, facing back)" (the entry stays); the exported
  `session.json` has the camera with `remote` and `clock.cameras["phone-rear"].remote` with the
  fit (the coordinator reads them).
- [ ] The second phone, if one is at hand (a different host label in its Settings): paired with a
  second Add camera while the first is connected, listed as `phone-rear-2`; a phone that scans the
  first phone's code again is refused.
- [ ] A demo session (no cube): Add camera works all the same, and the Sessions page then lists the
  demo session as "both" (its document went to the index for the pairing; nothing of it is uploaded).

## After T4.2 — remote clips

On https://shermam.github.io/cubetrace/ once its footer names a commit after T4.2, the MacBook as the
host (the GAN 12 ui, the camera on, signed in, Upload sessions on) and the ThinkPhone paired as its
camera as in "After T4.1", with Camera settings → Cameras → "Record remote cameras" on (the
default). Each attempt's clips from the phone come into the MacBook's attempt folder and go to the
bucket with the attempt. The clock sync need not say "synced": the cuts go with the estimate there
is, their windows widened by a margin of half a second or more, and the records say whether the sync
had converged. The events say most of it (`docs/DIAGNOSTICS.md`, "After T4.2"); write down what they
cannot show, next to the item, with the device and what happened.

- [ ] Three solves with the phone paired: after each, the phone's Clips line says a clip waits for
  the host for a few seconds, then that each attempt's clips go to the host as they are cut; the
  session's notes (the session's page) say nothing is missing. Write how long after each solve the
  phone's line went back.
- [ ] The folder: the clip viewer of one of the three (the solve list's clip badge) has two buttons,
  "Scramble" and "Solve", and two tiles, `laptop` and `phone-rear`: the phone's plays from the phone's
  angle beside the laptop's, a turn of the cube at the same moment in both and the moves in step with
  them (write whether they look early or late in each, and by how much). Download gives
  the four clips with their frames files and `attempt.json`, whose `video` names the four by
  `camera`; the phone's frames files have `t0RemoteMs` and `remote` (with `converged` true or false).
- [ ] The bucket: once the Sessions page says the attempts are uploaded, each attempt's folder in
  the bucket (the Firebase console, Storage) lists nine files: `attempt.json` and the four clips with
  their frames files. Sessions → QA view: "Clips by camera" counts `laptop` and `phone-rear`.
- [ ] Walk away: right after a solve, once the phone's Clips line says a clip waits, walk out of the
  Wi-Fi's reach for half a minute and back: the phone reconnects (as in "After T4.1"), the clip comes
  and the line goes back. Write how long the clip took after the reconnection.
- [ ] The Wi-Fi off: right after a solve, once the phone's Clips line says a clip waits, turn the
  phone's Wi-Fi off for three minutes. Two minutes after the solve the attempt is uploaded without
  the phone's clip and the session's notes say `remote clip missing: solve of attempt <n> from
  phone-rear: …`. Wi-Fi on: the phone reconnects, its clip comes, the notes say `remote clip late:
  …`, and the attempt is uploaded again with the phone's files added (the bucket lists them).
- [ ] "Record remote cameras" off (Camera settings → Cameras): the phone stays connected and a solve
  brings no clip from it (its Clips line does not change); on again, the next solve has the phone's
  clips.

## After T4.3 — the phone's sync check and its live preview

On https://shermam.github.io/cubetrace/ once its footer names a commit after T4.3, the MacBook as the
host (the GAN 12 ui, the camera on, signed in) and the ThinkPhone paired as its camera as in "After
T4.1", "Record remote cameras" and "Live preview from phones" on (Camera settings → Cameras, both on
by default), the rig as you mean to use it (the phone on its stand, the lamp). The events say most of
it (`docs/DIAGNOSTICS.md`, "After T4.3"); write down what they cannot show, next to the item, with the
device and what happened.

- [ ] The live preview: within a few seconds of "Connected", the phone's picture is a small tile in
  the top right corner of the MacBook's preview on the Timer page, moving with the phone's camera,
  with the phone's framing rectangle over it. Tap the tile: the phone's picture fills the preview and
  the MacBook's own goes into the tile; tap that tile: back. Write how far behind the phone's picture
  looks (wave a hand in front of both cameras), and whether the tile ever froze.
- [ ] The phone's sync check: on the phone's Camera page, draw its framing rectangle around the cube
  (Camera settings → Edit the framing). Under the MacBook's preview, the phone's line says
  `Sync: phone-rear has no check in this session`; its "Sync check" opens the panel, titled with the
  phone's label: hold the cube still in front of the phone, flick one face and back, five times, as
  for the MacBook's own check. It ends with `phone-rear lags the cube by N ms (±S)`, and the line
  keeps it. Write N and S, the MacBook's own camera's lag in the same session (its own line), and
  whether the phone's clock line said synced then. Then once more with the rectangle as it is ("Start
  anyway" on the panel, which asks for the phone's rectangle first): write that result too.
- [ ] Its clips take it: three solves after the check. In the clip viewer of one of them, the
  moves keep in step with the phone's picture in its tile, as they do with the MacBook's own beside it
  (write whether they look early or late, and by how much); Download, and the phone's clips in
  `attempt.json` have its lag as their `syncResidualMs`.
- [ ] What the preview costs the phone: while the phone records (between solves will do), "Live
  preview from phones" off for three minutes, on for three minutes, twice. The tile shows the phone's
  picture every 2 s while it is off (its thumbnail), live again once it is on. The events give the
  recording's frame rate with and without the preview, and the preview encoder's time per frame;
  write the phone's temperature by hand (warm, hot) and the frame rate its Camera page shows in each
  span.
- [ ] Twenty minutes on the rig: twenty minutes of solves, the phone paired, its preview on. The
  MacBook's Cameras list says synced throughout (issue #61 closes when one pairing stays converged
  for 20 minutes on the home Wi-Fi), every solve has the phone's two clips, and the tile keeps moving.
  At the end, write the phone's temperature by hand and its battery level, and whether its Camera page
  ever said throttled.

## After T4 — the desk rig

The whole rig once, for 0.4.0 (`docs/PLAN.md` T4.4), as `README.md`, "The desk rig", sets it up: on
https://shermam.github.io/cubetrace/ once its footer reads `cubetrace 0.4.0 · <commit>`, the MacBook
as the host (its FaceTime camera on, the GAN 12 ui, signed in, Upload sessions on) and the ThinkPhone
as its camera (the same account, Chrome or the installed app, on its stand and plugged in), both on
the home Wi-Fi, "Record remote cameras" and "Live preview from phones" on (Camera settings → Cameras,
both on by default), the lamp on; a second phone for the last item, if one is at hand. Go through the
items in this order; the "After T4.1" to "After T4.3" items above are the detail of each part, and
the known limitations in `README.md` are expected. The events say most of it (`docs/DIAGNOSTICS.md`,
"After T4"); write down what they cannot show, next to the item, with the device and what happened.
The coordinator then reads the round with `npm run round-report` and fills `docs/DEVICES.md`'s Remote
cameras rows and the live preview's cost from the events.

- [ ] The rig paired: the ThinkPhone on its stand at another angle than the MacBook's camera (from
  above, or from the side at about 45°), the lamp on, each device's framing rectangle around the cube
  and the hands (the phone's on its Camera page: Camera settings → Edit the framing). On the MacBook,
  Camera settings → Cameras → Add camera, and the QR code scanned with the phone's camera app: the
  phone says "Connected · <the MacBook's name>", the MacBook lists the phone with its picture every
  2 s and then "synced · round trip … · offset … · drift … ppm" within seconds, and the phone's tile
  is in the top right corner of the MacBook's preview on the Timer page. Write the time from the scan
  to "Connected", and whether both pictures keep the cube sharp and inside their rectangles while
  you scramble and solve.
- [ ] The sync checks: the MacBook's own, due by itself before the first scramble ("Camera lags the
  cube by X ms (±Y)"), then the phone's, from its line under the MacBook's preview ("Sync: phone-rear
  has no check in this session", then Sync check: "phone-rear lags the cube by X ms (±Y)"). Write
  both results, and what the phone's Clock line said during its check.
- [ ] Three solves: after each, the phone's Clips line says a clip waits for the host for a few
  seconds, then "each attempt’s clips go to the host as they are cut" again, and the solve's badge
  says four clips. Once the Sessions page says the attempts are uploaded, each attempt's folder in
  the bucket has ten files: `attempt.json`, the four clips with their frames files and `gyro.json`.
  Write how long the phone's line took to go back after each solve.
- [ ] The viewer: the badge of one of the three opens the clip viewer with two tiles,
  `laptop` and `phone-rear`, which play as one; the moves and the 3D cube under them in step with both
  pictures; the Scramble button switches both. Download says "all 4 clips,
  their frame times, the gyroscope and attempt.json" and gives ten files. Write whether the phone's
  moves look early or late against its picture, and by how much.
- [ ] The live preview off and on: "Live preview from phones" off for a minute: the tile shows the
  phone's picture every 2 s; on again: live again within seconds.
- [ ] Twenty minutes of solves on the rig, the preview on: the MacBook's Cameras list says synced
  throughout (issue #61), every solve's badge says four clips, and the tile keeps moving. At the end,
  write the phone's temperature by hand, its battery, and whether its Camera page said the frame rate
  dropped (the phone may be hot).
- [ ] A walk out of the Wi-Fi's reach: right after a solve, while the phone's Clips line says a clip
  waits, walk away with the phone for a minute and come back: both say reconnecting, then connected
  again without a new code, and the clip comes. Write how long each took.
- [ ] The phone's Wi-Fi off for three minutes right after a solve: two minutes after the solve the
  attempt is uploaded without the phone's clip and the session's notes say `remote clip missing:
  solve of attempt <n> from phone-rear: …`; Wi-Fi on: the phone connects again, its clip comes, the
  notes say `remote clip late: …`, and the bucket gets the phone's two files of it.
- [ ] New session right after a solve: the MacBook lists the phone as "waiting for the phone's last
  clips (n)" for a few seconds, the solve's badge then says four clips, and the phone says the host
  let it go ("… the session ended."). Then Add camera again on the MacBook, and Join again on the
  phone with the new code (or scan the new QR code): the phone is connected to the new session.
- [ ] The second phone, if one is at hand: a name of its own in its Settings → This device (another
  than the ThinkPhone's; every phone's default is "Android phone"), signed in to the same account,
  paired with a second Add camera while the ThinkPhone is connected: listed as `phone-rear-2`, a
  second tile over the preview, and its own sync check from its own line. Two solves: each badge says
  six clips, and each attempt's folder in the bucket has fourteen files.

## After T5.1 — the phone's picture and its status line

On https://shermam.github.io/cubetrace/ once its footer names a commit after T5.1, the MacBook as the
host (its FaceTime camera on, the GAN 12 ui, signed in, Chrome's window as wide as you use it) and a
phone paired as its camera as in "After T4" (the ThinkPhone, then the Moto g60, each with a name of
its own in Settings → This device), "Live preview from phones" on and "Pictures from phones" on "Same
size as mine" (Camera settings → Cameras; both the MacBook's defaults). The events say most of it
(`docs/DIAGNOSTICS.md`, "After T5.1": the MacBook's `rtc.clock` of each minute carries the phone's
last report); write down what they cannot show, next to the item, with the device and what happened.

- [ ] The pictures with the ThinkPhone: on the Timer page, the phone's picture beside the MacBook's,
  the same size (two boxes of 16:9, the phone's upright frames between black bars), its framing
  rectangle drawn on it, its label (`phone-rear`) in the corner, and under it its line: `29.9 fps ·
  sharpness 41 · recording · battery 100%, charging`, the sharpness green, a `pressure …` word if the
  phone's Chrome has the Compute Pressure API, and `clock syncing…` for the first seconds only. With
  the window 1,552 px wide or more the two pictures stand side by side beside the time; narrow it
  (under that, then under 960 px): one under the other beside the time, then the phone's picture a
  tile over the MacBook's under the scramble. Write the window's widths where they changed, and
  whether the line's words match what the phone's Camera page says.
- [ ] The same with the Moto g60 (paired after the ThinkPhone left, or as `phone-rear-2` beside it:
  three pictures, two to a row).
- [ ] A soft picture: on the phone's Camera page, Camera settings → Focus → Manual, the distance
  moved until the cube is blurred, for two minutes: the line under the phone's picture on the MacBook
  says the sharpness in amber within seconds (and the tile's caption says `soft` with "Small tiles");
  back to auto: green again. Write how long the MacBook took to show it.
- [ ] A low battery: the phone unplugged once its battery is under 20% (or left unplugged until it
  is): the line's battery in amber without `charging`, red under 10%; plugged in again: `charging`.
- [ ] A hot phone: twenty minutes of solves on the rig, the live preview on. If unsure whether the
  phone's Chrome has the Compute Pressure API, open `chrome://inspect` on the MacBook with the phone
  plugged in by USB and type `'PressureObserver' in window` in its console (true or false), or
  `PressureObserver.knownSources` (`['cpu']`, or with `'thermals'`). The line's `pressure …` word
  over the twenty minutes (amber `fair`, red `serious` or `critical`), and `hot: the frame rate
  dropped` if the frame rate fell; the phone's Camera page says the same beside its Battery line.
  Write the phone's temperature by hand at the end (cool, warm, hot), and whether the API was there.
- [ ] Small tiles and back: "Pictures from phones" on "Small tiles": the phone's picture a tile in the
  top right corner of the MacBook's preview, its caption the label and, in short, what is wrong (`15%`,
  `soft`, `pressure fair`), a tap swapping it with the main picture as before; then "Same size as
  mine" again: the two pictures side by side again.

## After T5.2 — the phone's camera controls from the MacBook, and the watchdog

On https://shermam.github.io/cubetrace/ once its footer names a commit after T5.2, the MacBook as the
host (its FaceTime camera on, the GAN 12 ui, signed in) and the Moto g60 paired as its camera as in
"After T4" (then the ThinkPhone), on its tripod, "Live preview from phones" on and "Pictures from
phones" on "Same size as mine". The events say most of it (`docs/DIAGNOSTICS.md`, "After T5.2": the
MacBook's `remote.controls` for each change, the phone's `controls.drift` for each drift); write
down what they cannot show, next to the item, with the device and what happened.

A drift is a mode the camera changes by itself: a change made on the app's own panel (the phone's
Camera page, or the MacBook's panel of the phone) is what the app applied, and the watchdog holds
the camera to it. To provoke one behind the app's back, as the Moto g60's focus went manual by
itself on 2026-10-09: plug the phone into the MacBook by USB (USB debugging on), open
`chrome://inspect` on the MacBook, inspect the phone's cubetrace tab, and type in its console:

```js
document.querySelector('[data-testid="device-preview"]').srcObject.getVideoTracks()[0].applyConstraints({advanced: [{focusMode: 'manual'}]})
```

(on a host's own camera, its Timer page: `[data-testid="camera-preview"]` instead). The watchdog
reads the camera every 2 s and calls a difference that holds for two readings a drift.

- [ ] The Moto g60's controls from the MacBook: Camera settings → Cameras → the phone's "Camera
  controls": its Focus group (and Exposure, White balance, Zoom, the Torch as its camera lists them).
  Focus → Manual, then the Distance slider moved until the cube blurs on the phone's picture under
  the time, then back until it is sharp: each change takes within a second (the panel's controls
  are grey meanwhile), and the phone's own Camera page (Camera settings there) shows the same values.
  Reset to auto: the phone's camera opens again (its picture blinks), every control automatic. The
  Zoom slider: the phone's picture zooms; the Torch: its light. Write how long each change took to
  show on the phone's picture, and anything the panel said in red.
- [ ] A drift with "Keep the camera's modes" on (the default): the console line above on the Moto
  g60. Within 4 s the phone sets its focus back and its Camera page says "The camera set the focus
  to manual by itself: set back to continuous." (for a minute); the MacBook's line under the phone's
  picture says "focus went manual on the phone" in red for a moment (two seconds or so), then not.
  Write what each device said, and when.
- [ ] Then off: on the phone's Camera page, Camera settings → "Keep the camera's modes" off, and the
  console line again. The phone says "… by itself: left so (Keep the camera's modes is off)." and
  its panel shows Manual; the MacBook's line under the phone's picture says "focus went manual on the
  phone" in red with Reset beside it, and the Cameras list's report says it too. Reset on the
  MacBook's line: the focus back to auto, the red word gone, on both devices. Then "Keep the
  camera's modes" on again on the phone.
- [ ] The same on the ThinkPhone (its rear camera), and once on its front camera, whose focus lists
  only manual: its focus back to auto from the MacBook opens the camera again (its recording starts
  again with it), which the phone's own panel does too.
- [ ] The host's own camera's watchdog, with its own panel: the MacBook's FaceTime camera has no
  controls, so on the ThinkPhone as the host (its Timer page, its rear camera on, Camera settings
  open): the console line on its Timer page's preview (`camera-preview`). Within 4 s its focus is set
  back and Camera settings says so; with "Keep the camera's modes" off (Camera settings has it too),
  its line under the preview says "focus went manual" in red, and Focus → Auto on its panel puts it
  back.

## After T5.2a — the watchdog against the camera's own readings

On https://shermam.github.io/cubetrace/ once its footer names a commit after T5.2a, the MacBook as the
host (its FaceTime camera on, signed in) and the Moto g60 paired as its camera as in "After T4", on its
tripod, "Pictures from phones" on "Same size as mine", "Keep the camera's modes" on on the phone (the
default), its Camera page naming the same commit. The events say most of it (`docs/DIAGNOSTICS.md`,
"After T5.2a": the MacBook's `remote.controls` for each change and its minute `rtc.clock` of the phone,
the phone's `controls.drift` for each drift); write down what they cannot show, next to the item, with
what happened.

The round is the week of 2026-10-10 again: the Moto g60's camera reports a manual exposure as `none`
and a focus distance as the reciprocal of the one set (0.12 m reads 8.33), and the watchdog of T5.2
took each change from the MacBook for a drift, set it again three times and gave it up. Since T5.2a
the watchdog holds each control to what the camera reads of it once the app applied it: a change from
the MacBook leaves both devices quiet, and only a change the camera makes by itself afterwards is a
drift.

- [ ] The focus: from the MacBook, Camera settings → Cameras → the phone's "Camera controls", Focus →
  Manual, then the Distance slider until the cube is sharp on the phone's picture. Both panels (the
  MacBook's, and the phone's own in Camera settings on its Camera page) show the distance you set,
  with "the camera reports …" beside it in small grey letters and another number (the camera's own
  unit). Then two minutes without touching anything: no red word on the MacBook's line under the
  phone's picture, and nothing on the phone's Camera page about the camera setting the focus. Write
  the two numbers.
- [ ] The exposure, the same: Exposure → Manual, then the Time slider (the cube darker or lighter on
  the phone's picture). The Mode stays "Manual" on both panels (the camera calls it none), and two
  minutes go by without a word on either device.
- [ ] The torch, with the focus still set as above: the Torch on from the MacBook, 5 s, then off. On the
  Moto the torch resets the focus and the white balance: within 4 s of each the phone's Camera page
  says "The camera set the focus to continuous by itself: set back to manual." (or nothing, if the
  camera kept them), and the picture is sharp again; never "The camera keeps setting …". Write what
  the phone said each time.
- [ ] The real drift still caught: Reset to auto on the MacBook's panel of the phone (its focus
  automatic again), then the console line of "After T5.2" on the Moto (its focus to manual behind
  the app's back): within 4 s the phone sets it back and says so, and the MacBook's line under its
  picture says "focus went manual on the phone" in red for a moment. Then "Keep the camera's modes"
  off on the phone's Camera page and the console line again: said and left, red on the MacBook's
  line with Reset beside it; Reset there; the setting on again.

## After T5.3 — the capture latency and the motion lag

On https://shermam.github.io/cubetrace/ once its footer names a commit after T5.3, the rig as in
"After T4" (the MacBook as the host, its FaceTime camera on, the GAN 12 ui, signed in; the Moto g60
or the ThinkPhone paired as its camera on its tripod, its Camera page naming the same commit), in
the place and the light of the sessions of 2026-10-09, with "Measure the motion during solves" and
"Restart the recording when its latency drifts" on (Settings → Camera on the MacBook, and the first
on the phone too: both on by default). The events say most of it (`docs/DIAGNOSTICS.md`, "After
T5.3": each check's `sync.check`, each clip's `clip.saved` or `remote.clip`, a drift's
`recording.latency`, a restart's `recording.restarted`); write down what they cannot show, next to
the item, with the device and what happened.

The round is issue #67's: on 2026-10-09 the MacBook's frames came about 75 ms later from the 38th
attempt of both sessions, without a word from the app. Each solve now measures it twice: how late
the frames reach the recording after the camera's own time for them (the capture latency, against
its value at the camera's sync check: `latency +75 ms` on the line under the picture), and where the
picture's motion lies around the solve's own turns (the clip's motion lag, against the check's lag:
`motion lag 133 ms (check 58)`). Both words are amber and come only when something moved: a line
without them is the good outcome.

- [ ] The checks: the MacBook's own sync check, due by itself before the first scramble, and the
  phone's from its line under its picture, as in "After T4": both pass. Nothing new on the lines.
- [ ] Forty solves or more on the rig in one session, as on 2026-10-09 (more is better; a pause of a
  few minutes is fine, New session is not): after each solve, a glance at the line under each
  picture. Write the attempt numbers where a word came and where it went; nothing otherwise.
- [ ] If `latency +75 ms` (any number) comes on the MacBook's line: write the attempt and the time.
  The next solve should say `motion lag … (check …)` beside it, its two numbers about as far apart
  as the latency's. When the drift holds through a whole attempt, the recording starts again a
  second or so after that solve's clip is saved: `restarted` beside the word, and the session's
  notes say "recording restarted: …"; if the restart cured it, the latency word goes within some
  seconds, and `restarted` with it. Write whether it did, and whether the following solves'
  `motion lag` went too. To see a drift go on without the restart, Settings → Camera → "Restart the
  recording when its latency drifts" off for a few attempts (the word stays while the drift lasts),
  then on again.
- [ ] If `motion lag … (check …)` comes on the MacBook's line with no `latency …` beside it, for two
  solves or more: the lag grew before the frames were timed (in the camera, or Chrome's capture
  before it hands the frames over), which the restart does not watch for. Camera settings → Turn
  off, then Turn on, a sync check, and write whether the next solves' word went.
- [ ] The phone's line under its picture says the same of the phone's camera: `latency …` from the
  phone's own reports, `motion lag …` from its solve clips. Nothing restarts a phone's recording
  for it; write the attempts where a word came, as for the MacBook.

## After T5.5 — the MacBook's two cameras, eight clips an attempt

On https://shermam.github.io/cubetrace/ once its footer names a commit after T5.5, the rig as in
"After T5.6" (the MacBook as the host, the GAN 12 ui, signed in, Upload sessions on, Diagnostics on;
the ThinkPhone and the Moto g60 paired as its cameras, "Pictures from phones" on "Same size as
mine") with a USB webcam plugged into the MacBook beside its FaceTime camera (the Logitech C930e of
issue #40, or whichever is at hand), on a stand of its own aimed at the cube. The events say most of
it (`docs/DIAGNOSTICS.md`, "After T5.5": `settings.changed` with `camerasOn`, each check's
`sync.check` with its camera's label, each clip's `clip.saved` with its camera, a load notice's
`recording.notice`, a camera turned off's `recording.stopped`); write down what they cannot show,
next to the item, with the camera and what happened.

The round is T5.5's: every camera of the MacBook that is turned on records its own clips of every
attempt, with its own framing, controls, sharpness meter, sync check, picture and status line; the
microphone records with the first camera only.

- [ ] Camera settings: the list names both of the MacBook's cameras, each with its switch, its
  resolution and its frame rate. The FaceTime camera is on as before the update (the camera that was
  on stays on), the webcam off. The webcam's switch on: its own section opens under the FaceTime
  camera's, named, with its track, its framing (Edit it around the cube), its sharpness meter and its
  controls; the summary says "2 of 2 cameras on · recording". The webcam's resolution and frame rate
  (1280 × 720 at 30 if it offers them): they stay its own after a reload, the FaceTime camera's its
  own. Write both cameras' tracks and measured frame rates.
- [ ] The recording panel: a block per camera, each with its state, its stats and its codecs; the
  webcam's codecs end "no sound (the microphone records with laptop)"; the estimate per attempt says
  "2 cameras".
- [ ] The Timer page: four pictures in the grid, the MacBook's two first (`laptop`, `laptop-2`, each
  with its caption over its corner), then the two phones, each with its status line. The line under
  the pictures says each camera's sync: the FaceTime camera's check is due by itself before the
  first scramble, as before; the webcam's line says "Sync: laptop-2 has no check in this session."
  until its own Sync check passes (its lag about 177 ms, `docs/DEVICES.md`, T2.14); each phone's
  from its own line, as in "After T4". Write the four lags.
- [ ] Twenty solves or more, over twenty minutes or more: every attempt gets eight clips (the solve
  list's badge says "8 clips"), nothing noted missing in the session; the clip viewer has four
  tiles for the solve and four for the scramble, `laptop-2` among them, whose clips have no sound (its
  Sound select does not list it). A glance at each status line after each solve: if a line says "encodes N of M fps"
  and the panel "laptop-2 records N of its M frames a second. Two cameras may be more than this
  laptop encodes: …", write the attempt and both numbers, then lower that camera's resolution and
  write whether the words went.
- [ ] Mid-session, the webcam's switch off: its picture, section and block go, the next attempts
  have six clips (the phones' and the FaceTime camera's), nothing noted missing; its switch on again:
  it is `laptop-2` again, its check holds (no new one due), and the attempts have eight clips again.
- [ ] The webcam unplugged while on: its picture goes, its row says "(not connected)" with its
  switch still on, the attempts go on with the other cameras; plugged in again: it opens by itself
  and its clips come back with the next attempt.
- [ ] Upload sessions on: every file goes (the Sessions page says Up to date; an attempt of eight
  clips is 19 files with its record, its frames files and `gyro.json`). Write how many attempts the
  round had: the coordinator compares the day's count in `users/{uid}.quota` with the 8,000 files and
  40 GB of the day's quota.
- [ ] The round report of the day (the coordinator: `npm run round-report`): each camera's checks,
  clips and notices under its label, and the MacBook's figures with two cameras into
  `docs/DEVICES.md`.

## After T5.6 — two phones of one name

On https://shermam.github.io/cubetrace/ once its footer names a commit after T5.6, the rig as in
"After T4" (the MacBook as the host, its FaceTime camera on, the GAN 12 ui, signed in, Upload
sessions on) with both phones as its cameras: the ThinkPhone and the Moto g60, each on its stand and
plugged in, each with its Camera page naming the same commit, and **neither with a name typed** in
Settings → This device (clear the field if one was typed for "After T4": the default is what this
round is about), "Pictures from phones" on "Same size as mine". The events say most of it
(`docs/DIAGNOSTICS.md`, "After T5.6": the MacBook's `rtc.paired` of each phone with its installation
and its model, each attempt's `remote.clip`s, the clip viewer's `clips.viewed`, and every event's
device with its installation); write down what they cannot show, next to the item, with what
happened.

The round is 2026-10-15's: both phones said "Android phone" and both rear cameras "camera 0, facing
back", so they were one camera to the session and only the first phone's clips came with each
attempt. Since T5.6 each phone says who it is (an installation id its browser made once) and its
model, which is now its default name.

- [ ] The names: on each phone, Settings → This device shows its model as the default host label
  ("moto g60"; the ThinkPhone's Chrome may say "ThinkPhone by motorola" or another name: write it),
  and under it "Installation" with eight characters, different on the two phones. Write both.
- [ ] Both phones paired at once (Add camera on the MacBook, the QR on the first phone; Add camera
  again, the QR on the second): the Cameras list names each by its label and its model,
  `phone-rear · <model>` and `phone-rear-2 · <model>`, neither saying "Named only"; each phone's
  Camera page says "you are phone-rear here" or "you are phone-rear-2 here" beside the host. On the
  Timer page two pictures beside the MacBook's own, each with its caption (label and model) and its
  status line.
- [ ] Ten solves or more: every attempt gets six clips (the MacBook's two and two of each phone: the
  solve list's badge says "6 clips"), nothing noted missing in the session. Upload sessions on:
  every file goes (the Sessions page says Up to date).
- [ ] The clip viewer of one of them: three tiles, `laptop`, `phone-rear · <model>` and
  `phone-rear-2 · <model>`, each with its own camera's picture, for the solve and for the scramble.
- [ ] One phone's Leave, then Add camera and its QR again: it comes back under the same label
  (`phone-rear-2` stays the Moto's if it was), and the next attempt's clips come from both.
- [ ] Reload the MacBook's page (the session goes on), then Add camera for each phone again, the one
  that was `phone-rear-2` first: each gets its own label back (after a reload the host tells them
  apart by their models), and the next attempt's clips come under those labels.
- [ ] The round report of the day (the coordinator: `npm run round-report`): a section of the Events
  table per phone, each with its installation and its model, and the "After T5.6" items ticked.

## After T5 — the rig's eyes and hands

The whole rig once, for 0.5.0 (`docs/PLAN.md` T5.4), as `README.md`, "The desk rig", sets it up: on
https://shermam.github.io/cubetrace/ once its footer reads `cubetrace 0.5.0 · <commit>`, on the
MacBook and on both phones' Camera pages, the MacBook as the host (the GAN 12 ui, signed in, Upload
sessions and Diagnostics on) with its FaceTime camera and the USB webcam (the Logitech C930e, on a
stand of its own) both on, and the ThinkPhone and the Moto g60 as its cameras (the same account, each
on its tripod and plugged in, no name typed in Settings → This device), all on the home Wi-Fi;
"Record remote cameras", "Live preview from phones" and "Pictures from phones" on "Same size as mine"
(Camera settings → Cameras), "Keep the camera's modes", "Measure the motion during solves" and
"Restart the recording when its latency drifts" on (all the defaults); the lamp on. Go through the
items in this order, in one session but for the uploads, among the day's first 500 attempts on the
rig (with four cameras the MacBook reaches the diagnostics' cap of 12,000 events at about 600 attempts
in a day, and records nothing but errors after it, `docs/DIAGNOSTICS.md`); the "After T5.1" to "After
T5.6" items above are the detail of each part, and the known limitations in `README.md` are
expected. The events say
most of it (`docs/DIAGNOSTICS.md`, "After T5"); write down what they cannot show, next to the item,
with the device and what happened. The coordinator then reads the round with `npm run round-report`
and fills the cells of `docs/DEVICES.md` it measures: the MacBook's capture latency over a session,
the MacBook with two cameras, the USB webcam's and the Moto g60's rows.

The round is phase 5's brief: the two sessions of 2026-10-09, in which the Moto g60's focus went
manual by itself at solve 31 and blurred twenty solves before it was seen in a tile the size of a
stamp, a phone ran hot, and the MacBook's frames came 75 ms later from the 38th attempt with no sign
in the app; and the second phone's clips that never came, and the USB webcam beside the FaceTime
camera, of 2026-10-15. Four cameras, eight clips in every attempt.

- [ ] The rig paired (5.4.1): in Camera settings on the MacBook, both cameras' switches on, `laptop`
  (the FaceTime camera, first in the list) and `laptop-2` (the webcam), each with its framing
  rectangle drawn around the cube and the hands; Add camera and the QR code scanned with the
  ThinkPhone, then Add camera again and the Moto g60: the Cameras list names them `phone-rear ·
  <model>` and `phone-rear-2 · <model>` (in the order they paired), each phone's Camera page says
  "you are … here", and each phone's framing rectangle is drawn there. On the Timer page, four
  pictures of one size, the MacBook's two first, each with its caption over its corner and its line
  under it: two to a row beside the time in a window of 1,552 px or more, one under the other in a
  narrower one. Write the window's width, whether the four pictures were the same size, and the
  model each phone's entry names.
- [ ] The four sync checks (5.4.2): the FaceTime camera's, due by itself before the first scramble;
  then, from the lines under the pictures, one at a time, `laptop-2`'s and each phone's ("Sync: …
  has no check in this session", then Sync check): all four pass. Write the four lags
  (`docs/DEVICES.md`: the FaceTime camera 20 to 40 ms, the webcam 177 ms, the ThinkPhone's rear
  camera 25 ms, the Moto g60 about 30 ms by its video against 37 to 92 ms by its checks of
  2026-10-09).
- [ ] The controls from the MacBook (5.4.3), on each phone in turn (Camera settings → Cameras → the
  phone's "Camera controls"): Focus → Manual, and the Distance slider until the cube is sharp on the
  phone's picture, then two minutes without touching anything (no red word on its line, nothing on
  its Camera page); then the Zoom slider (its picture zooms) and back; the Torch on for 5 s and off
  (on the Moto g60 the torch resets the focus, which the phone sets back by itself within 4 s); then
  Reset to auto (the phone's camera opens again, every control automatic). Write anything a panel
  said in red, and the two numbers beside the distance on the Moto g60's panel ("the camera reports
  …").
- [ ] A drift provoked (5.4.4): on the Moto g60, its focus automatic again, the console line of
  "After T5.2" through `chrome://inspect` (its focus set to manual behind the app's back): within 4 s
  the phone sets it back and its Camera page says "The camera set the focus to manual by itself: set
  back to continuous.", and the MacBook's line under its picture says "focus went manual on the
  phone" in red for a moment. Write what each device said.
- [ ] Forty solves or more (5.4.5) in the same session, as on 2026-10-09 (a pause of a few minutes
  is fine, New session is not): every solve's badge says "8 clips" and nothing is noted missing in
  the session; the clip viewer of one attempt has four tiles in a 2×2, from `laptop` to
  `phone-rear-2 · <model>`, for each of its two buttons, and plays them as one. Write the attempts whose badge
  said fewer than eight.
- [ ] The health lines (5.4.6) over twenty minutes or more of those solves, a glance at each phone's
  line after each set: its frame rate, its battery (`charging`), and the `pressure …` word where its
  Chrome has the Compute Pressure API (the Moto g60's has none: whether the ThinkPhone's has is the
  round's to tell); `hot: the frame rate dropped` if its frame rate fell. If a pressure word in amber
  or red, or `hot`, comes: the heat routine of `README.md`, "The desk rig" (the live preview off:
  "Pictures from phones" on "Small tiles" and "Live preview from phones" off; the phone's screen
  dimmed; its stand away from the lamp; a break before the next set), and write whether the word
  went. At the end, write each phone's temperature by hand (cool, warm, hot).
- [ ] The latency words (5.4.7) over the forty solves: after each solve, a glance at the four lines
  for `latency +… ms`, `motion lag … ms (check …)` and `restarted`, in amber ("After T5.3" says what
  each means and what to do; a line without them is the good outcome), and `encodes N of M fps` on a
  MacBook camera's line ("After T5.5": lower that camera's resolution). Write the attempt numbers
  where a word came and where it went, and on which camera; nothing otherwise.
- [ ] The uploads (5.4.8), Upload sessions on: once the solves are done, the Sessions page says Up to
  date (an attempt of eight clips is eighteen files with `gyro.json`, about 85 MB, nineteen with
  `session.json`), and no "Paused until …" for the quota came. Write how many attempts the day had
  on all the devices: the coordinator compares the day's count in `users/{uid}.quota` with the 8,000
  files and 40 GB of the day's quota.

## After T6.1 — the clip viewer as a grid

On https://shermam.github.io/cubetrace/ once its footer names a commit after T6.1, on the MacBook with
its two cameras on and checked, a phone paired and checked if at hand.

- [ ] Three solves; open one from its badge: a tile per camera, the solve. Play (Space): the tiles
  play as one, a turn of the cube at the same moment in all, the highlighted move and the 3D cube with
  them. Write whether a tile stutters or stays behind after the first second, and which; then the same
  at 0.25×, where a difference of a frame shows best.
- [ ] Pause at a fast turn and step with `.` and `,`: each press shows the next or the previous frame of
  the fastest camera. A click on a move and a drag of the bar move every tile.
- [ ] The Scramble button switches every tile. Sound: the laptop's is heard at first; none, and the
  phone's if its clips have sound. A double click on a tile fills the screen, and again (or Esc) comes
  back.
- [ ] With the viewer open on the Timer page, Space, N, Delete and Esc do nothing to the timer (Esc
  closes the viewer).

## After N2b — the native camera in the rig

The laptop as the host, on https://shermam.github.io/cubetrace/ with its camera on, and the native app from
CI's APK on the Moto g60 (`adb install -r`), signed in to the same account, on its tripod and its charger, both on
one Wi-Fi. The web Camera page closed on that phone: only one of the two can have its camera.

- [ ] The typed code: on the laptop, Camera settings → Cameras → Add camera; on the phone, **Pair**, the eight
  characters typed (lower case, with a space), Pair. Within a few seconds the phone says "A camera of <laptop>:
  you are phone-rear here" and its button beside Lock says "In the rig"; the laptop lists it as recording, at about
  120 fps, with a picture every 2 s, the right way up. Write how long it took.
- [ ] The turn: paired with the phone upright in the hand, then mounted in landscape: within a few seconds the
  picture on the laptop is the right way up again, and so are the clips of the solves below in the viewer.
- [ ] The clock: the phone's line goes from "clock syncing…" to "clock synced" within half a minute, with a round
  trip of some ms. (The offset is a huge number, by design: the phone counts from its boot.)
- [ ] The focus: the cube held still where it is solved, then on the laptop the phone's Focus set to Manual: the
  phone says what the camera did ("locked: …" in its log, "the camera does NOT hold its focus" on the screen if
  it does not). Write whether the picture is sharp and stays so.
- [ ] The sync check of `phone-rear`, from the line under its picture (Start anyway: the app has no rectangle). It
  passes. Write the lag and the spread: the lag is expected **under** the 30 ms of this phone's browser, since the
  clips are timed by the sensor itself.
- [ ] Five solves: each has the phone's two clips within seconds of its end, and the phone's "clips waiting" goes
  back to none. In the viewer the phone's tile plays in step with the laptop's and the 3D cube. Write how long the
  clips take to come (a 20 s solve is about 30 MB), and whether a tile stays behind.
- [ ] One attempt exported, or its folder: `phone-rear.solve.frames.json` has intervals of about 8.3 ms, and both
  `t0HostMs` and `t0RemoteMs`; the attempt is uploaded with all its files.
- [ ] The Wi-Fi of the phone off right after a solve, and on after 20 s: "calling the host again…", then connected
  without a new code, and the clip comes.
- [ ] The app sent to the background and back: the laptop says not recording, then recording again, and its panel
  of the phone's controls is back (not "this phone's build has no remote controls"); a solve after it has its clips.
- [ ] Leave on the phone: the laptop's list loses it at once, and the phone's recording ends by itself. Then **Pair
  → Scan the QR code** with a new code (the first scan may download Google's scanner, and needs the network).
- [ ] Twenty minutes of solves: the frames lost and the heat are in the events (`recording.minute`), so nothing to
  write but whether the phone is hot by hand, and any attempt without the phone's clips.

## After N3 — the native camera by daylight

The round that decides the `v0.6.0` tag. By day, the desk in plenty of light: the first native session was at
night, with the exposure at its limit (8.23 ms, ISO 1600) and the focus hunting. The laptop as the host, on
https://shermam.github.io/cubetrace/ once its footer reads `cubetrace 0.6.0 · <commit>`, with its two cameras on;
the native app of the same version (Actions → Android → Run workflow on `main`, since a new version alone does not
build one; then `adb install -r`), on both Moto g60s, each on its
stand and its charger, signed in to the host's account; all on one Wi-Fi, and cubetrace closed in the phones'
Chrome. Nothing to pull by hand: the frame rates, the drops, the temperatures and the transfers are in the events.

- [ ] The two phones paired one after the other: `phone-rear` and `phone-rear-2`, each at about 120 fps in the
  laptop's list, both clocks synced within half a minute. Neither goes back to "clock syncing…" during the session
  unless the phone slept or lost the Wi-Fi: write when one does.
- [ ] Lock, from the laptop: the cube held still where it is solved, then each phone's Focus set to Manual (Camera
  settings → Cameras → Camera controls). The picture is sharp, and still sharp after ten solves; the phone does not
  say "the camera does NOT hold its focus". Write each phone's answer.
- [ ] The sync check of each camera, the phones' from the lines under their pictures. Write the lags and spreads:
  the g60's was −40 ms ± 63 at night, and the spread stays that wide, since the check sees 30 pictures a second.
- [ ] Thirty minutes paired, solving: every attempt gets the clips of all four cameras (eight). Write whether each
  phone is hot by hand at the end, and any attempt without a phone's clips.
- [ ] A fast cadence, within those: ten solves in a row, the next scramble begun at once. Write the most clips each
  phone says are waiting, and how long after the tenth solve the last one is in (a 20 s solve took 13 s to come
  with one phone).
- [ ] The viewer, on three of those solves: the phones' tiles are upright (their files carry a turn of 180° when the
  phone is mounted that way round) and in step with the laptop's and the 3D cube, at 1× and at 0.25×; their captions
  say about 120 fps; `.` and `,` step by one of their frames, a small move of the hands each time. Write whether a
  phone's tile stutters while it plays at 1×.
- [ ] The session's file: Leave on both phones, and the page left open and online for three minutes more. The
  coordinator then finds `session.json` in the bucket beside the attempts.

## After N4 — the capture mode from both sides, and the heat

By day, both Moto g60s paired as in "After N3", with the APK that the Android workflow built from N4's merge
(`adb install -r`; no uninstall) and the laptop on the page of the same commit. One phone, B, **off its charger** from
the start, its battery full; the other, A, on its charger as before. Nothing to pull by hand.

- [ ] The laptop's line under each phone's picture ends with a temperature, the same as on that phone's screen. Write
  both at the start and after twenty minutes. The one that reaches 45 °C turns amber ("45.0 °C: hot"): write which
  phone, after how long, and whether it is hot by hand.
- [ ] Five solves at 1080p120.
- [ ] Phone A, **from its own screen**, between two attempts: the button `1080p120`. It says `720p240`, and within a few
  seconds "recording … for the host" again, with nothing else touched. The laptop's line then says about 240 fps, and
  its panel of the phone (Camera settings → Cameras → Camera controls) `1280 × 720, 240 fps`.
- [ ] Phone B, **from the laptop**: Capture → Mode on its panel, `1280 × 720, 240 fps`. The panel waits, then shows the
  new mode with no error; the phone's button says `720p240`. Write how long it took.
- [ ] A sync check of each phone, and five solves. Every attempt has both phones' clips. In the viewer their tiles say
  about 240 fps, are upright and in step with the laptop's; `.` and `,` step by one of their frames. Write how the
  picture compares with 1080p120: the light, the blur in a fast turn, the detail.
- [ ] One change of mode in the middle of a solve, from the laptop. The attempt's clip of that phone is shorter than the
  others (the longer part of the solve on one side of the change), and the next attempt's is whole.
- [ ] Lock on phone A (Focus: Manual) at 720p240: the picture stays sharp over the five solves.
- [ ] Back to 1080p120 on both, from the laptop, and a last solve.
- [ ] Leave on both, the phones online for a minute: the coordinator reads the drops and the encoder's queue of each
  mode in the CSVs.

## After T6.2 — the sound in step

A new session on the MacBook, on the page of T6.2's merge, both of its cameras on, "Record audio" on, headphones or
speakers with a cable (a Bluetooth pair adds its own delay, which the viewer makes up for only as far as Chrome says it).

- [ ] Start with both cameras off, then turn both on within the same second (or reload the page with both left on: they
  start together). Write which.
- [ ] A sync check of the laptop's camera, then five solves.
- [ ] Open three of them in the clip viewer, the sound on `laptop`. At 1×, the clicks fall on the turns, from the first
  turn on. At 0.25× too: after Play, a jump or a change of speed the sound takes a moment to come.
- [ ] Pause in the middle of a solve: the sound stops with the picture, and nothing is heard after. Drag the bar while it
  plays, and choose Sound → none: the same.
- [ ] One solve of the day session of 2026-12-31, for comparison: its clicks still come before the turns, since its record
  has no `audioLagMs`.
- [ ] Nothing to write down of the lags: the coordinator reads `audioLagMs`, `audioLagZ` and `audioLagCostMs` in
  `clip.saved`. The laptop's solve clips should be within ±60 ms; several scramble clips will have none, which is no
  failure (`docs/DATA-MODEL.md` §7).
