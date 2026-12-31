package io.github.shermam.cubetrace.camera.core.rig

import io.github.shermam.cubetrace.camera.core.CaptureMode
import io.github.shermam.cubetrace.camera.core.LockControl
import io.github.shermam.cubetrace.camera.core.PictureMeter
import io.github.shermam.cubetrace.camera.core.Samples

/** One picture of the preview, measured: its times in ns of the phone's clock. */
class MeasuredPicture(
    /** The camera's timestamp of the frame, on the sensor's clock. */
    val timestampNs: Long,
    /** When the preview had it. */
    val takenNs: Long,
    val mean: Double,
    val changed: Double,
    val sharpness: Double,
    val costMs: Double,
)

/**
 * The host's sync check of this camera (docs/RTC.md §10): from `sync-start` to `sync-stop` the motion of each
 * picture the preview reads back goes to the host, four times a second, which matches it against the cube's
 * turns.
 *
 * **The lag it measures is the one of the clips' own times.** The host places a frame at its timestamp plus
 * the median of arrival less timestamp, as the web companion's clips are placed. This app's clips are placed
 * at the sensor's timestamps themselves when those are on the phone's clock ([phoneClock]), so the arrival it
 * reports is then the timestamp: with the real one the lag would hold the preview's delivery too, which the
 * clips' times do not have.
 */
class RigSync(
    private val scheduler: Scheduler,
    private val frameWidth: () -> Int,
    private val frameHeight: () -> Int,
    private val recording: () -> Boolean,
    private val phoneClock: () -> Boolean,
) : LinkPart {
    private class Check(val id: Long, val channel: Channel, val startedMs: Double) {
        val frames = ArrayList<Map<String, Any?>>()
        var timer: Cancel? = null
    }

    private var channel: Channel? = null
    private var check: Check? = null

    /** A check is under way, for the screen. */
    val active: Boolean get() = check != null

    override fun attach(channel: Channel) {
        this.channel = channel
    }

    override fun onMessage(message: Control) {
        when (message.type) {
            "sync-start" -> start(message.long("id"))
            "sync-stop" -> if (check?.id == message.long("id")) stop()
        }
    }

    override fun detach(reason: String) {
        stop()
        channel = null
    }

    fun onPicture(picture: MeasuredPicture) {
        val check = check ?: return
        val timestampMs = picture.timestampNs / 1e6
        check.frames +=
            mapOf(
                "timestampUs" to picture.timestampNs / 1000,
                "arrivalMs" to if (phoneClock()) timestampMs else picture.takenNs / 1e6,
                "receivedMs" to scheduler.nowMs(),
                "mean" to picture.mean,
                "changed" to picture.changed,
                "costMs" to picture.costMs,
            )
    }

    /** The recording stopped: the host is told at once, rather than seeing no frames. */
    fun onStopped() {
        val check = check ?: return
        stop()
        fail(check.channel, check.id, "the phone stopped recording")
    }

    private fun start(id: Long) {
        stop()
        val channel = channel ?: return
        if (!recording()) return fail(channel, id, "the phone is not recording")
        val region = mapOf("x" to 0, "y" to 0, "w" to frameWidth(), "h" to frameHeight())
        val meter =
            mapOf(
                "format" to null,
                "path" to "draw",
                "frameWidth" to frameWidth(),
                "frameHeight" to frameHeight(),
                "region" to region,
                "planeWidth" to PictureMeter.WIDTH,
                "planeHeight" to PictureMeter.HEIGHT,
                "changeLevels" to PictureMeter.CHANGE_LEVELS,
            )
        channel.send(Protocol.control("sync-meter", "id" to id, "meter" to meter))
        val check = Check(id, channel, scheduler.nowMs())
        this.check = check
        tick(check)
    }

    private fun tick(check: Check) {
        check.timer =
            scheduler.later(BATCH_MS) {
                flush(check)
                // A host that never says stop does not keep the phone measuring.
                if (scheduler.nowMs() - check.startedMs >= MAX_MS) stop() else tick(check)
            }
    }

    private fun flush(check: Check) {
        for (frames in check.frames.chunked(Protocol.MAX_MOTION_FRAMES)) {
            check.channel.send(Protocol.control("sync-motion", "id" to check.id, "frames" to frames))
        }
        check.frames.clear()
    }

    private fun stop() {
        val check = check ?: return
        this.check = null
        check.timer?.cancel()
        flush(check)
    }

    private fun fail(channel: Channel, id: Long, message: String) {
        channel.send(Protocol.control("sync-error", "id" to id, "message" to message))
    }

    private companion object {
        const val BATCH_MS = 250L
        const val MAX_MS = 300_000.0
    }
}

/** A thumbnail as the phone made it, and what the reading of it cost the preview's thread, ms. */
class Grabbed(val width: Int, val height: Int, val jpeg: ByteArray, val costMs: Double)

