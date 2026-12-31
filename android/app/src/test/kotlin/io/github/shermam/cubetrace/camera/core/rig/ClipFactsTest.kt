package io.github.shermam.cubetrace.camera.core.rig

import io.github.shermam.cubetrace.camera.core.previewTimeNs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ClipFactsTest {
    @get:Rule val folder = TemporaryFolder()

    private fun bytes(hex: String) = hex.split(' ').map { it.toInt(16).toByte() }.toByteArray()

    @Test
    fun theCodecStringsOfTheParameterSets() {
        // High, level 4.0; the picture parameter set after it.
        assertEquals("avc1.640028", codecString(false, bytes("00 00 00 01 67 64 00 28 ac d9 00 00 00 01 68 eb")))
        // Main, main tier, level 5.1, progressive and frames only: the video parameter set comes first, and 03 keeps
        // two zeros from looking like a start code.
        val hevc =
            "00 00 00 01 40 01 0c 01 ff ff 01 60 00 00 03 00 90 00 00 03 00 00 03 00 99 95 98 09 " +
                "00 00 00 01 42 01 01 01 60 00 00 03 00 90 00 00 03 00 00 03 00 99 a0 03 c0 80 10 e5 " +
                "00 00 00 01 44 01 c1 72 b4 62 40"
        assertEquals("hvc1.1.6.L153.90", codecString(true, bytes(hevc)))
        // Nothing to read it from.
        assertEquals("hvc1", codecString(true, ByteArray(0)))
        assertEquals("avc1", codecString(false, bytes("00 00 01 68 eb")))
    }

    @Test
    fun theMotionOfAClipFromItsFirstFrame() {
        val log = MotionLog(keepNs = 1_000_000_000)
        for (k in 0..60) log.add(k * 33_333_333L, k / 100.0)
        assertEquals(
            mapOf("atMs" to listOf(6.7, 40.0), "changed" to listOf(0.4, 0.41)),
            log.within(40 * 33_333_333L - 6_666_667, 41 * 33_333_333L),
        )
        assertNull("forgotten", log.within(0, 500_000_000))
        val long = MotionLog(keepNs = Long.MAX_VALUE / 2)
        for (k in 0L..3_600) long.add(k, 0.0)
        assertNull("more than the protocol takes", long.within(0, 3_600))
        assertEquals(3_600, long.within(1, 3_600)!!.getValue("atMs").size)
    }

    @Test
    fun theLatenciesOfTheFramesThatHaveAResult() {
        val ring = SampleRing<String>(folder.root)
        val samples =
            (0L..9).map { k ->
                ring.append(ByteArray(1), k * 8_333, k == 0L, k * 8_333_333 + 75_000_000, { "" })!!.also {
                    ring.time(it, k * 8_333_333, if (k % 4 == 3L) k * 8_333_333 + 41_260_000 else null)
                }
            }
        val (capture, encode) = clipLatencies(samples, phoneClock = true)
        assertEquals(mapOf("p50" to 41.3, "p95" to 41.3, "basis" to "capture-time"), capture)
        assertEquals(mapOf("p50" to 33.7, "p95" to 33.7), encode)
        assertNull("a clock that says nothing of the phone's", clipLatencies(samples, phoneClock = false).first)
        assertEquals(null to null, clipLatencies(samples.take(2), phoneClock = true))
    }

    @Test
    fun aPreviewFramesTimeOnTheSensorsClock() {
        val slept = 3_600_000_000_000L
        assertEquals(9_000L, previewTimeNs(9_000L, 50_009_000L, slept))
        // A phone that puts the monotonic clock on the preview too.
        assertEquals(slept + 9_000L, previewTimeNs(9_000L, slept + 50_009_000L, slept))
        assertEquals("neither: as it is", 9_000L, previewTimeNs(9_000L, slept / 2, slept))
    }
}
