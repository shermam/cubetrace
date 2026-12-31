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
import java.io.RandomAccessFile
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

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
    fun aChangeOfModeIsATakeOfItsOwnAndAWindowAcrossItKeepsItsLongerPart() {
        val (full, hd) = "1080p120" to "720p240"
        record(0, 25, format = full)
        ring.end()
        // While the camera opens again, what was asked for before is cut of what there is.
        assertTrue(ring.reaches(base + 3 * S))
        assertEquals(full, cut(1.0, 3.0).format)
        // Two seconds later, at the same place of the ring but in files of its own.
        record(40, 65, format = hd)
        val before = cut(0.5, 5.0)
        assertEquals(full, before.format)
        assertEquals((0..24).toList(), before.frames())
        val after = cut(2.0, 6.0)
        assertEquals(hd, after.format)
        assertEquals((40..60).toList(), after.frames())
        assertTrue("it begins later than asked", after.truncatedStart)
        assertEquals(2_000_000_000L, after.lateNs)
        after.samples.forEachIndexed { k, sample -> assertArrayEquals(data(40 + k), ring.read(sample)) }
        // One in the new mode alone is whole.
        val whole = cut(4.5, 6.0)
        assertEquals(hd, whole.format)
        assertFalse(whole.truncatedStart)
    }

    /**
     * The thread that times the frames holds the recorder's lock, for which the encoder's callback waits: a
     * storage that takes its time must not hold it.
     */
    @Test
    fun aSlowWriteHoldsUpNothingButItsOwnThread() {
        val writing = CountDownLatch(1)
        val storage = CountDownLatch(1)
        var slow = false
        val ring =
            SampleRing<String>(folder.root, keepNs = 6 * S, partNs = 2 * S) { channel, bytes, at ->
                if (slow) {
                    writing.countDown()
                    storage.await()
                }
                channel.write(bytes, at)
            }
        val samples = (0 until 20).map { ring.append(data(it), it * 100_000L, it % 10 == 0, 0, { "a" })!! }
        slow = true
        val writer = thread { ring.append(data(20), 2_000_000, true, 0, { "a" }) }
        try {
            assertTrue(writing.await(10, TimeUnit.SECONDS))
            val others =
                thread {
                    samples.forEachIndexed { k, sample -> ring.time(sample, k * S / 10, null) }
                    val cut = ring.cut(0, S)
                    assertArrayEquals(data(3), ring.read(cut.samples[3]))
                    ring.release(cut)
                }
            others.join(10_000)
            assertFalse("the ring waited for the storage", others.isAlive)
            assertTrue(ring.reaches(19 * S / 10))
            assertFalse("a frame is in the ring once it is written", ring.reaches(2 * S))
            // Cleared under the write: the file goes when the write is through.
            ring.clear()
        } finally {
            storage.countDown()
        }
        writer.join(10_000)
        assertEquals(0, folder.root.list()!!.size)
    }

    @Test
    fun aClearWhileAFileIsOpenedLeavesNoFrameOfADeletedOne() {
        var clearing = false
        lateinit var ring: SampleRing<String>
        ring =
            SampleRing(folder.root, keepNs = 6 * S, partNs = 2 * S, open = { file ->
                if (clearing) ring.clear()
                RandomAccessFile(file, "rw").channel
            })
        fun add(k: Int) =
            ring.append(data(k), k * 100_000L, k % 10 == 0, 0, { "a" })!!.also { ring.time(it, k * S / 10, null) }
        (0 until 20).forEach(::add)
        // The next file is due at 2 s.
        clearing = true
        add(20)
        clearing = false
        (21 until 30).forEach(::add)
        assertEquals("the window is older than the phone's buffer", refusal { ring.cut(0, S) })
        val cut = ring.cut(S, 5 * S / 2)
        assertEquals((20..25).toList(), cut.frames())
        assertTrue(cut.truncatedStart)
        cut.samples.forEachIndexed { k, sample -> assertArrayEquals(data(20 + k), ring.read(sample)) }
        ring.release(cut)
        assertEquals(1, folder.root.list()!!.size)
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
