package io.github.shermam.cubetrace.camera.core

import io.github.shermam.cubetrace.camera.core.SoakReport.Verdict
import org.junit.Assert.assertEquals
import org.junit.Test

class SoakReportTest {
    private val good =
        SoakReport(1800, 216_000, 215, 215.0 / 216_215, 2, Reading(20.0, 30.0), Reading(60.0, 80.0), 0)

    @Test
    fun aGoodSoakPasses() {
        assertEquals(
            List(4) { Verdict.PASS },
            listOf(good.duration, good.thermal, good.drops, good.latency),
        )
        assertEquals("PASS dropped: 215 of 216215 frames, 0.099 % (under 0.1 %)", good.lines()[2])
    }

    @Test
    fun eachLimitFails() {
        assertEquals(Verdict.FAIL, good.copy(worstThermal = 3).thermal)
        assertEquals(Verdict.FAIL, good.copy(droppedShare = 0.001).drops)
        assertEquals(Verdict.FAIL, good.copy(encodedFrames = 0, droppedShare = 0.0).drops)
        assertEquals(Verdict.CHECK, good.copy(seconds = 600).duration)
    }

    @Test
    fun theLatencyIsSureOnlyFromTheSensor() {
        assertEquals(Verdict.CHECK, good.copy(sensorToOutputMs = Reading(90.0, 120.0)).latency)
        assertEquals(Verdict.CHECK, good.copy(sensorToOutputMs = Reading(null, null)).latency)
        assertEquals(
            Verdict.FAIL,
            good.copy(sensorToOutputMs = Reading(90.0, 160.0), encoderMs = Reading(50.0, 100.0)).latency,
        )
    }
}
