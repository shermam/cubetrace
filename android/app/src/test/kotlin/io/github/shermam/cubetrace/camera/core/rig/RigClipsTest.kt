package io.github.shermam.cubetrace.camera.core.rig

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.rules.Timeout
import java.io.File

class RigClipsTest {
    @get:Rule val folder = TemporaryFolder()

    @get:Rule val timeout: Timeout = Timeout.seconds(20)

    private val scheduler = FakeScheduler()
    private val channel = FakeChannel()
    private val staging by lazy { ClipStaging(folder.root) }
    private val pendings = ArrayList<Int>()
    private val failures = ArrayList<String>()

    /** The recording: how far it reaches, what was cut of it, and why it cannot be. */
    private var reached = Double.MAX_VALUE
    private val cuts = ArrayList<CutRequest>()
    private var refusal: String? = null
    private val cutter =
        object : Cutter {
            override fun reaches(toMs: Double) = toMs <= reached

            override fun cut(request: CutRequest, folder: File, done: (Result<Map<String, Any?>>) -> Unit) {
                cuts += request
                val made =
                    refusal?.let { Result.failure(CutRefused(it)) } ?: runCatching {
                        File(folder, request.framesFile).writeText("frames of ${request.attempt}")
                        File(folder, request.videoFile).writeText("video of ${request.attempt}")
                        CLIP
                    }
                scheduler.post { done(made) }
            }
        }
    private lateinit var clips: RigClips

    /** The host answers what is sent. */
    private var answered = false

    private fun clips() =
        RigClips(
            scheduler,
            staging,
            cutter,
            // A file that nobody takes would block the one thread of this test, as it does the app's sending thread.
            { task -> if (answered) scheduler.post(task) },
            object : RigClips.Listener {
                override fun onPending(clips: Int) {
                    pendings += clips
                }

                override fun onCutFailed(request: CutRequest, reason: String, delayMs: Long) {
                    failures += reason
                }

                override fun onNote(line: String) = Unit
            },
        )

    @Before
    fun joined() {
        clips = clips()
        clips.join("session")
    }

    /** The host's part of the files: it has none, and takes every one. */
    private fun take(from: FakeChannel = channel) {
        answered = true
        from.onSend = {
            if (it is Control && it.type == "file-begin") {
                clips.onMessage(host("file-resume", "id" to it.long("id"), "offset" to 0))
            }
            if (it is Control && it.type == "file-done") {
                clips.onMessage(host("file-ack", "id" to it.long("id"), "offset" to 0, "done" to true))
            }
        }
    }

    private fun cut(attempt: Int = 17, segment: String = "solve", shown: Double = 2_500.5, inMs: Double = 1_000.0) =
        host(
            "cut",
            "attempt" to attempt,
            "scrambleShown" to shown,
            "segment" to segment,
            "fromRemoteMs" to scheduler.nowMs() - 10_000,
            "toRemoteMs" to scheduler.nowMs() + inMs,
            "reason" to "ended",
            "camera" to "phone-rear-2",
        )

    private fun acknowledge(attempt: Int = 17, segment: String = "solve", shown: Double = 2_500.5, stored: Boolean = true) =
        clips.onMessage(
            host(
                "clip-ack",
                "attempt" to attempt,
                "scrambleShown" to shown,
                "segment" to segment,
                "stored" to stored,
                "reason" to "",
            ),
        )

    @Test
    fun aCutIsMadeOnceItsWindowIsRecordedThenOfferedAndSentTheFramesFirst() {
        take()
        clips.attach(channel)
        reached = 0.0
        clips.onMessage(cut())
        scheduler.advance(1_249)
        assertTrue(cuts.isEmpty())
        // The window's end is past, its last frames have no times yet.
        scheduler.advance(1_000)
        assertTrue(cuts.isEmpty())
        reached = Double.MAX_VALUE
        scheduler.advance(200)
        assertEquals("phone-rear-2.solve.mp4", cuts.single().videoFile)

        val offer = channel.of("cut-done").single()
        assertEquals(17L, offer.long("attempt"))
        assertEquals(2_500.5, offer.number("scrambleShown"), 0.0)
        assertEquals("hvc1.1.6.L153.90", offer.map("clip")["codec"])
        assertEquals(
            listOf("phone-rear-2.solve.frames.json" to "frames", "phone-rear-2.solve.mp4" to "mp4"),
            channel.of("file-begin").map { it.text("name") to it.text("kind") },
        )
        assertEquals("frames of 17video of 17", channel.chunks.joinToString("") { it.bytes.decodeToString() })
        assertEquals(1, clips.pending)

        acknowledge()
        assertEquals(0, clips.pending)
        assertTrue(staging.list().isEmpty())
        assertFalse(File(staging.folder("session", 17), "phone-rear-2.solve.mp4").exists())
    }

