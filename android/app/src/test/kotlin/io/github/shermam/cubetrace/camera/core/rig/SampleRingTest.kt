package io.github.shermam.cubetrace.camera.core.rig

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/** A ring of 10 frames a second, a keyframe a second, files of 2 s, 6 s kept: small enough to see. */
class SampleRingTest {
    @get:Rule val folder = TemporaryFolder()

    private val ring by lazy { SampleRing<String>(folder.root, keepNs = 6 * S, partNs = 2 * S) }

    /** The clock of the presentation times is an hour behind the sensor's. */
    private val base = 3_600 * S

    private fun data(k: Int) = ByteArray(5 + k % 3) { k.toByte() }

    /** Frames [from] until [to] of a recording, their times known up to [timedTo]. */
    private fun record(from: Int, to: Int, timedTo: Int = to, format: String = "a") {
        for (k in from until to) {
            val ns = k * S / 10
            val sample = ring.append(data(k), ns / 1000, k % 10 == 0, ns + base + 40_000_000, { format })
            if (sample != null && k < timedTo) ring.time(sample, ns + base, if (k % 2 == 0) ns + base + 30_000_000 else null)
        }
    }

    private fun cut(fromS: Double, toS: Double) = ring.cut(base + (fromS * S).toLong(), base + (toS * S).toLong())

    private fun SampleRing.Cut<*>.frames() = samples.map { (it.ptsUs / 100_000).toInt() }

    @Test
    fun fromTheKeyframeBeforeTheWindowToItsLastFrame() {
        record(0, 45)
        val cut = cut(1.95, 3.25)
        assertEquals((10..32).toList(), cut.frames())
        assertTrue(cut.samples.first().key)
        assertFalse(cut.truncatedStart)
        assertEquals(0L, cut.lateNs)
        assertEquals(4_400_000_000L, cut.heldNs)
        // Across the files of the ring, every frame's own bytes.
        cut.samples.forEachIndexed { k, sample -> assertArrayEquals(data(10 + k), ring.read(sample)) }
        // At a keyframe and at a frame exactly.
        assertEquals((20..30).toList(), cut(2.0, 3.0).frames())
    }

    @Test
    fun aWindowOlderThanTheRingBeginsLateAndSaysSo() {
        record(0, 95)
        // The last file begins at 8 s: those that ended before 2 s are gone.
        val cut = cut(0.5, 4.0)
        assertEquals((20..40).toList(), cut.frames())
        assertTrue(cut.truncatedStart)
        assertEquals(1_500_000_000L, cut.lateNs)
        assertEquals("the window is older than the phone's buffer", refusal { cut(0.0, 1.5) })
    }

    @Test
    fun theStorageHoldsNoMoreThanWhatIsKept() {
        record(0, 1000)
        assertTrue(folder.root.list()!!.size <= 5)
        ring.clear()
        assertEquals(0, folder.root.list()!!.size)
        assertEquals("the phone was not recording", refusal { cut(1.0, 2.0) })
    }

    @Test
    fun aCutKeepsItsFilesUntilItIsReleased() {
        record(0, 30)
        val cut = cut(0.0, 1.0)
        record(30, 300)
        assertArrayEquals(data(3), ring.read(cut.samples[3]))
        val before = folder.root.list()!!.size
        ring.release(cut)
        assertEquals(before - 1, folder.root.list()!!.size)
    }

    @Test
    fun aRecordingBeginsAtAKeyframeAndAClipNeverSpansTwo() {
        assertNull(ring.append(data(1), 100_000, false, 0, { "a" }))
        record(0, 25)
        ring.end()
        // The phone was away for half a second, and came back in another mode.
        record(30, 50, format = "b")
        val before = cut(1.0, 3.2)
        assertEquals("a", before.format)
        assertEquals((10..24).toList(), before.frames())
        val after = cut(2.0, 4.0)
        assertEquals("b", after.format)
        assertEquals((30..40).toList(), after.frames())
        assertTrue(after.truncatedStart)
        assertEquals("the phone was not recording during the window", refusal { cut(2.6, 2.8) })
        assertEquals("the phone was not recording during the window", refusal { cut(9.0, 9.5) })
    }

    @Test
    fun aPhoneThatWasTurnedBeginsATakeAtTheNextKeyframe() {
        record(0, 25)
        // Turned in the middle of a second: the frames up to the keyframe are still the first take's.
        record(25, 50, format = "turned")
        val before = cut(1.0, 2.9)
        assertEquals("a", before.format)
        assertEquals((10..29).toList(), before.frames())
        val after = cut(3.0, 4.5)
        assertEquals("turned", after.format)
        assertEquals((30..45).toList(), after.frames())
        assertFalse(after.truncatedStart)
        // Across the turn, the longer part of the window.
        assertEquals("turned", cut(2.5, 4.5).format)
        assertTrue(ring.reaches(base + 4 * S))
    }

    @Test
    fun aWindowIsReachedOnceItsFramesHaveTheirTimes() {
        assertFalse(ring.reaches(base))
        record(0, 30, timedTo = 21)
        assertTrue(ring.reaches(base + 2 * S))
        assertFalse(ring.reaches(base + 2 * S + 1))
        // What has no time yet is not cut.
        assertEquals((20..20).toList(), cut(2.0, 2.9).frames())
        ring.end()
        assertFalse("nine frames still wait for their times", ring.reaches(base + 9 * S))
    }

    @Test
    fun aRecordingThatEndedReachesNoFurther() {
        record(0, 30)
        ring.end()
        assertTrue(ring.reaches(base + 9 * S))
    }

    @Test
    fun theArrivalsPutTheSensorsClockOnThePhones() {
        assertEquals(0L, ring.arrivalOffsetNs())
        record(0, 30)
        assertEquals(30_000_000L, ring.arrivalOffsetNs())
    }

    @Test
    fun whatAnEarlierProcessLeftGoes() {
        File(folder.root, "ring-000007.bin").writeText("old")
        ring
        assertEquals(0, folder.root.list()!!.size)
    }

    private fun refusal(cut: () -> Unit) = assertThrows(CutRefused::class.java) { cut() }.message

    private companion object {
        const val S = 1_000_000_000L
    }
}
