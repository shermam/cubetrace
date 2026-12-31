package io.github.shermam.cubetrace.camera.core

import org.junit.Assert.assertEquals
import org.junit.Test

class BurstResultsTest {
    @Test
    fun onlyABurstsLastResultIsMeasured() {
        val bursts = BurstResults(4)
        // One frame number a burst, the real result's.
        val taken = listOf(3L, 7L, 11L).flatMap { number -> List(4) { bursts.next(number) } }
        assertEquals(List(3) { listOf(0, 0, 0, 4) }.flatten(), taken)
    }

    @Test
    fun resultsOfTheirOwnAreAllMeasured() {
        val single = BurstResults(1)
        assertEquals(listOf(1, 1, 1), List(3) { single.next(it.toLong()) })
        // A platform that does not make them up: known from the second one on.
        val bursts = BurstResults(4)
        assertEquals(listOf(0, 1, 1, 1, 1), List(5) { bursts.next(it.toLong()) })
    }
}
