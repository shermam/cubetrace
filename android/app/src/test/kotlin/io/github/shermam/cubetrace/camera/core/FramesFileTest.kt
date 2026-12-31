package io.github.shermam.cubetrace.camera.core

import groovy.json.JsonSlurper
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Locale
import kotlin.math.abs

class FramesFileTest {
    private val app = AppBuild("0.5.0", "abc1234")

    private fun frame(ns: Long, key: Boolean = false, arrivalNs: Long? = null) = TimedFrame(ns, key, arrivalNs)

    private fun json(frames: List<TimedFrame>, phoneClock: Boolean = true) =
        framesJson("phone-rear", "soak", app, frames, phoneClock)

    @Suppress("UNCHECKED_CAST")
    private fun parse(text: String) = JsonSlurper().parseText(text) as Map<String, Any>

    @Test
    fun theFieldsOfSchema2AndNoOthers() {
        val start = 5_000_000_000_000L
        val frames = List(5) { frame(start + it * 8_333_333L, it % 2 == 0, start + it * 8_333_333L + 40_000_000L) }
        val file = parse(json(frames))
        assertEquals(
            setOf("schema", "camera", "segment", "app", "t0HostMs", "dtMs", "keyframes", "arrival"),
            file.keys,
        )
        assertEquals(2, file["schema"])
        assertEquals("phone-rear", file["camera"])
        assertEquals("soak", file["segment"])
        assertEquals(mapOf("version" to "0.5.0", "commit" to "abc1234"), file["app"])
        assertEquals(5_000_000, (file["t0HostMs"] as Number).toInt())
        assertEquals(listOf(0, 2, 4), file["keyframes"])
        assertEquals(listOf(0.0, 8.3, 8.4, 8.3, 8.3), (file["dtMs"] as List<*>).map { (it as Number).toDouble() })
        assertEquals(mapOf("offsetMs" to 40, "residualP95Ms" to 0), file["arrival"])
    }

    @Test
    fun theRoundingNeverDrifts() {
        // A minute at 120 and at 240 fps and at an odd rate: rounding each interval would drift by seconds' worth.
        for (interval in listOf(8_333_333L, 4_166_667L, 8_349_999L, 16_666_667L)) {
            val start = 123_456_789_012_345L
            val times = LongArray(14_400) { start + it * interval + (it % 7) * 1_013L }
            val tenths = intervalTenths(times)
            assertEquals(0L, tenths[0])
            var sum = 0L
            for (k in times.indices) {
                sum += tenths[k]
                val exact = (times[k] - start) / 1e6
                assertTrue("frame $k at $interval ns", abs(sum / 10.0 - exact) <= 0.05 + 1e-9)
            }
        }
    }

    @Test
    fun roundsHalfUpAsTheWebCapture() {
        // 0.05 ms and 0.15 ms: Math.round gives 1 and 2 tenths.
        assertArrayEquals(longArrayOf(0, 1, 1), intervalTenths(longArrayOf(0, 50_000, 150_000)))
    }

    @Test
    fun aDroppedFrameIsADoubleInterval() {
        val frames = listOf(0L, 1L, 3L, 4L).map { frame(it * 8_333_333L, it == 0L) }
        val dt = (parse(json(frames))["dtMs"] as List<*>).map { (it as Number).toDouble() }
        assertEquals(listOf(0.0, 8.3, 16.7, 8.3), dt)
    }

    @Test
    fun theArrivalFitIsTheMedianAndTheResidualsP95() {
        val latenciesMs = listOf(30, 31, 32, 33, 90)
        val frames = latenciesMs.mapIndexed { k, ms -> frame(k * 10_000_000L, k == 0, k * 10_000_000L + ms * 1_000_000L) }
        assertEquals(ArrivalFit(32.0, 58.0), arrivalFit(frames))
        // Frames without a result are left out; none at all fits nothing.
        assertEquals(ArrivalFit(32.0, 58.0), arrivalFit(frames + frame(60_000_000L)))
        assertEquals(ArrivalFit(0.0, 0.0), arrivalFit(listOf(frame(0, true))))
    }

    @Test
    fun theFirstFramesTimeGoesThroughTheFitOnlyOffThePhonesClock() {
        val frames = List(3) { frame(1_000_000_000L + it * 10_000_000L, it == 0, 9_000_000_000L + it * 10_000_000L) }
        assertEquals(1000.0, (parse(json(frames))["t0HostMs"] as Number).toDouble(), 0.0)
        assertEquals(9000.0, (parse(json(frames, phoneClock = false))["t0HostMs"] as Number).toDouble(), 0.0)
    }

    @Test
    fun refusesWhatIsNotAClip() {
        assertThrows(IllegalArgumentException::class.java) { json(emptyList()) }
        assertThrows(IllegalArgumentException::class.java) { json(listOf(frame(0, false))) }
        assertThrows(IllegalArgumentException::class.java) { json(listOf(frame(10_000_000, true), frame(0))) }
    }

    @Test
    fun decimalsArePlainInAnyLanguage() {
        val before = Locale.getDefault()
        try {
            Locale.setDefault(Locale.forLanguageTag("pt-BR"))
            assertEquals("1730640017211.9", decimal(1730640017211.9, 2))
            assertEquals("12345678.25", decimal(12345678.25, 2))
            assertEquals("0", decimal(0.0, 2))
            assertEquals("-0.5", decimal(-0.5, 1))
            assertEquals("0.05", decimal(0.05, 2))
            assertEquals("3", decimal(3.0, 0))
        } finally {
            Locale.setDefault(before)
        }
    }
}
