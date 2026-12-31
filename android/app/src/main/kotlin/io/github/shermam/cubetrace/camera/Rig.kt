package io.github.shermam.cubetrace.camera

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.Matrix
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.Process
import android.os.SystemClock
import io.github.shermam.cubetrace.camera.core.CaptureMode
import io.github.shermam.cubetrace.camera.core.LockControl
import io.github.shermam.cubetrace.camera.core.Samples
import io.github.shermam.cubetrace.camera.core.rig.Cancel
import io.github.shermam.cubetrace.camera.core.rig.ClipStaging
import io.github.shermam.cubetrace.camera.core.rig.Control
import io.github.shermam.cubetrace.camera.core.rig.CutRequest
import io.github.shermam.cubetrace.camera.core.rig.Grabbed
import io.github.shermam.cubetrace.camera.core.rig.HostClock
import io.github.shermam.cubetrace.camera.core.rig.MeasuredPicture
import io.github.shermam.cubetrace.camera.core.rig.MotionLog
import io.github.shermam.cubetrace.camera.core.rig.Pairing
import io.github.shermam.cubetrace.camera.core.rig.Protocol
import io.github.shermam.cubetrace.camera.core.rig.RigClips
import io.github.shermam.cubetrace.camera.core.rig.RigControls
import io.github.shermam.cubetrace.camera.core.rig.RigPreview
import io.github.shermam.cubetrace.camera.core.rig.RigSession
import io.github.shermam.cubetrace.camera.core.rig.RigSync
import io.github.shermam.cubetrace.camera.core.rig.SampleRing
import io.github.shermam.cubetrace.camera.core.rig.Scheduler
import io.github.shermam.cubetrace.camera.core.rig.tenth
import io.github.shermam.cubetrace.camera.core.thermalHint
import java.io.ByteArrayOutputStream
import java.io.File

/**
 * This phone as a camera of a host's rig (docs/PLAN.md N2b, docs/RTC.md §12): the pairing, the connection and
 * the clips, over the capture that the screen opens and closes. One per process, so that the connection does
 * not end with the screen; called from the main thread, on which [onChange] is called too.
 */
class Rig(private val context: Context, private val diagnostics: Diagnostics) {
    /** What the screen says of the rig. */
    data class View(
        val state: RigSession.State = RigSession.State.IDLE,
        val problem: String? = null,
        val host: String? = null,
        val label: String? = null,
        val clock: HostClock? = null,
        val pendingClips: Int = 0,
    )

    private class Camera(val mode: CaptureMode, val choice: String, val rear: RearCamera, val engine: CaptureEngine)

    private val settings = Settings(context)
    private val main = Handler(Looper.getMainLooper())
    private val power = context.getSystemService(PowerManager::class.java)
    private val worker = Worker("rig", Process.THREAD_PRIORITY_DEFAULT)
    private val files = Worker("clips", Process.THREAD_PRIORITY_BACKGROUND)
    private val thumbnails = Worker("thumbnails", Process.THREAD_PRIORITY_BACKGROUND)

    private val scheduler =
        object : Scheduler {
            override fun nowMs() = SystemClock.elapsedRealtimeNanos() / 1e6

            override fun wallMs() = System.currentTimeMillis()

            override fun post(task: () -> Unit) = worker.post { guarded(task) }

            override fun later(delayMs: Long, task: () -> Unit): Cancel {
                val runnable = Runnable { guarded(task) }
                worker.handler.postDelayed(runnable, delayMs)
                return Cancel { worker.handler.removeCallbacks(runnable) }
            }
        }

    // What the capture is, written on the main thread and read on the rig's.
    @Volatile private var camera: Camera? = null

    @Volatile private var recording = false

    @Volatile private var fps: Double? = null

    @Volatile private var sharpness: Double? = null

    /** How far the phone is turned clockwise from upright, as the recording has it. */
    @Volatile private var turned = 0

    /** The sensor's times are on the phone's clock: of the last camera, whose recording may still be cut. */
    @Volatile private var phoneClock = true

    /** The capture's latency since the last `state`. */
    private val latency = Samples()
    private val motion = MotionLog()

    /**
     * Where a rig's recording writes its frames, in the app's own folder. Made at the first pairing, for it
     * deletes what an earlier process left there.
     */
    val ring: SampleRing<RingFormat> by lazy { SampleRing(File(storage(), "ring")) }

    private val cutter by lazy { ClipCutter(ring, motion, scheduler) { phoneClock } }
    private val clips by lazy {
        RigClips(scheduler, ClipStaging(File(storage(), "camera-clips")), cutter, files::post, ClipEvents())
    }
    private val sync =
        RigSync(scheduler, { camera?.mode?.width ?: 1 }, { camera?.mode?.height ?: 1 }, { recording }, { phoneClock })
    private val preview = RigPreview(scheduler, ::grab, diagnostics::record)
    private val controls: RigControls =
        RigControls(
            scheduler,
            { camera != null },
            { camera?.rear?.modes.orEmpty() },
            { camera?.mode?.id },
            { locked -> main.post { camera?.engine?.setLocked(locked) } },
            { id -> main.post { onMode?.invoke(id) ?: onModeFailed("The phone's app is not on its screen.") } },
        )
    private val session by lazy {
        RigSession(
            scheduler,
            RigStore({ diagnostics.account.uid }) { scheduler.post(it::run) },
            RtcConnector(context, scheduler),
            clips,
            listOf(preview, controls, sync),
            Phone(),
            SessionEvents(),
        )
    }

