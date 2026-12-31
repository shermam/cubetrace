package io.github.shermam.cubetrace.camera.core.rig

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/** `cut-done`'s `clip`, as the cutter gives it. */
val CLIP: Map<String, Any?> =
    mapOf(
        "codec" to "hvc1.1.6.L153.90",
        "audio" to null,
        "width" to 1920,
        "height" to 1080,
        "fpsNominal" to 120.0,
        "frames" to 1200,
        "crop" to null,
        "truncatedStart" to false,
        "lateMs" to 0.0,
        "bufferSeconds" to 180.2,
        "audioMissing" to null,
        "captureLatencyMs" to mapOf("p50" to 41.0, "p95" to 48.0, "basis" to "capture-time"),
        "encodeLatencyMs" to mapOf("p50" to 33.0, "p95" to 45.0),
        "motion" to mapOf("atMs" to listOf(0.0, 33.3), "changed" to listOf(0.0, 0.25)),
    )

class ClipStagingTest {
    @get:Rule val folder = TemporaryFolder()

    private val staging by lazy { ClipStaging(folder.root) }

    private fun staged(session: String, attempt: Long, segment: String = "solve", stagedMs: Long = 100): StagedClip {
        val into = staging.folder(session, attempt).apply { mkdirs() }
        val files = listOf("phone-rear.$segment.frames.json", "phone-rear.$segment.mp4")
        files.forEach { File(into, it).writeText("$session $attempt $it") }
        val sizes = files.map { it to File(into, it).length() }
        return StagedClip(session, attempt, 1_790_000_002_500.5, segment, stagedMs, CLIP, sizes).also(staging::add)
    }

    @Test
    fun theIndexGivesBackWhatWasStagedToAnotherProcess() {
        val clip = staged("one", 17)
        staged("one", 17, "scramble")
        assertTrue(File(folder.root, "sessions/one/attempts/17/phone-rear.solve.mp4").isFile)
        val read = ClipStaging(folder.root).list()
        assertEquals(listOf("solve", "scramble"), read.map { it.segment })
        assertTrue(clip.same(read[0]))
        assertEquals("the same offer goes to the host", clip.offer, read[0].offer)
        assertEquals(listOf("frames", "mp4"), (clip.offer.fields["files"] as List<*>).map { (it as Map<*, *>)["kind"] })
    }

    @Test
    fun aClipTakesThePlaceOfTheOneOfItsAttemptAndSegment() {
        val first = staged("one", 17, stagedMs = 100)
        val second = staged("one", 17, stagedMs = 200)
        assertTrue(staging.list().single().same(second))
        // The host's word on the first says nothing of the second, whose files have the same names.
        staging.remove(first)
        assertTrue(staging.files(second).all { it.isFile })
        staging.remove(second)
        assertTrue(staging.list().isEmpty())
        assertFalse(staging.files(second).any { it.exists() })
    }

    @Test
    fun otherSessionsOldClipsAndLeftoversGo() {
        val old = staged("one", 1, stagedMs = 100)
        val kept = staged("one", 2, stagedMs = 200)
        val other = staged("two", 3, stagedMs = 300)
        val leftover = File(staging.folder("one", 2), "phone-rear.scramble.mp4.part").apply { writeText("half") }
        staging.prune(150, null)
        assertEquals(listOf(2L, 3L), staging.list().map { it.attempt })
        assertFalse(staging.files(old)[0].exists())
        assertFalse(leftover.exists())
        staging.prune(150, "one")
        assertTrue(staging.list().single().same(kept))
        assertFalse(File(folder.root, "sessions/two").exists())
        assertFalse(staging.files(other)[0].exists())
        assertTrue(staging.files(kept).all { it.isFile })
    }

    @Test
    fun whatTheIndexCannotSayIsLeftOut() {
        assertTrue(staging.list().isEmpty())
        val clip = staged("one", 1)
        val index = File(folder.root, "index.json")
        val text = index.readText()
        index.writeText(text.replace("\"clips\":[", "\"clips\":[{\"session\":\"one\"},"))
        assertTrue(staging.list().single().same(clip))
        // A clip whose file is gone has nothing to send.
        staging.files(clip)[1].delete()
        assertTrue(staging.list().isEmpty())
        index.writeText("{\"clips\"")
        assertTrue(staging.list().isEmpty())
    }
}
