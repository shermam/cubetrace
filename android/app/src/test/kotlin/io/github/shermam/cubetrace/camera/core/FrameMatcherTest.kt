package io.github.shermam.cubetrace.camera.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FrameMatcherTest {
    private val interval = 8_333_333L
    private val boot = 900_000_000_000_000L

    /** The time of frame [k]: the sensor's own jitter, as no nominal interval has it. */
    private fun time(k: Int) = boot + k * interval + (k * 7 % 5) * 40_000L

    /** One measured result a burst of 4, for its last frame. */
    private fun results(matcher: FrameMatcher, frames: Int = 120) {
        for (k in 3 until frames step 4) matcher.addResult(time(k), time(k) + 50_000_000L)
    }

    @Test
    fun findsTheTimeThePhoneSlept() {
        val slept = 7_200_000_000_123L
        // The offset the app measured is some µs off the one the camera service used.
        val matcher = FrameMatcher(interval, listOf(slept + 9_000L, 0L))
        results(matcher)
        val pts = List(100) { (time(it) - slept) / 1000 }
        assertTrue(matcher.chooseBase(pts))
        assertEquals(slept.toDouble(), matcher.baseNs!!.toDouble(), 1_000.0)
        // Every frame has its own time, with its jitter; the burst's last one a result as well.
        for (k in 0 until 100) {
            assertEquals(time(k).toDouble(), matcher.sensorTime(pts[k]).toDouble(), 2_000.0)
            val match = if (k % 4 == 3) FrameMatcher.Match(time(k), time(k) + 50_000_000L) else null
            assertEquals(match, matcher.match(pts[k]))
        }
    }

    @Test
    fun findsBuffersOnTheSensorsClock() {
        val matcher = FrameMatcher(interval, listOf(5_003_000_000L, 0L))
        results(matcher, 1200)
        assertTrue(matcher.chooseBase(List(100) { time(it + 700) / 1000 }))
        assertEquals(0.0, matcher.baseNs!!.toDouble(), 1_000.0)
    }

    @Test
    fun waitsForEnoughResultsAndCanSettle() {
        val matcher = FrameMatcher(interval, listOf(1_000L, 0L))
        assertFalse(matcher.chooseBase(List(60) { time(it) / 1000 }))
        assertNull(matcher.baseNs)
        matcher.assumeBase()
        assertEquals(1_000L, matcher.baseNs)
        assertEquals(5_001_000L, matcher.sensorTime(5_000))
    }

    @Test
    fun knowsWhetherAResultMayStillCome() {
        val matcher = FrameMatcher(interval, listOf(0L))
        matcher.assumeBase()
        assertFalse(matcher.covers(time(0) / 1000))
        results(matcher)
        assertTrue(matcher.covers(time(118) / 1000))
        assertTrue(matcher.covers(time(119) / 1000))
        assertFalse(matcher.covers(time(120) / 1000))
    }

    @Test
    fun forgetsTheOldResults() {
        val matcher = FrameMatcher(interval, listOf(0L))
        results(matcher)
        matcher.assumeBase()
        matcher.forgetBefore(time(103))
        assertNull(matcher.match(time(99) / 1000))
        assertEquals(time(103), matcher.match(time(103) / 1000)?.timestampNs)
    }
}