/**
 * The picture the host asks for (`preview`): a `thumbnail` every 2 s while it is on. This app sends no video
 * of its preview, so this is all the host shows of the camera; the reading is held to a few ms of the
 * preview's thread, or goes three times slower.
 */
class RigPreview(
    private val scheduler: Scheduler,
    /** Gives a thumbnail on the scheduler's thread, or null without a camera. */
    private val grab: ((Grabbed?) -> Unit) -> Unit,
    private val onEvent: (String, Map<String, Any?>) -> Unit,
) : LinkPart {
    private var channel: Channel? = null
    private var next: Cancel? = null
    private var on = false

    /** Which start this is: a picture asked for before a stop is not the next start's. */
    private var start = 0

    /** The pictures sent since it was last on. */
    private var startedMs = 0.0
    private var sent = 0
    private var bytes = 0L
    private var costs = Samples()
    private var size: Pair<Int, Int>? = null

    override fun attach(channel: Channel) {
        this.channel = channel
    }

    override fun onMessage(message: Control) {
        if (message.type != "preview" || message.flag("on") == on) return
        if (message.flag("on")) start() else stop("off")
    }

    override fun detach(reason: String) {
        stop("connection")
        channel = null
    }

    private fun start() {
        on = true
        start += 1
        startedMs = scheduler.nowMs()
        sent = 0
        bytes = 0
        costs = Samples()
        size = null
        take()
    }

    private fun take() {
        val asked = channel ?: return
        val askedMs = scheduler.nowMs()
        val number = start
        grab { grabbed ->
            if (!on || number != start) return@grab
            if (grabbed != null && asked.send(Thumbnail(askedMs, grabbed.width, grabbed.height, grabbed.jpeg))) {
                if (sent == 0) onEvent("preview.started", started(grabbed))
                size = grabbed.width to grabbed.height
                sent += 1
                bytes += grabbed.jpeg.size
                costs.add(grabbed.costMs)
            }
            val slow = grabbed != null && grabbed.costMs > COST_LIMIT_MS
            next = scheduler.later(if (slow) SLOW_INTERVAL_MS else INTERVAL_MS, ::take)
        }
    }

    private fun started(grabbed: Grabbed) =
        mapOf("kind" to "thumbnail", "width" to grabbed.width, "height" to grabbed.height, "everyMs" to INTERVAL_MS)

    private fun stop(why: String) {
        if (!on) return
        on = false
        next?.cancel()
        if (sent == 0) return
        val cost = costs.read()
        val seconds = (scheduler.nowMs() - startedMs) / 1000
        onEvent(
            "preview.stopped",
            mapOf(
                "kind" to "thumbnail",
                "why" to why,
                "seconds" to tenth(seconds),
                "frames" to sent,
                "bytes" to bytes,
                "costMs" to cost.median?.let(::tenth),
                "costP95Ms" to cost.p95?.let(::tenth),
                "sentWidth" to size?.first,
                "sentHeight" to size?.second,
            ),
        )
    }

    companion object {
        /** The thumbnail's longer side at most (docs/RTC.md §1). */
        const val SIZE = 320
        const val INTERVAL_MS = 2_000L
        const val SLOW_INTERVAL_MS = 6_000L

        /** The preview gets a frame every 33 ms and the camera eight buffers for it. */
        const val COST_LIMIT_MS = 8.0
    }
}

/**
 * The camera's controls as the host sees and sets them (docs/RTC.md §11). A high-speed session has its
 * exposure, focus and white balance in auto, and the one thing it takes is the app's Lock, which holds the
 * three together: that is what the focus set to manual does here, and automatic, or Reset to auto, undoes it.
 *
 * The capture mode is one too: the camera is closed and opened again in it, and what answers the host is the
 * `controls` of the camera it opened, after its hello. Until then nothing else is reported, and any change asked
 * for is refused. Any other control is answered `controls-failed`.
 */
