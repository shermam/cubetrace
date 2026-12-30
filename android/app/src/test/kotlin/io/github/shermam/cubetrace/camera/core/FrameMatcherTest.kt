package io.github.shermam.cubetrace.camera.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FrameMatcherTest {
    private val interval = 8_333_333L
    private val boot = 900_000_000_000_000L

    private fun results(matcher: FrameMatcher, count: Int = 120) {
        for (k in 0 until count) matcher.addResult(boot + k * interval, boot + k * interval + 50_000_000L)
    }

    @Test
    fun findsTheTimeThePhoneSlept() {
        val slept = 7_200_000_000_123L
        // The offset the app measured is some µs off the one the camera service used.
        val matcher = FrameMatcher(interval, listOf(slept + 9_000L, 0L))
        results(matcher)
        val pts = List(60) { (boot + (it + 10) * interval - slept) / 1000 }
        assertTrue(matcher.chooseBase(pts))
        assertEquals(slept + 9_000L, matcher.baseNs)
        assertEquals(FrameMatcher.Match(boot + 10 * interval, boot + 10 * interval + 50_000_000L), matcher.match(pts[0]))
    }

    @Test
    fun findsBuffersOnTheSensorsClock() {
        val matcher = FrameMatcher(interval, listOf(5_000_000_000L + 3_000_000L, 0L))
        results(matcher, 1200)
        assertTrue(matcher.chooseBase(List(60) { (boot + (it + 700) * interval) / 1000 }))
        assertEquals(0L, matcher.baseNs)
    }

    @Test
    fun waitsForEnoughResultsAndCanSettle() {
        val matcher = FrameMatcher(interval, listOf(1_000L, 0L))
        assertFalse(matcher.chooseBase(List(60) { boot / 1000 + it * 8333L }))
        assertNull(matcher.baseNs)
        matcher.assumeBase()
        assertEquals(1_000L, matcher.baseNs)
        assertEquals(5_001_000L, matcher.sensorTime(5_000))
    }

    @Test
    fun aFrameWithoutAResultHasNoMatch() {
        val matcher = FrameMatcher(interval, listOf(0L))
        for (k in 0 until 100) if (k != 50) matcher.addResult(boot + k * interval, 0)
        matcher.assumeBase()
        assertNull(matcher.match((boot + 50 * interval) / 1000))
        assertNull(matcher.match((boot + 100 * interval) / 1000))
        assertEquals(boot + 51 * interval, matcher.match((boot + 51 * interval) / 1000)?.timestampNs)
    }

    @Test
    fun countsTheQueueAndForgets() {
        val matcher = FrameMatcher(interval, listOf(0L))
        assertEquals(0, matcher.newerThan(0))
        results(matcher)
        assertEquals(4, matcher.newerThan(boot + 115 * interval))
        matcher.assumeBase()
        matcher.forgetBefore(boot + 100 * interval)
        assertNull(matcher.match((boot + 99 * interval) / 1000))
        assertEquals(boot + 100 * interval, matcher.match((boot + 100 * interval) / 1000)?.timestampNs)
    }
}
