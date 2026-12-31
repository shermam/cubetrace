package io.github.shermam.cubetrace.camera

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.pm.PackageManager
import android.graphics.Color
import android.hardware.camera2.CameraManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.InputType
import android.view.Gravity
import android.view.OrientationEventListener
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.TextView
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import io.github.shermam.cubetrace.camera.core.CaptureMode
import io.github.shermam.cubetrace.camera.core.EncoderChoice
import io.github.shermam.cubetrace.camera.core.LockControl
import io.github.shermam.cubetrace.camera.core.MinuteMeter
import io.github.shermam.cubetrace.camera.core.Reading
import io.github.shermam.cubetrace.camera.core.SoakReport
import io.github.shermam.cubetrace.camera.core.SoakRow
import io.github.shermam.cubetrace.camera.core.decimal
import io.github.shermam.cubetrace.camera.core.fact
import io.github.shermam.cubetrace.camera.core.hotBattery
import io.github.shermam.cubetrace.camera.core.rig.RigSession
import io.github.shermam.cubetrace.camera.core.stoppedFacts
import io.github.shermam.cubetrace.camera.core.thermalName
import java.io.File

/** The app's one screen: the preview, the meter over it, the mode and Record. */
class MainActivity : Activity(), SurfaceHolder.Callback, CaptureEngine.Listener {
    private lateinit var preview: SurfaceView
    private lateinit var status: TextView
    private lateinit var modeButton: Button
    private lateinit var lockButton: Button
    private lateinit var recordButton: Button
    private lateinit var accountLine: TextView
    private lateinit var signButton: Button
    private lateinit var sendButton: Button
    private lateinit var settings: Settings
    private lateinit var diagnostics: Diagnostics
    private lateinit var rig: Rig
    private lateinit var rigRow: View
    private lateinit var rigLine: TextView
    private lateinit var pairButton: Button
    private lateinit var orientation: OrientationEventListener

    private var camera: RearCamera? = null
    private var mode: CaptureMode? = null
    private var engine: CaptureEngine? = null

    private var started = false
    private var surfaceReady = false

    /** The capture failed: not tried again until the person asks (the mode button, or coming back). */
    private var broken = false
    private var stopping = false

    /** The recording that runs, or finishes, is the rig's: into the ring, begun and ended by the pairing. */
    private var forRig = false

    /** Until then no recording of the rig's begins again by itself, after one that failed. */
    private var rigHeldMs = 0L
    private val main = Handler(Looper.getMainLooper())

    /** Why the recording that is finishing ended, when it was not the person nor the pairing: `mode`. */
    private var endedBy: String? = null

    /** The mode before, until the camera has recorded in the one it was changed to; the rig's alone. */
    private var modeBefore: CaptureMode? = null

    /** The camera streams: Record can start. */
    private var ready = false

    /** What stopped the recording that is finishing, if it stopped by itself. */
    private var trouble: String? = null
    private var deviceRotation = 0

    /**
     * The rig's recording lasts as long as the pairing, and the phone is often paired in the hand and mounted
     * after: once it has stayed turned, the clips turn with it.
     */
    private val turnRig =
        Runnable {
            if (forRig) {
                engine?.turn(deviceRotation)
                rig.onTurned(deviceRotation)
            }
        }

    /** What the events say of the capture: the encoder in use, null with the camera off, why it goes off. */
    private var encoder: String? = null
    private var offWhy: String? = null
    private var minutes: MinuteMeter? = null
    private var lockSaid = LockControl.Stage.UNLOCKED

