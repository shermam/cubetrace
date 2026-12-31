package io.github.shermam.cubetrace.camera.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LightMeterTest {
    private fun light(fps: Int, vararg results: Pair<Double, Int>) =
        LightMeter(1_000_000_000L / fps).apply { results.forEach { add(it.first, it.second) } }.read()

    @Test
    fun theFirstRecordingsOnTheG60WereDark() {
        assertEquals(Light(true, 1.0, 8.23, 1600), light(120, 8.23 to 1600, 8.23 to 1600))
        assertEquals(Light(true, 1.0, 4.07, 1600), light(240, 4.07 to 1600))
    }

    @Test
    fun itTakesBothTheLimitAndTheNoiseAndMoreThanHalf() {
        assertEquals(false, light(120, 8.23 to 800)?.short)
        assertEquals(false, light(120, 4.07 to 1600)?.short)
        assertEquals(false, light(120, 8.23 to 1600, 5.0 to 400)?.short)
        assertEquals(true, light(120, 8.23 to 1600, 8.23 to 1200, 5.0 to 400)?.short)
    }

    @Test
    fun nothingReportedIsNothingSaid() {
        assertNull(LightMeter(1).apply { add(null, 100) }.read())
    }
}
