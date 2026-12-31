package io.github.shermam.cubetrace.camera.core.rig

import io.github.shermam.cubetrace.camera.core.CaptureMode
import io.github.shermam.cubetrace.camera.core.FpsRange
import io.github.shermam.cubetrace.camera.core.LockControl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RigPartsTest {
    private val scheduler = FakeScheduler()
    private val channel = FakeChannel()
    private var recording = true
    private var phoneClock = true
    private val sync = RigSync(scheduler, { 1920 }, { 1080 }, { recording }, { phoneClock })

    private fun picture(timestampNs: Long, changed: Double = 0.1) =
        MeasuredPicture(timestampNs, timestampNs + 45_000_000, 2.0, changed, 30.0, 1.5)

    @Test
    fun aCheckHasItsMeterAndThenItsMotionFourTimesASecond() {
        sync.attach(channel)
        sync.onPicture(picture(1_000_000))
        sync.onMessage(host("sync-start", "id" to 3))
        val meter = channel.of("sync-meter").single()
        assertEquals(3L, meter.long("id"))
        assertEquals(64L, meter.map("meter")["planeWidth"])
        assertEquals(mapOf("x" to 0L, "y" to 0L, "w" to 1920L, "h" to 1080L), meter.map("meter")["region"])
        sync.onPicture(picture(5_000_000_000))
        sync.onPicture(picture(5_033_333_333))
        scheduler.advance(249)
        assertTrue(channel.of("sync-motion").isEmpty())
        scheduler.advance(1)
        val frames = channel.of("sync-motion").single().fields["frames"] as List<*>
        assertEquals(2, frames.size)
        val first = frames[0] as Map<*, *>
        assertEquals(5_000_000.0, first["timestampUs"])
        // The clips' frames are placed at the sensor's times, so the check's must be: not at the preview's delivery.
        assertEquals(5_000.0, first["arrivalMs"])
        assertEquals(5_000_000.0, first["receivedMs"])
        // Nothing new, nothing sent; and what is left goes with the stop.
        scheduler.advance(1_000)
        assertEquals(1, channel.of("sync-motion").size)
        sync.onPicture(picture(6_000_000_000))
        sync.onMessage(host("sync-stop", "id" to 2))
        assertTrue(sync.active)
        sync.onMessage(host("sync-stop", "id" to 3))
        assertFalse(sync.active)
        assertEquals(2, channel.of("sync-motion").size)
    }

    @Test
    fun aSensorOnAnotherClockIsPlacedByItsArrivals() {
        phoneClock = false
        sync.attach(channel)
        sync.onMessage(host("sync-start", "id" to 1))
        sync.onPicture(picture(5_000_000_000))
        scheduler.advance(250)
        val frame = (channel.of("sync-motion").single().fields["frames"] as List<*>).single() as Map<*, *>
        assertEquals(5_045.0, frame["arrivalMs"])
    }

    @Test
    fun aPhoneThatDoesNotRecordSaysSo() {
        sync.attach(channel)
        recording = false
        sync.onMessage(host("sync-start", "id" to 1))
        assertEquals("the phone is not recording", channel.of("sync-error").single().text("message"))
        recording = true
        sync.onMessage(host("sync-start", "id" to 2))
        sync.onStopped()
        assertEquals("the phone stopped recording", channel.of("sync-error").last().text("message"))
        assertFalse(sync.active)
        sync.onStopped()
        assertEquals(2, channel.of("sync-error").size)
    }

    @Test
    fun noBatchIsLargerThanTheProtocolTakesAndNoCheckEndless() {
        sync.attach(channel)
        sync.onMessage(host("sync-start", "id" to 1))
        repeat(500) { sync.onPicture(picture(it * 1_000_000L)) }
        scheduler.advance(250)
        assertEquals(listOf(240, 240, 20), channel.of("sync-motion").map { (it.fields["frames"] as List<*>).size })
        scheduler.advance(300_000)
        assertFalse(sync.active)
    }

    @Test
    fun aThumbnailEveryTwoSecondsWhileTheHostWantsIt() {
        val events = ArrayList<Pair<String, Map<String, Any?>>>()
        var costMs = 2.0
        var camera = true
        val preview =
            RigPreview(
                scheduler,
                { done -> done(if (camera) Grabbed(180, 320, byteArrayOf(1, 2), costMs) else null) },
                { kind, facts -> events += kind to facts },
            )
        fun sent() = channel.sent.filterIsInstance<Thumbnail>().size
        preview.attach(channel)
        scheduler.advance(5_000)
        assertEquals("none before the host asks", 0, sent())
        preview.onMessage(host("preview", "on" to true))
        preview.onMessage(host("preview", "on" to true))
        assertEquals(1, sent())
        scheduler.advance(4_000)
        assertEquals(3, sent())
        // A camera that is off sends none, and is asked again.
        camera = false
        scheduler.advance(4_000)
        assertEquals(3, sent())
        camera = true
        costMs = 12.0
        scheduler.advance(2_000)
        assertEquals(4, sent())
        // Too dear for the preview's thread: three times slower.
        scheduler.advance(5_999)
        assertEquals(4, sent())
        scheduler.advance(1)
        assertEquals(5, sent())
        preview.onMessage(host("preview", "on" to false))
        scheduler.advance(20_000)
        assertEquals(5, sent())
        assertEquals(listOf("preview.started", "preview.stopped"), events.map { it.first })
        assertEquals("off", events[1].second["why"])
        assertEquals(5, events[1].second["frames"])
    }

    @Test
    fun aPictureAskedForBeforeAStopStartsNoSecondSeries() {
        val asked = ArrayList<(Grabbed?) -> Unit>()
        val preview = RigPreview(scheduler, { asked += it }, { _, _ -> })
        preview.attach(channel)
        preview.onMessage(host("preview", "on" to true))
        preview.onMessage(host("preview", "on" to false))
        preview.onMessage(host("preview", "on" to true))
        asked.toList().forEach { it(Grabbed(180, 320, byteArrayOf(1), 1.0)) }
        assertEquals(1, channel.sent.filterIsInstance<Thumbnail>().size)
        scheduler.advance(2_000)
        assertEquals("one more, not two", 3, asked.size)
    }

    private var cameraOn = true
    private val locks = ArrayList<Boolean>()
    private val fullHd = CaptureMode(1920, 1080, FpsRange(120, 120), highSpeed = true)
    private val hd = CaptureMode(1280, 720, FpsRange(240, 240), highSpeed = true)
    private var mode = fullHd
    private val asked = ArrayList<String>()
    private val controls =
        RigControls(
            scheduler,
            { cameraOn },
            { listOf(fullHd, hd) },
            { mode.id.takeIf { cameraOn } },
            { locks += it },
            { asked += it },
        )

    private fun setMode(id: String) = controls.onMessage(host("set-controls", "values" to mapOf("mode" to id)))

    private fun last() = channel.of("controls").last()

    @Test
    fun theFocusSetToManualIsTheLock() {
        controls.attach(channel)
        assertEquals("continuous", last().map("applied")["focusMode"])
        controls.onMessage(host("set-controls", "values" to mapOf("focusMode" to "manual")))
        assertEquals(listOf(true), locks)
        // Answered at once: the lock takes seconds, and the host waits three.
        assertEquals("manual", last().map("applied")["focusMode"])
        assertEquals("none", last().map("values")["exposureMode"])
        controls.onLock(LockControl.Stage.SETTLING)
        controls.onLock(LockControl.Stage.HELD)
        assertEquals("the same is not said again", 2, channel.of("controls").size)
        // From the phone's own button.
        controls.onLock(LockControl.Stage.UNLOCKED)
        assertEquals("continuous", last().map("values")["focusMode"])
        controls.onMessage(host("set-controls", "reset" to true))
        assertEquals("nothing was locked", listOf(true), locks)
        assertEquals("answered all the same", 4, channel.of("controls").size)
    }

    @Test
    fun aCameraThatComesBackSaysItsControlsAgainThoughTheyAreTheSame() {
        controls.attach(channel)
        cameraOn = false
        controls.onCamera()
        assertEquals("no camera, no controls", 1, channel.of("controls").size)
        cameraOn = true
        controls.onCamera()
        assertEquals(2, channel.of("controls").size)
    }

    @Test
    fun aLockTheCameraDoesNotHoldIsADrift() {
        controls.attach(channel)
        controls.onMessage(host("set-controls", "values" to mapOf("focusMode" to "manual")))
        controls.onLock(LockControl.Stage.NOT_HELD)
        assertEquals(
            listOf(mapOf("name" to "focusMode", "expected" to "manual", "actual" to "continuous")),
            last().fields["drift"],
        )
        controls.onMessage(host("set-controls", "values" to mapOf("focusMode" to "continuous")))
        assertEquals(listOf(true, false), locks)
        assertEquals(emptyList<Any>(), last().fields["drift"])
    }

    @Test
    fun whatAHighSpeedSessionCannotDoIsRefused() {
        controls.attach(channel)
        controls.onMessage(host("set-controls", "values" to mapOf("exposureTime" to 4.0, "exposureMode" to "manual")))
        val refusal = channel.of("controls-failed").single().text("message")
        assertTrue(refusal, "exposureMode, exposureTime" in refusal)
        assertEquals("then what they are", 2, channel.of("controls").size)
        controls.onMessage(host("set-controls", "values" to mapOf("exposureMode" to "continuous")))
        assertEquals("it is that already", 1, channel.of("controls-failed").size)
        cameraOn = false
        controls.onMessage(host("set-controls", "values" to mapOf("focusMode" to "manual")))
        assertEquals("The phone's camera is not on.", channel.of("controls-failed").last().text("message"))
        assertTrue(locks.isEmpty())
    }

    @Test
    fun aChangeOfTheModeIsAnsweredByTheCameraItOpened() {
        controls.attach(channel)
        assertEquals("1080p120", last().map("values")["mode"])
        assertEquals(
            listOf(
                mapOf("id" to "1080p120", "width" to 1920L, "height" to 1080L, "fps" to 120.0),
                mapOf("id" to "720p240", "width" to 1280L, "height" to 720L, "fps" to 240.0),
            ),
            last().map("controls")["modes"],
        )
        controls.onMessage(host("set-controls", "values" to mapOf("focusMode" to "manual")))
        val before = channel.sent.size
        setMode("720p240")
        assertEquals(listOf("720p240"), asked)
        // The camera still streams in the old mode, then closes, its lock with it: none of it is an answer.
        controls.onLock(LockControl.Stage.HELD)
        cameraOn = false
        controls.onCamera()
        assertEquals("nothing is said on the way", before, channel.sent.size)
        setMode("1080p120")
        controls.onMessage(host("set-controls", "values" to mapOf("focusMode" to "manual")))
        assertEquals("one change at a time", 2, channel.of("controls-failed").size)
        assertEquals(listOf("720p240"), asked)
        mode = hd
        cameraOn = true
        controls.onCamera()
        assertEquals("720p240", last().map("values")["mode"])
        assertEquals("opened in auto", "continuous", last().map("values")["focusMode"])
        // And on it goes.
        setMode("1080p120")
        assertEquals(listOf("720p240", "1080p120"), asked)
    }

    @Test
    fun aModeThePhoneDoesNotHaveIsRefused() {
        controls.attach(channel)
        setMode("480p960")
        assertEquals(
            "The phone has no mode 480p960: it has 1080p120, 720p240.",
            channel.of("controls-failed").single().text("message"),
        )
        controls.onMessage(host("set-controls", "values" to mapOf("mode" to "720p240", "focusMode" to "manual")))
        assertEquals("a mode goes alone", 2, channel.of("controls-failed").size)
        // The one it is in is answered at once, the camera left alone.
        setMode("1080p120")
        assertEquals(2, channel.of("controls").size)
        assertTrue(asked.isEmpty() && locks.isEmpty())
    }

    @Test
    fun aModeTheCameraDoesNotOpenInIsSaid() {
        controls.attach(channel)
        setMode("720p240")
        cameraOn = false
        controls.onCamera()
        controls.onSwitchFailed("The camera refuses 720p240.")
        assertEquals("The camera refuses 720p240.", channel.of("controls-failed").single().text("message"))
        cameraOn = true
        controls.onCamera()
        assertEquals("1080p120", last().map("values")["mode"])
    }

    @Test
    fun aModeThatOpensAndStaysSilentIsSaidThoughItWasAnswered() {
        controls.attach(channel)
        setMode("720p240")
        cameraOn = false
        controls.onCamera()
        // The session is configured: the host has its answer, and no frame ever comes.
        mode = hd
        cameraOn = true
        controls.onCamera()
        assertEquals("720p240", last().map("values")["mode"])
        controls.onSwitchFailed("No frame came: back to 1080p120.")
        assertEquals("No frame came: back to 1080p120.", channel.of("controls-failed").single().text("message"))
        cameraOn = false
        controls.onCamera()
        mode = fullHd
        cameraOn = true
        controls.onCamera()
        assertEquals("1080p120", last().map("values")["mode"])
    }

    @Test
    fun aRefusalWhileThePhonesOwnChangeIsUnderWayDoesNotEndIt() {
        controls.attach(channel)
        // The host's request and the phone's button at once: the button was first at the camera.
        setMode("720p240")
        controls.onSwitch()
        controls.onSwitchRefused("The phone is changing its mode.")
        assertEquals(1, channel.of("controls-failed").size)
        controls.onLock(LockControl.Stage.HELD)
        assertEquals("the old mode is not said on the way", 1, channel.of("controls").size)
        setMode("720p240")
        assertEquals("still under way", 2, channel.of("controls-failed").size)
        assertEquals(listOf("720p240"), asked)
        mode = hd
        controls.onCamera()
        assertEquals("720p240", last().map("values")["mode"])
    }

    @Test
    fun aChangeByThePhonesOwnButtonKeepsTheHostsOut() {
        controls.attach(channel)
        controls.onSwitch()
        setMode("720p240")
        assertTrue(asked.isEmpty())
        assertEquals(1, channel.of("controls-failed").size)
        mode = hd
        controls.onCamera()
        assertEquals("720p240", last().map("values")["mode"])
    }
}