    /** What the screen says, on the main thread. */
    @Volatile var view = View()
        private set

    var onChange: (() -> Unit)? = null

    /** The host asks for the capture mode of this id: the screen, which has the camera, changes it. */
    var onMode: ((String) -> Unit)? = null

    /** The phone is a camera of a session, or about to be: its capture records into the [ring]. */
    val joined: Boolean get() = view.state.joined

    init {
        // The clips staged before a crash may still be wanted; those of a day ago are nobody's.
        if (diagnostics.account.available) scheduler.post { clips.start() }
    }

    /** Takes a code, scanned or typed; false when it is not one. */
    fun join(text: String): Boolean {
        if (Pairing.parse(text) == null) return false
        // At once, not when the rig's thread gets to it: what the screen offers depends on it.
        show(view.copy(state = RigSession.State.CHECKING, problem = null, label = null, clock = null))
        scheduler.post { session.join(text) }
        return true
    }

    /** Leaves the session; [then], on the main thread, once the host was told and the pairing's document closed. */
    fun leave(reason: String = "the user left", then: (() -> Unit)? = null) =
        scheduler.post {
            session.leave(reason)
            // The connection closes, and the document with it, at the end of the grace.
            if (then != null) scheduler.later(RigSession.LEAVE_GRACE_MS + 50) { main.post(then) }
        }

    /** The rig's part of the capture, given to every engine. */
    val tap =
        object : CaptureEngine.Tap {
            override fun onPicture(picture: MeasuredPicture) {
                sharpness = picture.sharpness
                if (!recording) return
                motion.add(picture.timestampNs, picture.changed)
                scheduler.post { sync.onPicture(picture) }
            }

            override fun onResult(timestampNs: Long, arrivalNs: Long) {
                if (recording) synchronized(latency) { latency.add((arrivalNs - timestampNs) / 1e6) }
            }
        }

    /** The camera streams. */
    fun onCamera(engine: CaptureEngine, rear: RearCamera, encoder: String) {
        phoneClock = rear.realtimeTimestamps
        camera = Camera(engine.mode, encoder, rear, engine)
        cameraChanged()
    }

    fun onCameraOff() {
        if (camera == null) return
        camera = null
        sharpness = null
        cameraChanged()
    }

    /** A recording into the ring began or ended. */
    fun onRecording(on: Boolean, deviceRotation: Int = 0) {
        if (on) turned = deviceRotation else fps = null
        synchronized(latency) { latency.clear() }
        recording = on
        if (!on) scheduler.post { sync.onStopped() }
    }

    /** The phone was turned while it records: the thumbnails turn with the clips. */
    fun onTurned(deviceRotation: Int) {
        turned = deviceRotation
    }

    /** The frame rate of the recording's last second. */
    fun onFps(fps: Double?) {
        this.fps = fps
    }

    fun onLock(stage: LockControl.Stage) = scheduler.post { controls.onLock(stage) }

    /** The camera goes to another mode, by the phone's own button. */
    fun onModeChange() = scheduler.post { controls.onSwitch() }

    /** The host's change of mode is not taken, for one of the phone's own is under way. */
    fun onModeRefused(why: String) = scheduler.post { controls.onSwitchRefused(why) }

    /** The camera did not open in the mode it was going to, or gave nothing in it, and is as it was. */
    fun onModeFailed(why: String) = scheduler.post { controls.onSwitchFailed(why) }

    private fun cameraChanged() =
        scheduler.post {
            // In this order: the host forgets the controls at a hello, and waits for them after it.
            session.describe()
            controls.onCamera()
        }

    /** Nothing that goes wrong with the rig may end the app, whose recording would end with it. */
    private fun guarded(task: () -> Unit) {
        try {
            task()
        } catch (e: Exception) {
            Trace.i("rig: error: $e")
            diagnostics.error("rig", e.toString())
        }
    }

    private fun storage() = context.getExternalFilesDir(null) ?: context.filesDir

    private fun show(next: View) {
        view = next
        onChange?.invoke()
    }

    /** Changes the view from the rig's thread. */
    private fun change(edit: (View) -> View) = main.post { show(edit(view)) }

    /** The preview's next frame as a JPEG, turned as the clips are. */
    private fun grab(done: (Grabbed?) -> Unit) {
        val engine = camera?.engine ?: return done(null)
        engine.picture { picture ->
            thumbnails.post {
                val grabbed = picture?.let { runCatching { jpeg(it) }.getOrNull() }
                scheduler.post { done(grabbed) }
            }
        }
    }

