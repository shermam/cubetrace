package io.github.shermam.cubetrace.camera

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.camera2.CameraManager
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.view.Surface
import io.github.shermam.cubetrace.camera.core.AppBuild
import io.github.shermam.cubetrace.camera.core.CaptureMode
import io.github.shermam.cubetrace.camera.core.EncoderChoice
import io.github.shermam.cubetrace.camera.core.LockControl
import io.github.shermam.cubetrace.camera.core.PictureMetrics
import io.github.shermam.cubetrace.camera.core.Readings3A
import io.github.shermam.cubetrace.camera.core.Registration
import io.github.shermam.cubetrace.camera.core.SoakReport
import io.github.shermam.cubetrace.camera.core.SoakRow
import io.github.shermam.cubetrace.camera.core.StreamWatch
import io.github.shermam.cubetrace.camera.core.previewTimeNs
import io.github.shermam.cubetrace.camera.core.rig.MeasuredPicture
import io.github.shermam.cubetrace.camera.core.rig.SampleRing
import io.github.shermam.cubetrace.camera.core.thermalName
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** The battery's temperature in a battery broadcast, which has it in tenths of a degree; null when it does not say. */
fun batteryCelsius(broadcast: Intent?): Double? =
    broadcast
        ?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE)
        ?.takeIf { it != Int.MIN_VALUE }
        ?.let { it / 10.0 }

/**
 * The capture in one mode, from the camera's opening to its closing: the preview's pipeline, the
 * encoder and the camera's session, and a recorder while Record is on. Used from the main thread, on
 * which its listener is called too. Another mode, or a return to the app, is another engine.
 */