    /** One object, by which this screen knows whether the diagnostics still speak to it. */
    private val accountChanged: () -> Unit = {
        showAccount()
        showRig()
    }
    private val modeAsked: (String) -> Unit = ::toMode
    private val rigChanged: () -> Unit = {
        showRig()
        followRig()
        showButtons()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // A soak is half an hour without a touch, and a dark screen ends it.
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        settings = Settings(this)
        diagnostics = (application as CameraApp).diagnostics
        rig = (application as CameraApp).rig
        buildViews()
        orientation =
            object : OrientationEventListener(this) {
                override fun onOrientationChanged(degrees: Int) {
                    // Lying flat it does not know: the last one holds.
                    if (degrees == ORIENTATION_UNKNOWN) return
                    val rotation = (degrees + 45) / 90 % 4 * 90
                    if (rotation == deviceRotation) return
                    deviceRotation = rotation
                    main.removeCallbacks(turnRig)
                    main.postDelayed(turnRig, TURN_SETTLES_MS)
                }
            }
    }

    override fun onStart() {
        super.onStart()
        started = true
        broken = false
        diagnostics.setBackground(false)
        diagnostics.onChange = accountChanged
        rig.onChange = rigChanged
        rig.onMode = modeAsked
        showAccount()
        showRig()
        orientation.enable()
        if (granted()) {
            reconcile()
        } else {
            requestPermissions(arrayOf(Manifest.permission.CAMERA), 0)
        }
    }

    override fun onStop() {
        started = false
        orientation.disable()
        reconcile()
        // Closed with Back and opened again at once, the new screen starts before this one stops.
        if (diagnostics.onChange === accountChanged) {
            diagnostics.onChange = null
            rig.onChange = null
            rig.onMode = null
            diagnostics.setBackground(true)
        }
        super.onStop()
    }

    override fun onDestroy() {
        // Closed for good, not only left: without a screen there is no camera for the host.
        if (isFinishing && rig.onChange == null) rig.leave("the app closed")
        super.onDestroy()
    }

    override fun onRequestPermissionsResult(code: Int, permissions: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(code, permissions, results)
        reconcile()
    }