class RigControls(
    private val scheduler: Scheduler,
    /** The camera streams. */
    private val cameraOn: () -> Boolean,
    /** The modes the camera offers, and the id of the one it is in; null with the camera off. */
    private val modes: () -> List<CaptureMode>,
    private val mode: () -> String?,
    private val setLocked: (Boolean) -> Unit,
    /** Opens the camera again in the mode of this id: [onCamera] follows, or [onSwitchFailed]. */
    private val setMode: (String) -> Unit,
) : LinkPart {
    private var channel: Channel? = null

    /** The camera is on its way from one mode to another. */
    private var switching = false
    private var stage = LockControl.Stage.UNLOCKED

    /** The last lock asked for: the stage follows a moment later. */
    private var wanted = false
    private var sent: Map<String, Any?>? = null

    override fun attach(channel: Channel) {
        this.channel = channel
        report(always = true)
    }

    override fun onMessage(message: Control) {
        if (message.type == "set-controls") set(message)
    }

    override fun detach(reason: String) {
        channel = null
        sent = null
    }

    /** The lock went a step further, from the host, the phone's own button or the camera itself. */
    fun onLock(stage: LockControl.Stage) {
        this.stage = stage
        wanted = stage.locked
        report(always = false)
    }

    /**
     * The camera went on or off, or is another: the lock is gone with it, and the host, which was sent a hello
     * for it, wants its controls whether they changed or not.
     */
    fun onCamera() {
        stage = LockControl.Stage.UNLOCKED
        wanted = false
        // Off on the way to the other mode, it is not there yet.
        if (cameraOn()) switching = false
        report(always = true)
    }

    /** The mode is being changed, from the phone's own button. */
    fun onSwitch() {
        switching = true
    }

    /** A change asked for came while the phone's own is under way, which goes on. */
    fun onSwitchRefused(why: String) = fail(why)

    /**
     * The camera did not open in the mode asked for, or opened and gave no frame, which is found out seconds
     * after [onCamera] told the host of the new mode: so the host is told in either case.
     */
    fun onSwitchFailed(why: String) {
        switching = false
        fail(why)
        report(always = true)
    }

    private fun set(message: Control) {
        if (switching) return fail("The phone is changing its mode: wait until its camera is back.")
        if (!cameraOn()) return fail("The phone's camera is not on.")
        if (message.fields["reset"] == true) {
            lock(false)
            return report(always = true)
        }
        val values = message.map("values")
        val asked = values["mode"] as String?
        if (asked != null && asked != mode()) {
            return when {
                modes().none { it.id == asked } ->
                    fail("The phone has no mode $asked: it has ${modes().joinToString { it.id }}.")
                values.size > 1 -> fail("A change of the mode goes alone: the camera opens with its controls in auto.")
                else -> {
                    switching = true
                    setMode(asked)
                }
            }
        }
        val refused = ArrayList<String>()
        for ((name, value) in values) {
            when {
                // The one it is in.
                name == "mode" -> Unit
                name == "focusMode" && value == "manual" -> lock(true)
                name == "focusMode" && value == "continuous" -> lock(false)
                // What it is in already.
                name.endsWith("Mode") && value == "continuous" && !wanted -> Unit
                else -> refused += name
            }
        }
        if (refused.isNotEmpty()) {
            fail(
                "The phone's high-speed session does not take ${refused.joinToString()}: its exposure, focus and " +
                    "white balance are automatic, and Focus set to manual locks the three where they are.",
            )
        }
        report(always = true)
    }

    private fun lock(locked: Boolean) {
        if (locked == wanted) return
        wanted = locked
        setLocked(locked)
    }

    private fun fail(why: String) {
        channel?.send(Protocol.control("controls-failed", "message" to why.take(Protocol.MAX_CONTROLS_MESSAGE)))
    }

    private fun report(always: Boolean) {
        val channel = channel ?: return
        // On the way to another mode, what the camera was is no news, and the host waits for what it will be.
        if (switching || !cameraOn()) return
        val body = body()
        if (!always && body == sent) return
        sent = body
        channel.send(Protocol.control("controls", *(body + ("remoteMs" to scheduler.nowMs())).toList().toTypedArray()))
    }

    private fun body(): Map<String, Any?> {
        // The camera answered neither way of holding its focus: the exposure and the white balance alone are held.
        val failed = wanted && stage == LockControl.Stage.NOT_HELD
        val applied = held(focus = if (wanted) "manual" else "continuous")
        return mapOf(
            "controls" to
                mapOf(
                    "exposureModes" to listOf("continuous"),
                    "exposureTime" to null,
                    "iso" to null,
                    "focusModes" to listOf("continuous", "manual"),
                    "focusDistance" to null,
                    "whiteBalanceModes" to listOf("continuous"),
                    "colorTemperature" to null,
                    "zoom" to null,
                    "torch" to false,
                    "modes" to
                        modes().take(Protocol.MAX_CAPTURE_MODES).map {
                            mapOf("id" to it.id, "width" to it.width, "height" to it.height, "fps" to it.fps)
                        },
                ),
            "values" to (if (failed) held("continuous") else applied) +
                listOfNotNull(mode()?.let { "mode" to it }),
            "applied" to applied,
            "drift" to
                if (failed) {
                    listOf(mapOf("name" to "focusMode", "expected" to "manual", "actual" to "continuous"))
                } else {
                    emptyList()
                },
        )
    }

    /** `none` is a control that neither adjusts itself nor holds a value given: a locked one. */
    private fun held(focus: String): Map<String, Any?> {
        val others = if (wanted) "none" else "continuous"
        return mapOf("exposureMode" to others, "focusMode" to focus, "whiteBalanceMode" to others)
    }
}
