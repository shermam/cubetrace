package io.github.shermam.cubetrace.camera

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.pm.PackageManager
import android.graphics.Color
import android.hardware.camera2.CameraManager
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.OrientationEventListener
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.TextView
import io.github.shermam.cubetrace.camera.core.CaptureMode
import io.github.shermam.cubetrace.camera.core.EncoderChoice
import io.github.shermam.cubetrace.camera.core.LockControl
import io.github.shermam.cubetrace.camera.core.Reading
import io.github.shermam.cubetrace.camera.core.SoakReport
import io.github.shermam.cubetrace.camera.core.SoakRow
import io.github.shermam.cubetrace.camera.core.decimal
import io.github.shermam.cubetrace.camera.core.thermalName
import java.io.File

/** The app's one screen: the preview, the meter over it, the mode and Record. */
class MainActivity : Activity(), SurfaceHolder.Callback, CaptureEngine.Listener {
    private lateinit var preview: SurfaceView
    private lateinit var status: TextView
    private lateinit var modeButton: Button
    private lateinit var lockButton: Button
    private lateinit var recordButton: Button
    private lateinit var settings: Settings
    private lateinit var orientation: OrientationEventListener

    private var camera: RearCamera? = null
    private var mode: CaptureMode? = null
    private var engine: CaptureEngine? = null

    private var started = false
    private var surfaceReady = false

    /** The capture failed: not tried again until the person asks (the mode button, or coming back). */
    private var broken = false
    private var stopping = false

    /** The camera streams: Record can start. */
    private var ready = false

    /** What stopped the recording that is finishing, if it stopped by itself. */
    private var trouble: String? = null
    private var deviceRotation = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // A soak is half an hour without a touch, and a dark screen ends it.
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        settings = Settings(this)
        buildViews()
        orientation =
            object : OrientationEventListener(this) {
                override fun onOrientationChanged(degrees: Int) {
                    // Lying flat it does not know: the last one holds.
                    if (degrees != ORIENTATION_UNKNOWN) deviceRotation = (degrees + 45) / 90 % 4 * 90
                }
            }
    }

    override fun onStart() {
        super.onStart()
        started = true
        broken = false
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
        super.onStop()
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
            running != null && (!wanted || running.mode != mode || running.choice != choice(running.mode)) -> running.close()
            running == null && wanted && surfaceReady -> open()
        }
        showButtons()
    }

    private fun open() {
        val rear =
            camera ?: try {
                RearCamera.find(getSystemService(CameraManager::class.java))
            } catch (e: Exception) {
                return onError("The cameras cannot be read: ${e.message}")
            }
        camera = rear
        val chosen = mode ?: rear?.modes?.firstOrNull()
        if (rear == null || chosen == null) {
            return onError("This phone lists no rear camera of 1080p to record with.")
        }
        mode = chosen
        try {
            engine = CaptureEngine(this, rear, chosen, choice(chosen), this).also(::attach)
            status.text = "${chosen.label}: opening the camera"
        } catch (e: RuntimeException) {
            onError("The capture does not start: ${e.message}")
        }
    }

    private fun attach(engine: CaptureEngine) {
        val frame = preview.holder.surfaceFrame
        engine.setWindow(preview.holder.surface, frame.width(), frame.height())
    }

    private fun nextMode() {
        val modes = camera?.modes.orEmpty()
        val before = mode
        if (modes.isNotEmpty()) mode = modes[(modes.indexOf(mode) + 1) % modes.size]
        Trace.i("mode change: ${before?.label} to ${mode?.label}")
        broken = false
        reconcile()
    }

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
        } else if (engine.record(deviceRotation)) {
            status.text = "${engine.mode.label}: recording"
        }
        showButtons()
    }

    override fun onStreaming(encoder: String) {
        status.text = "${mode?.label}: ready\n$encoder"
        ready = true
        showButtons()
    }

    override fun onRow(row: SoakRow, droppedShare: Double, files: Int) {
        val time = "${row.second / 60}:${(row.second % 60).toString().padStart(2, '0')}"
        status.text =
            listOf(
                "${mode?.label}: recording $time, $files files closed",
                "sensor ${number(row.sensorFps, 2)} fps, encoded ${row.encodedFrames}",
                "dropped ${row.dropped}, in all ${decimal(droppedShare * 100, 3)} %",
                "encoder ${reading(row.encoderMs)}, from the sensor ${reading(row.sensorToOutputMs)}, " +
                    "queue ${row.queueMax ?: "–"}",
                "thermal ${thermalName(row.thermal)}, battery ${row.batteryPercent ?: "–"} %, " +
                    "${number(row.batteryCelsius, 1)} °C",
                "read back ${row.readBacks}/s, ${reading(row.readBackMs)}",
                "focus ${number(row.readings?.focusDioptres, 2)} dioptres, " +
                    "${number(row.readings?.exposureMs, 2)} ms, ISO ${row.readings?.iso ?: "–"}, " +
                    if (engine?.lockStage?.locked == true) "locked" else "auto",
                "motion ${number(row.picture?.motionMean, 2)}, sharpness ${number(row.picture?.sharpness, 0)}",
            ).joinToString("\n")
    }

    override fun onFinished(report: SoakReport, folder: File) {
        stopping = false
        // What stopped it stays on the screen, over the report.
        status.text = (listOfNotNull(trouble, folder.path) + report.lines()).joinToString("\n")
        trouble = null
        reconcile()
    }

    override fun onRecordingError(message: String) {
        stopping = engine?.recording == true
        if (stopping) trouble = message
        status.text = message
        showButtons()
    }

    override fun onError(message: String) {
        broken = true
        if (engine?.recording == true) trouble = message
        status.text = message
        reconcile()
    }

    override fun onClosed() {
        engine = null
        ready = false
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
                    recording -> R.string.stop
                    else -> R.string.record
                },
            )
        }
        recordButton.isEnabled = !granted() || (ready && !broken && !(stopping && recording))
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
        modeButton.isEnabled = granted() && !recording
        modeButton.visibility = if (mode == null) View.INVISIBLE else View.VISIBLE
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
                    chooseEncoder()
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
        val overlay =
            FrameLayout(this).apply {
                addView(status, FrameLayout.LayoutParams(MATCH, WRAP, Gravity.TOP))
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
        const val MATCH = FrameLayout.LayoutParams.MATCH_PARENT
        const val WRAP = FrameLayout.LayoutParams.WRAP_CONTENT
    }
}
