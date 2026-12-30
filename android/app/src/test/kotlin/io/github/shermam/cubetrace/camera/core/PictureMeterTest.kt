package io.github.shermam.cubetrace.camera.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PictureMeterTest {
    private fun picture(level: (Int, Int) -> Int) =
        ByteArray(64 * 36) { level(it % 64, it / 64).toByte() }

    @Test
    fun motionIsTheChangeFromThePreviousPicture() {
        val meter = PictureMeter(64, 36)
        assertEquals(PictureMetrics(0.0, 0.0, 0.0), meter.measure(picture { _, _ -> 100 }))
        // Noise under the threshold moves the mean, not the changed area.
        assertEquals(PictureMetrics(12.0, 0.0, 0.0), meter.measure(picture { _, _ -> 112 }))
        val quarter = meter.measure(picture { x, _ -> if (x < 16) 212 else 112 })
        assertEquals(25.0, quarter.motionMean, 0.0)
        assertEquals(0.25, quarter.motionChanged, 0.0)
        // Bytes over 127 are levels, not negative numbers.
        assertEquals(0.0, meter.measure(picture { x, _ -> if (x < 16) 212 else 112 }).motionMean, 0.0)
    }

    @Test
    fun edgesAreSharp() {
        val sharp = PictureMeter(64, 36).measure(picture { x, _ -> if (x % 8 < 4) 0 else 200 }).sharpness
        val soft = PictureMeter(64, 36).measure(picture { x, _ -> x * 3 }).sharpness
        assertTrue(sharp > 1000)
        assertEquals(0.0, soft, 1e-9)
    }
}
