package io.github.shermam.cubetrace.camera.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StreamWatchTest {
    private val second = 1_000_000_000L
    private val watch = StreamWatch(startNs = 0, limitNs = 3 * second)

    @Test
    fun aSessionWithoutAFrameIsSaid() {
        assertNull(watch.verdict(3 * second))
        assertEquals(
            "The camera's frames do not flow: the preview had 0, the last 4000 ms ago, " +
                "the encoder had 0, the last 4000 ms ago",
            watch.verdict(4 * second),
        )
    }

    @Test
    fun oneSilentStreamIsEnough() {
        assertTrue(watch.onPreview(second))
        assertFalse(watch.onPreview(5 * second))
        assertTrue(watch.onEncoded(second))
        assertEquals(
            "The camera's frames do not flow: the encoder had 1, the last 4000 ms ago",
            watch.verdict(5 * second),
        )
        watch.onEncoded(5 * second)
        assertNull(watch.verdict(6 * second))
    }

    @Test
    fun theRatesAreOfTheTimeSinceTheLastReading() {
        for (k in 0 until 60L) watch.onPreview(k * second / 30)
        for (k in 0 until 240L) watch.onEncoded(k * second / 120)
        assertEquals("the preview 30 fps, the encoder 120 fps", watch.rates(2 * second))
        assertEquals("the preview 0 fps, the encoder 0 fps", watch.rates(4 * second))
    }
}