    override fun surfaceCreated(holder: SurfaceHolder) = Unit

    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
        surfaceReady = true
        val engine = engine
        if (engine == null) reconcile() else attach(engine)
    }

    override fun surfaceDestroyed(holder: SurfaceHolder) {
        surfaceReady = false
        // The surface is gone when this returns.
        engine?.setWindow(null, 0, 0)
    }

    /** Opens, closes or changes the capture into what the screen asks for. */
    private fun reconcile() {
        val wanted = started && granted() && !broken
        val running = engine
        when {
            running != null && (!wanted || running.mode != mode || running.choice != choice(running.mode)) -> {
                if (offWhy == null) {
                    offWhy =
                        when {
                            broken -> "error"
                            !wanted -> "background"
                            running.mode != mode -> "mode"
                            else -> "encoder"
                        }
                }
                if (running.recording && offWhy == "mode") endedBy = "mode"
                running.close()
            }
            running == null && wanted && surfaceReady -> open()
        }
        showButtons()
    }

    private fun open() {
        val rear =
            camera ?: try {
                RearCamera.find(getSystemService(CameraManager::class.java))
            } catch (e: Exception) {
                return onError("camera", "The cameras cannot be read: ${e.message}")
            }
        camera = rear
        val chosen = mode ?: rear?.modes?.firstOrNull()
        if (rear == null || chosen == null) {
            return onError("camera", "This phone lists no rear camera of 1080p to record with.")
        }
        mode = chosen
        try {
            engine = CaptureEngine(this, rear, chosen, choice(chosen), this, rig.tap).also(::attach)
            status.text = "${chosen.label}: opening the camera"
        } catch (e: RuntimeException) {
            onError("camera", "The capture does not start: ${e.message}")
        }
    }

    private fun attach(engine: CaptureEngine) {
        val frame = preview.holder.surfaceFrame
        engine.setWindow(preview.holder.surface, frame.width(), frame.height())
    }

    private fun nextMode() {
        val modes = camera?.modes.orEmpty()
        changeMode(if (modes.isEmpty()) mode else modes[(modes.indexOf(mode) + 1) % modes.size])
        // Of one mode alone, the button only opens again a camera that failed.
        if (switching()) rig.onModeChange()
    }

    /** The host asks for a mode: what answers it is the camera opened, or its failure. */
    private fun toMode(id: String) {
        val asked = camera?.modes?.firstOrNull { it.id == id }
        if (switching()) return rig.onModeRefused("The phone is changing its mode: wait until its camera is back.")
        if (asked == null || !ready) {
            return rig.onModeFailed("The phone could not change its mode: its camera was not ready.")
        }
        changeMode(asked)
        // It was in that one already: the host asked before it was told.
        if (!switching()) rig.onModeFailed("The phone is in $id already.")
    }

    /**
     * Opens the camera again in [to]. The rig's recording ends with the old engine and begins again with the
     * new one, by itself ([followRig]), each a take of its own in the ring.
     */
    private fun changeMode(to: CaptureMode?) {
        Trace.i("mode change: ${mode?.label} to ${to?.label}")
        modeBefore = mode.takeIf { rig.joined && ready && to != mode }
        mode = to
        broken = false
        reconcile()
    }

    /** The camera is closing, to be opened in another mode. */
    private fun switching() = engine?.let { it.mode != mode } == true

    private fun choice(mode: CaptureMode) = settings.encoder(mode)

    /** The encoder's format, for every mode, and this mode's bitrate; a change opens the camera again. */
    private fun chooseEncoder() {
        val mode = mode ?: return
        val now = choice(mode)
        val formats = radios(listOf("HEVC", "H.264"), if (now.hevc) 0 else 1)
        val rates = radios(EncoderChoice.MBPS.map { "$it Mbps" }, EncoderChoice.MBPS.indexOf(now.mbps))
        val pad = (20 * resources.displayMetrics.density).toInt()
        val form =
            LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(pad, pad, pad, 0)
                addView(TextView(context).apply { setText(R.string.encoder_format) })
                addView(formats)
                addView(TextView(context).apply { text = getString(R.string.encoder_bitrate, mode.label) })
                addView(rates)
            }
        AlertDialog.Builder(this)
            .setTitle(R.string.encoder)
            .setView(ScrollView(this).apply { addView(form) })
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(android.R.string.ok) { _, _ ->
                val mbps = EncoderChoice.MBPS.getOrElse(rates.checkedRadioButtonId) { now.mbps }
                val chosen = EncoderChoice(hevc = formats.checkedRadioButtonId == 0, mbps = mbps)
                if (chosen != now && engine?.recording != true) {
                    Trace.i("${mode.label}: encoder setting $now to $chosen")
                    settings.setEncoder(mode, chosen)
                    broken = false
                    reconcile()
                }
            }.show()
    }

    /** Radio buttons whose ids are their places in [labels]. */
    private fun radios(labels: List<String>, checked: Int) =
        RadioGroup(this).apply {
            labels.forEachIndexed { index, label ->
                addView(
                    RadioButton(context).apply {
                        id = index
                        text = label
                    },
                )
            }
            if (checked >= 0) check(checked)
        }

    private fun toggleLock() {
        val engine = engine ?: return
        engine.setLocked(!engine.lockStage.locked)
    }

    override fun onLock(stage: LockControl.Stage) {
        rig.onLock(stage)
        // The steps on the way are the log's.
        if (stage != lockSaid && (stage.settled || !stage.locked)) {
            lockSaid = stage
            diagnostics.record("recording.lock", "stage" to stage.fact)
        }
        if (engine?.recording != true) {
            status.text = "${mode?.label}: " +
                when (stage) {
                    LockControl.Stage.UNLOCKED -> "focus, exposure and white balance in auto"
                    LockControl.Stage.MANUAL -> "locked, with manual focus"
                    LockControl.Stage.HELD -> "locked, the autofocus held"
                    LockControl.Stage.NOT_HELD -> "the camera does NOT hold its focus"
                    else -> "locking"
                }
        }
        showButtons()
    }

    private fun toggleRecording() {
        if (!granted()) return requestPermissions(arrayOf(Manifest.permission.CAMERA), 0)
        val engine = engine ?: return
        if (engine.recording) {
            stopping = true
            engine.stopRecording()
        } else {
            val folder = engine.record(deviceRotation) ?: return showButtons()
            forRig = false
            sayRecording(engine, folder)
            status.text = "${engine.mode.label}: recording"
        }
        showButtons()
    }

    /** Records into the ring while the phone is a camera of the rig, and no longer. */
    private fun followRig() {
        val engine = engine ?: return
        if (engine.recording) {
            if (forRig && !rig.joined && !stopping) {
                stopping = true
                engine.stopRecording()
            }
            return
        }
        // A recording that has stopped is not over until its files are closed: `onFinished` comes back here.
        if (!rig.joined || !ready || broken || minutes != null) return
        val waitMs = rigHeldMs - SystemClock.elapsedRealtime()
        if (waitMs > 0) {
            main.postDelayed(::followRig, waitMs + 1)
            return
        }
        forRig = true
        val folder = engine.record(deviceRotation, rig.ring) ?: return
        rig.onRecording(true, deviceRotation)
        sayRecording(engine, folder)
        showButtons()
    }

    private fun sayRecording(engine: CaptureEngine, folder: File) {
        val mode = engine.mode
        diagnostics.recording = true
        minutes = MinuteMeter(mode.intervalNs)
        diagnostics.record(
            "recording.started",
            "camera" to "phone-rear",
            "segment" to if (forRig) "rig" else "soak",
            "codec" to encoder?.substringBefore(","),
            "bitrate" to engine.choice.mbps * 1_000_000,
            "width" to mode.width,
            "height" to mode.height,
            "fps" to mode.fps,
            "folder" to folder.name,
        )
    }

    override fun onStreaming(encoder: String) {
        this.encoder = encoder
        offWhy = null
        lockSaid = LockControl.Stage.UNLOCKED
        engine?.mode?.let {
            diagnostics.record(
                "camera.on",
                "mode" to it.label,
                "width" to it.width,
                "height" to it.height,
                "fps" to it.fps,
                "encoder" to encoder,
                "batch" to it.burst,
            )
        }
        status.text = "${mode?.label}: ready\n$encoder"
        ready = true
        engine?.let { engine -> camera?.let { rig.onCamera(engine, it, encoder) } }
        followRig()
        showButtons()
    }

    override fun onRow(row: SoakRow, droppedShare: Double, files: Int) {
        // Still recording past the time in which a stream that fell silent is found out: the mode is good.
        if (row.second >= MODE_PROVEN_S && row.encodedFrames > 0 && endedBy == null && !switching()) modeBefore = null
        if (forRig) rig.onFps(row.sensorFps)
        minutes?.add(row, files, engine?.lockStage ?: LockControl.Stage.UNLOCKED)?.let {
            diagnostics.record("recording.minute", it)
        }
        val time = "${row.second / 60}:${(row.second % 60).toString().padStart(2, '0')}"
        status.text =
            listOf(
                "${mode?.label}: recording $time, " + if (forRig) "for the host" else "$files files closed",
                "sensor ${number(row.sensorFps, 2)} fps, encoded ${row.encodedFrames}",
                "dropped ${row.dropped}, in all ${decimal(droppedShare * 100, 3)} %",
                "encoder ${reading(row.encoderMs)}, from the sensor ${reading(row.sensorToOutputMs)}, " +
                    "queue ${row.queueMax ?: "–"}",
                "thermal ${thermalName(row.thermal)}, battery ${row.batteryPercent ?: "–"} %, " +
                    "${number(row.batteryCelsius, 1)} °C" + if (hotBattery(row.batteryCelsius)) ": HOT" else "",
                "read back ${row.readBacks}/s, ${reading(row.readBackMs)}",
                "focus ${number(row.readings?.focusDioptres, 2)} dioptres, " +
                    "${number(row.readings?.exposureMs, 2)} ms, ISO ${row.readings?.iso ?: "–"}, " +
                    if (engine?.lockStage?.locked == true) "locked" else "auto",
                "motion ${number(row.picture?.motionMean, 2)}, sharpness ${number(row.picture?.sharpness, 0)}",
            ).joinToString("\n")
    }

    override fun onFinished(report: SoakReport, folder: File) {
        minutes?.rest()?.let { diagnostics.record("recording.minute", it) }
        minutes = null
        val files = folder.listFiles().orEmpty()
        // The rig's ends with the pairing, whoever ended that.
        val why = if (!stopping) endedBy ?: "background" else if (forRig) "rig" else "person"
        endedBy = null
        if (forRig) rig.onRecording(false)
        forRig = false
        diagnostics.record(
            "recording.stopped",
            stoppedFacts(report, why, folder.name, files.size, files.sumOf { it.length() }),
        )
        diagnostics.queueRecording(folder)
        diagnostics.recording = false
        stopping = false
        // What stopped it stays on the screen, over the report.
        status.text = (listOfNotNull(trouble, folder.path) + report.lines()).joinToString("\n")
        trouble = null
        reconcile()
        followRig()
    }

    override fun onRecordingError(message: String) {
        diagnostics.error("recorder", message)
        if (rig.joined) {
            rigHeldMs = SystemClock.elapsedRealtime() + RIG_RETRY_MS
            if (engine?.recording != true) main.postDelayed(::followRig, RIG_RETRY_MS + 1)
        }
        stopping = engine?.recording == true
        if (stopping) trouble = message
        status.text = message
        showButtons()
    }

    override fun onError(where: String, message: String) {
        diagnostics.error(where, message)
        broken = true
        modeBefore?.let {
            // Nobody is at the phone to undo a mode its camera does not open in.
            Trace.i("mode change: back to ${it.label}")
            mode = it
            modeBefore = null
            rig.onModeFailed("The camera did not open in the mode asked for, and goes back to ${it.id}: $message")
        }
        // A camera of the rig is on a tripod with nobody at its screen: it tries again by itself.
        main.postDelayed({
            if (broken && rig.joined) {
                broken = false
                reconcile()
            }
        }, RIG_RETRY_MS)
        if (engine?.recording == true) trouble = message
        status.text = message
        reconcile()
    }

    override fun onClosed() {
        if (encoder != null) diagnostics.record("camera.off", "why" to (offWhy ?: "system"))
        encoder = null
        offWhy = null
        engine = null
        ready = false
        rig.onCameraOff()
        reconcile()
    }

    private fun granted() = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

    private fun showButtons() {
        val recording = engine?.recording == true
        if (!granted()) {
            status.setText(R.string.camera_needed)
            recordButton.setText(R.string.allow_camera)
        } else {
            recordButton.setText(
                when {
                    stopping && recording -> R.string.finishing
                    rig.joined -> R.string.in_rig
                    recording -> R.string.stop
                    else -> R.string.record
                },
            )
        }
        recordButton.isEnabled = !granted() || (ready && !broken && !(stopping && recording) && !paired())
        val stage = engine?.lockStage ?: LockControl.Stage.UNLOCKED
        lockButton.setText(
            when {
                !stage.locked -> R.string.lock
                stage.settled -> R.string.unlock
                else -> R.string.locking
            },
        )
        lockButton.isEnabled = ready && !broken
        modeButton.text = mode?.label.orEmpty()
        // The rig's recording follows the mode; a soak is of one. One change at a time.
        modeButton.isEnabled =
            granted() && (!recording || forRig) && (!rig.joined || broken || (ready && !switching() && !stopping))
        modeButton.visibility = if (mode == null) View.INVISIBLE else View.VISIBLE
        // Google's sign-in opens over the app, which would end a recording.
        signButton.isEnabled = !recording
        // So does the code scanner's screen; and a soak is not the rig's to take over.
        pairButton.isEnabled = !recording || rig.joined
    }

    private fun showRig() {
        val view = rig.view
        rigRow.visibility = if (diagnostics.account.uid != null || rig.joined) View.VISIBLE else View.GONE
        pairButton.setText(if (paired()) R.string.leave else R.string.pair)
        val clock = view.clock
        rigLine.text =
            when (view.state) {
                RigSession.State.IDLE -> getString(R.string.not_paired)
                RigSession.State.CHECKING -> getString(R.string.checking_code)
                RigSession.State.JOINING -> listOfNotNull(getString(R.string.joining), view.problem).joinToString("\n")
                RigSession.State.RECONNECTING -> getString(R.string.reconnecting)
                RigSession.State.CONNECTED ->
                    listOfNotNull(
                        getString(R.string.camera_of, view.host) +
                            view.label?.let { ": " + getString(R.string.label_here, it) }.orEmpty(),
                        when {
                            clock == null -> getString(R.string.clock_waiting)
                            else ->
                                getString(
                                    if (clock.converged) R.string.clock_synced else R.string.clock_syncing,
                                    decimal(clock.rttMs, 1),
                                    decimal(clock.offsetMs, 1),
                                )
                        },
                        view.pendingClips.takeIf { it > 0 }?.let { getString(R.string.clips_waiting, it) },
                    ).joinToString("\n")
                else -> view.problem ?: getString(R.string.left)
            }
    }

    private fun paired() = rig.joined || rig.view.state == RigSession.State.CHECKING

    /** Asks for the code, typed or scanned; or leaves the session. */
    private fun togglePairing() {
        if (paired()) return rig.leave()
        val pad = (20 * resources.displayMetrics.density).toInt()
        val code =
            EditText(this).apply {
                setHint(R.string.code_hint)
                inputType =
                    InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS or
                    InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
            }
        AlertDialog.Builder(this)
            .setTitle(R.string.pair_title)
            .setMessage(R.string.pair_message)
            .setView(FrameLayout(this).apply {
                setPadding(pad, 0, pad, 0)
                addView(code)
            })
            .setNegativeButton(android.R.string.cancel, null)
            .setNeutralButton(R.string.scan) { _, _ -> scanCode() }
            .setPositiveButton(R.string.pair) { _, _ -> join(code.text.toString()) }
            .show()
    }

    /** Google Play services' own scanner: its screen covers the app, whose camera is closed meanwhile. */
    private fun scanCode() {
        val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
        GmsBarcodeScanning.getClient(this, options)
            .startScan()
            .addOnSuccessListener { join(it.rawValue.orEmpty()) }
            .addOnFailureListener {
                Trace.i("rig: the code scanner failed: $it")
                rigLine.text = getString(R.string.scan_failed, it.message)
            }
    }

    private fun join(code: String) {
        if (engine?.recording == true) return
        if (!rig.join(code)) rigLine.setText(R.string.not_a_code)
    }

    private fun showAccount() {
        val account = diagnostics.account
        val signedIn = account.uid != null
        accountLine.text =
            listOfNotNull(
                when {
                    !account.available -> getString(R.string.no_account)
                    signedIn -> account.email ?: getString(R.string.signed_in)
                    else -> getString(R.string.signed_out)
                },
                diagnostics.lastSending,
            ).joinToString("\n")
        signButton.setText(if (signedIn) R.string.sign_out else R.string.sign_in)
        signButton.visibility = if (account.available) View.VISIBLE else View.GONE
        sendButton.visibility = if (signedIn) View.VISIBLE else View.GONE
    }

    private fun toggleAccount() {
        if (diagnostics.account.uid == null) return diagnostics.signIn(this)
        if (!paired()) return diagnostics.signOut()
        // The pairing is the account's: its document is marked closed before the account goes.
        rig.leave("signed out") { diagnostics.signOut() }
    }

    private fun reading(value: Reading) = "${number(value.median, 1)} / ${number(value.p95, 1)} ms"

    private fun number(value: Double?, digits: Int) = value?.let { decimal(it, digits) } ?: "–"

    private fun buildViews() {
        val density = resources.displayMetrics.density
        val pad = (12 * density).toInt()
        preview = SurfaceView(this).apply { holder.addCallback(this@MainActivity) }
        status =
            TextView(this).apply {
                setTextColor(Color.WHITE)
                setBackgroundColor(Color.argb(140, 0, 0, 0))
                setPadding(pad, pad, pad, pad)
                textSize = 14f
            }
        modeButton =
            Button(this).apply {
                setOnClickListener { nextMode() }
                setOnLongClickListener {
                    if (engine?.recording != true) chooseEncoder()
                    true
                }
            }
        lockButton = Button(this).apply { setOnClickListener { toggleLock() } }
        recordButton = Button(this).apply { setOnClickListener { toggleRecording() } }
        val buttons =
            LinearLayout(this).apply {
                gravity = Gravity.CENTER
                addView(modeButton)
                addView(lockButton)
                addView(recordButton)
            }
        accountLine =
            TextView(this).apply {
                setTextColor(Color.WHITE)
                textSize = 14f
            }
        signButton = Button(this).apply { setOnClickListener { toggleAccount() } }
        sendButton =
            Button(this).apply {
                setText(R.string.send_diagnostics)
                setOnClickListener { diagnostics.sendLog() }
            }
        val account =
            LinearLayout(this).apply {
                gravity = Gravity.CENTER_VERTICAL
                setBackgroundColor(Color.argb(140, 0, 0, 0))
                setPadding(pad, 0, pad, 0)
                addView(accountLine, LinearLayout.LayoutParams(0, WRAP, 1f))
                addView(signButton)
                addView(sendButton)
            }
        rigLine =
            TextView(this).apply {
                setTextColor(Color.WHITE)
                textSize = 14f
            }
        pairButton = Button(this).apply { setOnClickListener { togglePairing() } }
        rigRow =
            LinearLayout(this).apply {
                gravity = Gravity.CENTER_VERTICAL
                setBackgroundColor(Color.argb(140, 0, 0, 0))
                setPadding(pad, 0, pad, 0)
                addView(rigLine, LinearLayout.LayoutParams(0, WRAP, 1f))
                addView(pairButton)
            }
        val top =
            LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                addView(account, LinearLayout.LayoutParams(MATCH, WRAP))
                addView(rigRow, LinearLayout.LayoutParams(MATCH, WRAP))
                addView(status, LinearLayout.LayoutParams(MATCH, WRAP))
            }
        val overlay =
            FrameLayout(this).apply {
                addView(top, FrameLayout.LayoutParams(MATCH, WRAP, Gravity.TOP))
                addView(buttons, FrameLayout.LayoutParams(MATCH, WRAP, Gravity.BOTTOM))
                // The app draws edge to edge: the text and the buttons keep off the system's bars.
                setOnApplyWindowInsetsListener { view, insets ->
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        val bars =
                            insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                        view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                    }
                    insets
                }
            }
        setContentView(
            FrameLayout(this).apply {
                addView(preview, FrameLayout.LayoutParams(MATCH, MATCH))
                addView(overlay, FrameLayout.LayoutParams(MATCH, MATCH))
            },
        )
    }

    private companion object {
        const val RIG_RETRY_MS = 10_000L
        const val TURN_SETTLES_MS = 1_500L

        /** Over the engine's three seconds of silence, with the second in which it looks. */
        const val MODE_PROVEN_S = 5
        const val MATCH = FrameLayout.LayoutParams.MATCH_PARENT
        const val WRAP = FrameLayout.LayoutParams.WRAP_CONTENT
    }
}
