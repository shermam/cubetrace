package io.github.shermam.cubetrace.camera.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class GapDetectorTest {
    private val interval = 8_333_333L

    @Test
    fun steadyFramesMissNothing() {
        val gaps = GapDetector(interval)
        for (k in 0 until 1000L) assertEquals(0, gaps.add(k * interval + (k % 3) * 400_000L))
        assertEquals(1000L, gaps.frames)
        assertEquals(0L, gaps.dropped)
        assertEquals(0.0, gaps.droppedShare, 0.0)
    }

    @Test
    fun aGapOfOverOneAndAHalfIntervalsMissesItsFrames() {
        val gaps = GapDetector(interval)
        gaps.add(0)
        assertEquals(0, gaps.add(interval * 3 / 2))
        assertEquals(1, gaps.add(interval * 3 / 2 + interval * 3 / 2 + 10))
        val last = interval * 3 + 10
        assertEquals(1, gaps.add(last + 2 * interval))
        assertEquals(4, gaps.add(last + 7 * interval))
        assertEquals(6L, gaps.dropped)
        assertEquals(6.0 / 11, gaps.droppedShare, 1e-12)
    }

    @Test
    fun theRateIsTheTimestampsAcrossReadings() {
        val rate = RateMeter()
        assertNull(rate.read())
        rate.add(0)
        assertNull(rate.read())
        for (k in 1..120L) rate.add(k * 8_000_000L)
        assertEquals(125.0, rate.read()!!, 1e-9)
        // The gap between two readings counts: nothing is lost at a second's edge.
        for (k in 122..240L) rate.add(k * 8_000_000L)
        assertEquals(119 / 0.96, rate.read()!!, 1e-9)
        assertNull(rate.read())
    }
}