    @Test
    fun aRecordingThatNeverReachesTheWindowsEndIsCutAsItIs() {
        clips.attach(channel)
        reached = 0.0
        clips.onMessage(cut())
        scheduler.advance(7_000)
        assertEquals(1, cuts.size)
    }

    @Test
    fun aCutThatCannotBeMadeIsAnswered() {
        clips.attach(channel)
        refusal = "the phone was not recording"
        clips.onMessage(cut())
        scheduler.advance(2_000)
        val answer = channel.of("cut-failed").single()
        assertEquals("the phone was not recording", answer.text("reason"))
        assertEquals("solve", answer.text("segment"))
        assertEquals(listOf("the phone was not recording"), failures)
        // Asked again, it is tried again.
        refusal = null
        clips.onMessage(cut(inMs = -1_000.0))
        scheduler.advance()
        assertEquals(1, channel.of("cut-done").size)
    }

    @Test
    fun aCutAskedAgainIsMadeOnce() {
        clips.attach(channel)
        clips.onMessage(cut())
        clips.onMessage(cut())
        scheduler.advance(2_000)
        clips.onMessage(cut())
        scheduler.advance(2_000)
        assertEquals(1, cuts.size)
    }

    @Test
    fun anAttemptBegunAgainReplacesItsClip() {
        clips.attach(channel)
        clips.onMessage(cut(shown = 1.0))
        scheduler.advance(2_000)
        clips.onMessage(cut(shown = 2.0))
        assertEquals(0, clips.pending)
        scheduler.advance(2_000)
        assertEquals(2, cuts.size)
        assertEquals(2.0, staging.list().single().scrambleShown, 0.0)
        // The host's word on the first one is not on the second.
        acknowledge(shown = 1.0)
        assertEquals(1, clips.pending)
    }

    @Test
    fun aClipNotAcknowledgedIsOfferedOverEachConnectionTheOldestFirst() {
        clips.attach(channel)
        clips.onMessage(cut(attempt = 1))
        clips.onMessage(cut(attempt = 2))
        // The connection drops at the first file.
        answered = true
        channel.onSend = { if (it is Control && it.type == "file-begin") clips.detach("dropped") }
        scheduler.advance(2_000)
        assertEquals(listOf(1L), channel.of("cut-done").map { it.long("attempt") })

        val next = FakeChannel()
        take(next)
        clips.attach(next)
        scheduler.advance()
        assertEquals(listOf(1L, 2L), next.of("cut-done").map { it.long("attempt") })
        assertEquals(4, next.of("file-done").size)
        // And once over each.
        scheduler.advance(10_000)
        assertEquals(2, next.of("cut-done").size)
    }

    @Test
    fun theHostsWordInTheMiddleOfAClipSparesItsNextFile() {
        clips.attach(channel)
        answered = true
        channel.onSend = {
            if (it is Control && it.type == "file-begin") {
                acknowledge(stored = false)
                clips.onMessage(host("file-abort", "id" to it.long("id"), "reason" to "the attempt is gone"))
            }
        }
        clips.onMessage(cut())
        scheduler.advance(2_000)
        assertEquals(1, channel.of("file-begin").size)
        assertEquals(0, clips.pending)
        assertTrue(staging.list().isEmpty())
    }

    @Test
    fun aRestartOffersWhatWasStagedAndAnotherSessionDropsIt() {
        clips.attach(channel)
        clips.onMessage(cut())
        scheduler.advance(2_000)

        clips = clips()
        clips.start()
        clips.join("session")
        assertEquals(1, clips.pending)
        val next = FakeChannel()
        clips.attach(next)
        assertEquals(1, next.of("cut-done").size)

        clips.join("another")
        assertEquals(0, clips.pending)
        assertTrue(staging.list().isEmpty())
    }

    @Test
    fun aClipCutForASessionThatWasLeftIsNobodys() {
        clips.attach(channel)
        clips.onMessage(cut())
        scheduler.advance(500)
        clips.join("another")
        scheduler.advance(5_000)
        assertTrue(cuts.isEmpty())
        assertEquals(0, clips.pending)
    }
}