class CaptureEngine(
    private val context: Context,
    private val camera: RearCamera,
    val mode: CaptureMode,
    val choice: EncoderChoice,
    private val listener: Listener,
    private val tap: Tap,
) {
    /** What the rig takes of the capture as it comes, on the capture's own threads. */
    interface Tap {
        /** A picture of the preview was measured; only while recording. */
        fun onPicture(picture: MeasuredPicture)

        /** A measured capture result: the sensor's time of its frame and when it reached the app, ns. */
        fun onResult(timestampNs: Long, arrivalNs: Long)
    }

    interface Listener {
        fun onStreaming(encoder: String)

        /** The lock of the focus, the exposure and the white balance went a step further, or back. */
        fun onLock(stage: LockControl.Stage)

        fun onRow(row: SoakRow, droppedShare: Double, files: Int)

        fun onFinished(report: SoakReport, folder: File)

        /** The recording stopped by itself. */
        fun onRecordingError(message: String)

        /** The capture stopped by itself, its [where] `camera` or `encoder`: the engine is to be closed. */
        fun onError(where: String, message: String)

        /** Closed: another engine can open the camera. */
        fun onClosed()
    }

    private val main = Handler(Looper.getMainLooper())
    private val power = context.getSystemService(PowerManager::class.java)
    private val battery = context.getSystemService(BatteryManager::class.java)

    @Volatile private var thermal = power.currentThermalStatus

    // Written on the main thread, read by the camera's, the encoder's and the preview's.
    @Volatile private var recorder: SoakRecorder? = null
    private val thermalListener =
        PowerManager.OnThermalStatusChangedListener { status ->
            thermal = status
            recorder?.onThermal(status)
        }

    // Added once and removed once, by whichever comes first of close() and the camera's own closing.
    private val thermalRegistration =
        Registration(
            { power.addThermalStatusListener(context.mainExecutor, thermalListener) },
            { power.removeThermalStatusListener(thermalListener) },
        )

    /** From the session's start; null before, and once the streams were found silent. */
    @Volatile private var watch: StreamWatch? = null
    private var lost = 0

    /** Measured as the camera opens: the phone does not sleep while it is open. */
    private val sleptNs = PhoneClock.sleptNs()

    private val gl: GlPipeline
    private val encoder: VideoEncoder
    private val session: CameraSession
    private var streaming = false
    private var closing = false

    val recording: Boolean get() = recorder != null

    var lockStage = LockControl.Stage.UNLOCKED
        private set

    init {
        gl = GlPipeline(mode.width, mode.height, ::onPicture, ::onPreviewFrame) { onPartError(CAMERA, it) }
        try {
            encoder = VideoEncoder(mode, choice, ::onSample) { onPartError(ENCODER, it) }
        } catch (e: RuntimeException) {
            gl.release()
            throw e
        }
        session =
            CameraSession(
                context.getSystemService(CameraManager::class.java),
                camera,
                mode,
                gl.cameraSurface,
                encoder.surface,
                CameraEvents(),
            )
        thermalRegistration.register()
        Trace.i("${mode.label}: opening camera \"${camera.id}\"; encoder ${encoder.description}")
        session.open()
    }

    /** The screen's surface, or null before it goes. */
    fun setWindow(surface: Surface?, width: Int, height: Int) {
        try {
            gl.setWindow(surface, width, height)
        } catch (e: IllegalStateException) {
            onPartError(CAMERA, "The preview cannot use the screen: ${e.message}")
        }
    }

    /**
     * Starts a recording, with [deviceRotation], how far the phone is turned clockwise from upright; into
     * [ring] instead of video files when it is given. Gives its folder, or null when it cannot.
     */
    fun record(deviceRotation: Int, ring: SampleRing<RingFormat>? = null): File? {
        if (!streaming || closing || recorder != null) return null
        val start = stamp()
        val folder = File(root(context), "soak-$start")
        try {
            check(folder.mkdirs()) { "the folder $folder cannot be made" }
            val rotation = (camera.sensorOrientation + deviceRotation) % 360
            recorder =
                SoakRecorder(
                    folder,
                    start,
                    mode,
                    BUILD,
                    camera.realtimeTimestamps,
                    rotation,
                    header(start, rotation, ring != null),
                    ::phoneState,
                    ring,
                    RecorderEvents(folder),
                )
        } catch (e: Exception) {
            listener.onRecordingError("The recording does not start: ${e.message}")
            return null
        }
        gl.measuring = true
        encoder.requestKeyframe()
        Trace.i("${mode.label}: recording into $folder")
        return folder
    }

    /** The phone was turned to [deviceRotation]: the frames of the rig's recording are of that from now on. */
    fun turn(deviceRotation: Int) {
        val rotation = (camera.sensorOrientation + deviceRotation) % 360
        val recorder = recorder ?: return
        if (recorder.rotation == rotation) return
        recorder.rotation = rotation
        recorder.note("the phone was turned: MP4 rotation $rotation degrees from the next keyframe on")
    }

    /** Stops the recording; `onFinished` follows when its files are closed. */
    fun stopRecording() {
        gl.measuring = false
        recorder?.stop()
    }

    /** Locks the focus, the exposure and the white balance, recording or not, until unlocked. */
    fun setLocked(locked: Boolean) = session.setLocked(locked)

    /** Closes the capture, its recording first; `onClosed` follows. */
    fun close() {
        if (closing) return
        Trace.i("${mode.label}: closing")
        stopRecording()
        closing = true
        watch = null
        thermalRegistration.unregister()
        session.close()
    }

    private fun header(start: String, rotation: Int, forRig: Boolean): List<String> =
        listOfNotNull(
            "cubetrace camera ${BUILD.version} (${BUILD.commit}), recording $start",
            "phone: ${Build.MANUFACTURER} ${Build.MODEL}, Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})",
            "camera \"${camera.id}\", ${mode.label}, fps range [${mode.range.lower}, ${mode.range.upper}]" +
                if (mode.highSpeed) ", a constrained high-speed session" else "",
            "encoder: ${encoder.description}",
            if (camera.realtimeTimestamps) {
                "frame times: on the phone's clock (a REALTIME timestamp source)"
            } else {
                "frame times: put on the phone's clock by the arrival fit (an UNKNOWN timestamp source)"
            },
            "focus, exposure and white balance: ${lockStage.name.lowercase()}",
            "MP4 rotation: $rotation degrees",
            "as a camera of the rig: no video here, the host has its clips".takeIf { forRig },
            "battery ${batteryPercent()} %, thermal status ${thermalName(thermal)}",
        )

    private fun batteryPercent(): Int? =
        battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY).takeIf { it in 0..100 }

    private fun phoneState(second: Int): SoakRecorder.PhoneState {
        // The system refuses more than about one reading a second, and moves slowly.
        val headroom =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && second % HEADROOM_EVERY_S == 0) {
                power.getThermalHeadroom(0).toDouble().takeIf { it.isFinite() }
            } else {
                null
            }
        val celsius = batteryCelsius(context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)))
        return SoakRecorder.PhoneState(thermal, headroom, batteryPercent(), celsius)
    }

    /** The next frame of the preview, small; [done] on the preview's thread, with null when none comes. */
    fun picture(done: (GlPipeline.Picture?) -> Unit) = gl.picture(done)

    private fun onPicture(metrics: PictureMetrics, times: GlPipeline.FrameTimes, costMs: Double) {
        recorder?.onPicture(metrics, costMs)
        val timestampNs = previewTimeNs(times.timestampNs, times.takenNs, sleptNs)
        tap.onPicture(
            MeasuredPicture(
                timestampNs,
                times.takenNs,
                metrics.motionMean,
                metrics.motionChanged,
                metrics.sharpness,
                costMs,
            ),
        )
    }

    private fun onPreviewFrame() {
        if (watch?.onPreview(SystemClock.elapsedRealtimeNanos()) == true) {
            Trace.i("${mode.label}: the first frame on the preview")
        }
    }

    /** Every frame out of the encoder; without a recording it goes no further. */
    private fun onSample(sample: EncodedSample) {
        if (watch?.onEncoded(sample.outputNs) == true) {
            Trace.i("${mode.label}: the first frame out of the encoder")
        }
        recorder?.onSample(sample)
    }

    /** Once a second while the session streams: a camera that gives nothing is said, not shown as black. */
    private fun watchStreams(tick: Int) {
        val watch = watch ?: return
        val nowNs = SystemClock.elapsedRealtimeNanos()
        if (tick % RATES_EVERY_S == 0) Trace.i("${mode.label}: ${watch.rates(nowNs)}")
        val verdict = watch.verdict(nowNs)
        if (verdict != null) {
            this.watch = null
            return onPartError(CAMERA, verdict)
        }
        main.postDelayed({ watchStreams(tick + 1) }, 1000)
    }

    private fun onPartError(where: String, message: String) {
        Trace.i("${mode.label}: error: $message")
        main.post {
            if (!closing) {
                recorder?.abort(message)
                listener.onError(where, message)
            }
        }
    }

    private inner class CameraEvents : CameraSession.Listener {
        override fun onStreaming() {
            Trace.i("${mode.label}: session configured, requests sent")
            // Here and not on the main thread: the first frames are on their way.
            watch = StreamWatch(SystemClock.elapsedRealtimeNanos(), SILENCE_NS)
            main.post {
                streaming = true
                if (closing) {
                    watch = null
                } else {
                    listener.onStreaming(encoder.description.substringBefore(";"))
                    watchStreams(1)
                }
            }
        }

        override fun onResult(timestampNs: Long, arrivalNs: Long, frames: Int, readings: Readings3A) {
            val recorder = recorder ?: return
            recorder.onResult(timestampNs, arrivalNs, frames, readings)
            tap.onResult(timestampNs, arrivalNs)
        }

        override fun onLock(stage: LockControl.Stage) {
            main.post {
                lockStage = stage
                if (!closing) listener.onLock(stage)
            }
        }

        override fun onLostFrame(what: String) {
            lost += 1
            // A camera in trouble says so for every frame.
            if (lost <= 20) Trace.i("${mode.label}: $what")
            recorder?.onLost(what)
        }

        override fun onExposure(description: String) {
            // The recorder puts its notes in logcat too.
            recorder?.note(description) ?: Trace.i("${mode.label}: $description")
        }

        override fun onCameraError(message: String) = onPartError(CAMERA, message)

        override fun onClosed() {
            // Both wait until the codec and the screen's surface are free: the next engine, which may
            // open as soon as the listener hears, needs them.
            encoder.release()
            gl.release()
            Trace.i("${mode.label}: closed")
            main.post {
                closing = true
                watch = null
                thermalRegistration.unregister()
                listener.onClosed()
            }
        }
    }

    private inner class RecorderEvents(private val folder: File) : SoakRecorder.Listener {
        override fun onRow(row: SoakRow, droppedShare: Double, files: Int) {
            main.post { listener.onRow(row, droppedShare, files) }
        }

        override fun onRecordingError(message: String) {
            main.post {
                listener.onRecordingError(message)
                stopRecording()
            }
        }

        override fun onFinished(report: SoakReport) {
            main.post {
                recorder = null
                listener.onFinished(report, folder)
            }
        }
    }

    companion object {
        private const val CAMERA = "camera"
        private const val ENCODER = "encoder"
        private const val HEADROOM_EVERY_S = 5
        private const val RATES_EVERY_S = 10

        /** A stream without a frame for this long is a session that does not work. */
        private const val SILENCE_NS = 3_000_000_000L

        val BUILD = AppBuild(BuildConfig.VERSION_NAME, BuildConfig.COMMIT)

        /** The moment, as a folder or a file is named after its start: `20261231-101500`. */
        fun stamp(): String = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.ROOT).format(Date())

        /** Where the recordings go: the app's own folder, which `adb pull` reads and no permission guards. */
        fun root(context: Context): File = File(context.getExternalFilesDir(null) ?: context.filesDir, "soaks")
    }
}