    private fun jpeg(picture: GlPipeline.Picture): Grabbed {
        val upright = Bitmap.createBitmap(picture.width, picture.height, Bitmap.Config.ARGB_8888)
        upright.copyPixelsFromBuffer(picture.pixels)
        val turn = Matrix().apply { postRotate(turned.toFloat()) }
        val bitmap = Bitmap.createBitmap(upright, 0, 0, upright.width, upright.height, turn, true)
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, out)
        return Grabbed(bitmap.width, bitmap.height, out.toByteArray(), picture.costMs)
    }

    /** What the host is told of the phone. */
    private inner class Phone : RigSession.Phone {
        override val uid: String? get() = diagnostics.account.uid

        override fun hello(): Control =
            Protocol.control(
                "hello",
                "v" to Protocol.VERSION,
                "role" to "camera",
                "device" to
                    mapOf(
                        "label" to settings.deviceName,
                        "platform" to PLATFORM,
                        "id" to settings.installationId,
                        "model" to "${Build.MANUFACTURER} ${Build.MODEL}".trim().take(Protocol.MAX_DEVICE_MODEL),
                    ),
                "app" to CaptureEngine.BUILD.let { mapOf("version" to it.version, "commit" to it.commit) },
                "camera" to camera?.let(::describe),
            )

        private fun describe(camera: Camera) =
            mapOf(
                "label" to "phone-rear",
                "local" to true,
                "facing" to "environment",
                // As Chrome names it on the same phone.
                "deviceLabel" to "camera2 ${camera.rear.id}, facing back",
                "settings" to
                    mapOf(
                        "width" to camera.mode.width,
                        "height" to camera.mode.height,
                        "frameRate" to camera.mode.fps,
                        "facingMode" to "environment",
                        "highSpeed" to camera.mode.highSpeed,
                        "encoder" to camera.choice,
                    ),
                "capabilities" to mapOf("modes" to camera.rear.listing),
                "constraints" to emptyMap<String, Any?>(),
                "crop" to null,
                "mode" to "full",
                "microphone" to null,
            )

        override fun state(pendingClips: Int): Control {
            val mode = camera?.mode
            val latencyMs =
                synchronized(latency) {
                    val median = latency.read().median
                    latency.clear()
                    median.takeIf { recording && phoneClock }
                }
            val last = lastBattery()
            val celsius = batteryCelsius(last)
            return Protocol.control(
                "state",
                "remoteMs" to scheduler.nowMs(),
                "recording" to recording,
                "framing" to null,
                "frame" to mode?.let { mapOf("width" to it.width, "height" to it.height) },
                "fps" to fps,
                "sharpness" to sharpness,
                "battery" to battery(last),
                "thermal" to thermalHint(power.currentThermalStatus, celsius),
                "batteryCelsius" to celsius,
                "pressure" to null,
                "pressureSource" to null,
                "pendingClips" to pendingClips,
                "latencyMs" to latencyMs?.let { tenth(maxOf(0.0, it)) },
            )
        }

        /** The last battery broadcast, which the system keeps. */
        private fun lastBattery(): Intent? =
            context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))

        private fun battery(last: Intent?): Map<String, Any?>? {
            if (last == null) return null
            val level = last.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
            val scale = last.getIntExtra(BatteryManager.EXTRA_SCALE, 0)
            if (level < 0 || scale <= 0 || level > scale) return null
            return mapOf(
                "level" to level.toDouble() / scale,
                "charging" to (last.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0),
            )
        }
    }

    private inner class SessionEvents : RigSession.Listener {
        override fun onState(state: RigSession.State, problem: String?) {
            Trace.i("rig: ${state.name.lowercase()}" + problem?.let { ": $it" }.orEmpty())
            if (!state.joined && state != RigSession.State.CHECKING) {
                // What the host asked for it has, or will never have.
                scheduler.later(RING_KEPT_MS) { if (!joined) ring.clear() }
            }
            change { it.copy(state = state, problem = problem) }
        }

        override fun onHost(label: String) {
            change { it.copy(host = label) }
        }

        override fun onLabel(label: String) {
            change { it.copy(label = label) }
        }

        override fun onClock(clock: HostClock) {
            change { it.copy(clock = clock) }
        }

        override fun onEvent(kind: String, facts: Map<String, Any?>) = diagnostics.record(kind, facts)

        override fun onNote(line: String) = Trace.i(line)
    }

    private inner class ClipEvents : RigClips.Listener {
        override fun onPending(clips: Int) {
            change { it.copy(pendingClips = clips) }
        }

        override fun onCutFailed(request: CutRequest, reason: String, delayMs: Long) {
            Trace.i("rig: ${request.segment} of attempt ${request.attempt} not cut: $reason")
            diagnostics.record(
                "remote.cut",
                "outcome" to "failed",
                "camera" to request.camera,
                "segment" to request.segment,
                "reason" to reason,
                "delayMs" to delayMs,
            )
        }

        override fun onNote(line: String) = Trace.i("rig: $line")
    }

    private companion object {
        /** By which the host tells this app from the web companion, whose is the browser's platform. */
        const val PLATFORM = "android-native"
        const val JPEG_QUALITY = 60

        /** For the recording to end, after the session. */
        const val RING_KEPT_MS = 5_000L
    }
}
