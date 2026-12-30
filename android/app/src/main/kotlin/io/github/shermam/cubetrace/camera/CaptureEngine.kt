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
import android.view.Surface
import io.github.shermam.cubetrace.camera.core.AppBuild
import io.github.shermam.cubetrace.camera.core.CaptureMode
import io.github.shermam.cubetrace.camera.core.PictureMetrics
import io.github.shermam.cubetrace.camera.core.SoakReport
import io.github.shermam.cubetrace.camera.core.SoakRow
import io.github.shermam.cubetrace.camera.core.thermalName
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * The capture in one mode, from the camera's opening to its closing: the preview's pipeline, the
 * encoder and the camera's session, and a recorder while Record is on. Used from the main thread, on
 * which its listener is called too. Another mode, or a return to the app, is another engine.
 */
class CaptureEngine(
    private val context: Context,
    private val camera: RearCamera,
    val mode: CaptureMode,
    private val listener: Listener,
) {
    interface Listener {
        fun onStreaming(encoder: String)

        fun onRow(row: SoakRow, droppedShare: Double, files: Int)

        fun onFinished(report: SoakReport, folder: File)

        /** The recording stopped by itself. */
        fun onRecordingError(message: String)

        /** The capture stopped by itself: the engine is to be closed. */
        fun onError(message: String)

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

    private val gl: GlPipeline
    private val encoder: VideoEncoder
    private val session: CameraSession
    private var streaming = false
    private var closing = false

    val recording: Boolean get() = recorder != null

    init {
        gl = GlPipeline(mode.width, mode.height, ::onPicture, ::onPartError)
        try {
            encoder = VideoEncoder(mode, { recorder?.onSample(it) }, ::onPartError)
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
        power.addThermalStatusListener(context.mainExecutor, thermalListener)
        session.open()
    }

    /** The screen's surface, or null before it goes. */
    fun setWindow(surface: Surface?, width: Int, height: Int) {
        try {
            gl.setWindow(surface, width, height)
        } catch (e: IllegalStateException) {
            onPartError("The preview cannot use the screen: ${e.message}")
        }
    }

    /**
     * Starts a recording, with [deviceRotation], how far the phone is turned clockwise from upright.
     * False when it cannot.
     */
    fun record(deviceRotation: Int): Boolean {
        if (!streaming || closing || recorder != null) return false
        val start = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.ROOT).format(Date())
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
                    header(start, rotation),
                    ::phoneState,
                    RecorderEvents(folder),
                )
        } catch (e: Exception) {
            listener.onRecordingError("The recording does not start: ${e.message}")
            return false
        }
        gl.measuring = true
        session.setRecording(true)
        encoder.requestKeyframe()
        return true
    }

    /** Stops the recording; `onFinished` follows when its files are closed. */
    fun stopRecording() {
        gl.measuring = false
        if (!closing) session.setRecording(false)
        recorder?.stop()
    }

    /** Closes the capture, once its recording has its last frames; `onClosed` follows. */
    fun close() {
        if (closing) return
        val recorded = recording
        stopRecording()
        closing = true
        power.removeThermalStatusListener(thermalListener)
        if (recorded) main.postDelayed(session::close, SoakRecorder.DRAIN_MS) else session.close()
    }

    private fun header(start: String, rotation: Int): List<String> =
        listOf(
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
            "MP4 rotation: $rotation degrees",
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
        // The last battery broadcast, which the system keeps: tenths of a degree.
        val tenths =
            context
                .registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
                ?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE)
        val celsius = tenths?.takeIf { it != Int.MIN_VALUE }?.let { it / 10.0 }
        return SoakRecorder.PhoneState(thermal, headroom, batteryPercent(), celsius)
    }

    private fun onPicture(metrics: PictureMetrics, costMs: Double) {
        recorder?.onPicture(metrics, costMs)
    }

    private fun onPartError(message: String) {
        main.post {
            if (!closing) {
                recorder?.abort(message)
                listener.onError(message)
            }
        }
    }

    private inner class CameraEvents : CameraSession.Listener {
        override fun onStreaming() {
            main.post {
                streaming = true
                if (!closing) listener.onStreaming(encoder.description.substringBefore(";"))
            }
        }

        override fun onRecordedResult(timestampNs: Long, arrivalNs: Long, frames: Int) {
            recorder?.onResult(timestampNs, arrivalNs, frames)
        }

        override fun onLostFrame(what: String) {
            recorder?.onLost(what)
        }

        override fun onExposure(description: String) {
            recorder?.note(description)
        }

        override fun onCameraError(message: String) = onPartError(message)

        override fun onClosed() {
            // Both wait until the codec and the screen's surface are free: the next engine, which may
            // open as soon as the listener hears, needs them.
            encoder.release()
            gl.release()
            main.post {
                closing = true
                power.removeThermalStatusListener(thermalListener)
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
        private const val HEADROOM_EVERY_S = 5

        val BUILD = AppBuild(BuildConfig.VERSION_NAME, BuildConfig.COMMIT)

        /** Where the recordings go: the app's own folder, which `adb pull` reads and no permission guards. */
        fun root(context: Context): File = File(context.getExternalFilesDir(null) ?: context.filesDir, "soaks")
    }
}
