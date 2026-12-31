package io.github.shermam.cubetrace.camera.core

import io.github.shermam.cubetrace.camera.core.SoakReport.Verdict
import org.junit.Assert.assertEquals
import org.junit.Test

class SoakReportTest {
    private val good =
        SoakReport(
            seconds = 1800,
            error = null,
            encodedFrames = 216_000,
            droppedFrames = 215,
            droppedShare = 215.0 / 216_215,
            silentFrames = 0,
            sensorDropped = 4,
            worstThermal = 2,
            worstHeadroom = null,
            worstBatteryCelsius = 41.5,
            encoderMs = Reading(20.0, 30.0),
            sensorToOutputMs = Reading(60.0, 80.0),
            light = Light(short = false, limitedShare = 0.2, exposureMs = 8.23, iso = 1000),
            checkedFrames = 54_000,
            worstDifferenceMs = 0.004,
        )

    @Test
    fun aGoodSoakPasses() {
        assertEquals(
            List(7) { Verdict.PASS },
            listOf(good.completion, good.duration, good.thermal, good.drops, good.latency, good.lightVerdict, good.times),
        )
        assertEquals(
            "PASS dropped: 215 of 216215 frames, 0.099 % (under 0.1 %); 0 of them after the last frame",
            good.lines()[3],
        )
    }

    @Test
    fun eachLimitFails() {
        assertEquals(Verdict.FAIL, good.copy(worstThermal = 3).thermal)
        assertEquals(Verdict.FAIL, good.copy(droppedShare = 0.001).drops)
        assertEquals(Verdict.FAIL, good.copy(encodedFrames = 0, droppedShare = 0.0).drops)
        assertEquals(Verdict.CHECK, good.copy(seconds = 600).duration)
        assertEquals(Verdict.FAIL, good.copy(error = "No frame has come").completion)
        assertEquals(Verdict.CHECK, good.copy(checkedFrames = 0).times)
    }

    @Test
    fun aDarkSceneIsSaid() {
        val dark = good.copy(light = Light(short = true, limitedShare = 1.0, exposureMs = 8.234, iso = 1600))
        assertEquals(
            "CHECK light: the auto-exposure was at its limit (8.23 ms, ISO 1600): more light, or expect noise",
            dark.lines().single { "light:" in it },
        )
        assertEquals(Verdict.CHECK, good.copy(light = null).lightVerdict)
    }

    @Test
    fun aStatusOfNoneIsCoolOnlyOnAPhoneThatReportsHeat() {
        val none = good.copy(worstThermal = 0)
        assertEquals(Verdict.CHECK, none.thermal)
        assertEquals(Verdict.PASS, none.copy(worstHeadroom = 0.6).thermal)
        assertEquals(Verdict.FAIL, good.copy(worstThermal = 3, worstHeadroom = 0.6).thermal)
    }

    @Test
    fun aHotBatteryIsForAPersonToJudgeWhateverTheStatus() {
        val hot = good.copy(worstThermal = 0, worstHeadroom = 0.6, worstBatteryCelsius = 54.8)
        assertEquals(Verdict.CHECK, hot.thermal)
        assertEquals(
            "CHECK thermal: worst status none (at most moderate), headroom 0.6 (1 is severe), battery at most " +
                "54.8 °C; HOT: 45 °C or more, give it air or take it off its charger",
            hot.lines()[2],
        )
        assertEquals(Verdict.PASS, hot.copy(worstBatteryCelsius = 44.9).thermal)
        assertEquals(Verdict.FAIL, hot.copy(worstThermal = 3).thermal)
    }

    @Test
    fun theHostIsToldThatThePhoneIsHot() {
        assertEquals("ok", thermalHint(0, 44.9))
        assertEquals("ok", thermalHint(1, null))
        assertEquals("throttled", thermalHint(0, 45.0))
        assertEquals("throttled", thermalHint(2, 30.0))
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
