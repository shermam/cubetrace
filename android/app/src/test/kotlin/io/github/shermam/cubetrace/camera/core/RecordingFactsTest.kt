package io.github.shermam.cubetrace.camera.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RecordingFactsTest {
    private val none = Reading(null, null)

    private fun row(second: Int, dropped: Int = 0, exposureMs: Double = 4.0, thermal: Int = 0) =
        SoakRow(
            second = second,
            bootMs = second * 1000.0,
            sensorFps = 120.0,
            sensorFrames = 120,
            sensorDropped = 0,
            encodedFrames = 120 - dropped,
            dropped = dropped,
            queueMax = second % 60,
            encoderMs = Reading(20.0, 30.0),
            sensorToOutputMs = Reading(60.0, 80.0 + second),
            thermal = thermal,
            thermalHeadroom = null,
            batteryPercent = 100 - second / 60,
            batteryCelsius = 36.4,
            readBacks = 30,
            readBackMs = Reading(1.234, 2.0),
            picture = null,
            readings = Readings3A(exposureMs, 1600, 5.0, null, null, null, null),
            writeMaxMs = null,
        )

    @Test
    fun aMinuteIsSaidWithItsLastSecond() {
        val meter = MinuteMeter(1_000_000_000L / 120)
        for (second in 1..59) {
            assertNull(meter.add(row(second, dropped = if (second == 7) 12 else 0), 0, LockControl.Stage.UNLOCKED))
        }
        assertEquals(
            mapOf(
                "minute" to 1,
                "seconds" to 60,
                "fps" to 120.0,
                "dropped" to 12,
                "droppedShare" to 0.00167,
                "queueMax" to 59,
                "latencyP50Ms" to 60.0,
                "latencyP95Ms" to 110.5,
                "thermal" to "moderate",
                "batteryPercent" to 99,
                "batteryCelsius" to 36.4,
                "light" to "ok",
                "exposureMs" to 4.0,
                "iso" to 1600.0,
                "focusDioptres" to 5.0,
                "readBackMs" to 1.23,
                "segments" to 1,
                "lock" to "not-held",
            ),
            meter.add(row(60, thermal = 2), 1, LockControl.Stage.NOT_HELD),
        )
        assertNull(meter.rest())
    }

    @Test
    fun theLastMinuteIsSaidShortAndWithoutWhatWasNotMeasured() {
        val meter = MinuteMeter(1_000_000_000L / 120)
        (1..60).forEach { meter.add(row(it), 0, LockControl.Stage.UNLOCKED) }
        val blind =
            row(61).copy(sensorFps = null, encodedFrames = 0, sensorToOutputMs = none, encoderMs = none, readings = null)
        meter.add(blind, 1, LockControl.Stage.UNLOCKED)
        val rest = meter.rest()!!
        assertEquals(2, rest["minute"])
        assertEquals(1, rest["seconds"])
        for (name in listOf("fps", "droppedShare", "latencyP50Ms", "latencyP95Ms", "light", "exposureMs", "iso")) {
            assertTrue(name, name in rest && rest[name] == null)
        }
    }

    @Test
    fun aDarkMinuteIsShortOfLight() {
        val meter = MinuteMeter(1_000_000_000L / 120)
        meter.add(row(1, exposureMs = 8.23), 0, LockControl.Stage.UNLOCKED)
        assertEquals("short", meter.rest()!!["light"])
    }

    @Test
    fun aStoppedRecordingSaysItsVerdictAndWhyItEnded() {
        val report =
            SoakReport(
                seconds = 61,
                error = null,
                encodedFrames = 7320,
                droppedFrames = 0,
                droppedShare = 0.0,
                silentFrames = 0,
                sensorDropped = 0,
                worstThermal = 1,
                worstHeadroom = null,
                worstBatteryCelsius = 36.4,
                encoderMs = Reading(20.0, 30.0),
                sensorToOutputMs = Reading(60.0, 86.0),
                light = Light(short = false, limitedShare = 0.0, exposureMs = 0.0, iso = 0),
                checkedFrames = 1830,
                worstDifferenceMs = 0.001,
            )
        val facts = stoppedFacts(report, "person", "soak-20261231-101500", 5, 91_000_000)
        assertEquals("person", facts["why"])
        assertEquals("CHECK", facts["verdict"])
        assertEquals(
            "recording PASS, duration CHECK, thermal PASS, dropped PASS, latency PASS, light PASS, times PASS",
            facts["checks"],
        )
        val failed = stoppedFacts(report.copy(error = "No frame has come"), "background", "soak-1", 1, 1)
        assertEquals("error", failed["why"])
        assertEquals("FAIL", failed["verdict"])
        assertEquals("PASS", stoppedFacts(report.copy(seconds = 1800), "person", "soak-1", 1, 1)["verdict"])
    }
}
