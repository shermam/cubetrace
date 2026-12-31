package io.github.shermam.cubetrace.camera.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.IOException

class DiagnosticsSenderTest {
    @get:Rule val temporary = TemporaryFolder()

    private val name = "soak-20261231-101500"
    private val calls = mutableListOf<Pair<String, List<FileToSign>>>()
    private val puts = mutableListOf<String>()
    private val slept = mutableListOf<Long>()
    private val said = mutableListOf<String>()

    /** What the next signings and PUTs do, before the default, which is to succeed. */
    private val signings = ArrayDeque<() -> Unit>()
    private val answers = ArrayDeque<() -> Int>()
    private var mayGoOn = true

    private val signer =
        object : Signer {
            override fun sign(folder: String, files: List<FileToSign>): List<SignedFile> {
                calls += folder to files
                signings.removeFirstOrNull()?.invoke()
                return files.map { SignedFile(it.name, "https://bucket.test/$folder/${it.name}", emptyMap()) }
            }
        }

    private val transport =
        object : Transport {
            override fun put(file: File, bytes: Long, to: SignedFile, goOn: () -> Boolean): Int {
                puts += file.name
                assertEquals(file.length(), bytes)
                assertTrue(to.url.endsWith("/${file.name}"))
                return answers.removeFirstOrNull()?.invoke() ?: 200
            }
        }

    // A new one is what a new start of the app has.
    private fun sweep() =
        DiagnosticsSender(
            "0a1b2c3d",
            signer,
            transport,
            { mayGoOn },
            { slept += it },
            { 1_000 },
            object : DiagnosticsSender.Listener {
                override fun onSent(folder: String, files: Int, bytes: Long, ms: Long, tries: Int) {
                    said += "$folder sent $files files $bytes bytes $tries tries"
                }

                override fun onFailed(folder: String, reason: String, files: Int, tries: Int, dropped: Boolean) {
                    said += "$folder ${if (dropped) "dropped" else "failed"} $files files $tries tries: $reason"
                }
            },
        ).sweep(listOf(temporary.root, File(temporary.root, "absent")))

    private fun recording(folder: String = name): PendingFolder {
        val dir = temporary.newFolder(folder)
        File(dir, "$folder.csv").writeText("12345")
        File(dir, "$folder.log").writeText("123")
        File(dir, "phone-rear.soak.000.frames.json").writeText("{}")
        File(dir, "phone-rear.soak.000.mp4").writeText("a video")
        File(dir, "phone-rear.soak.001.frames.json.part").writeText("half")
        File(dir, "log-20261231-100000.txt").writeText("")
        return PendingFolder(dir).apply { fill() }
    }

    private val evidence = listOf("phone-rear.soak.000.frames.json", "$name.csv", "$name.log")

    @Test
    fun aFoldersSmallFilesAreSentAndNeverItsVideo() {
        val pending = recording()
        sweep()
        assertEquals(
            listOf(
                "0a1b2c3d/$name" to
                    listOf(
                        FileToSign("phone-rear.soak.000.frames.json", 2, "application/json"),
                        FileToSign("$name.csv", 5, "text/csv"),
                        FileToSign("$name.log", 3, "text/plain"),
                    ),
            ),
            calls,
        )
        assertEquals(evidence, puts)
        assertEquals(listOf("$name sent 3 files 10 bytes 1 tries"), said)
        assertFalse(pending.exists)
        assertTrue(File(pending.folder, "phone-rear.soak.000.mp4").exists())
        // Sent once.
        sweep()
        assertEquals(1, calls.size)
    }

    @Test
    fun aFolderNeverQueuedIsLeftAlone() {
        temporary.newFolder("soak-20261230-101500").resolve("a.csv").writeText("1")
        sweep()
        assertTrue(calls.isEmpty())
    }

    @Test
    fun aFailureIsTriedAgainAfterABackoffWithWhatIsLeft() {
        recording()
        answers += { 200 }
        answers += { 403 }
        answers += { throw IOException("connection reset") }
        sweep()
        // The first file got through, so its try was not in vain, but the one after it failed twice.
        assertEquals(listOf(2_000L, 10_000L), slept)
        assertEquals(listOf(3, 2, 2), calls.map { it.second.size })
        assertEquals(listOf("$name sent 3 files 10 bytes 3 tries"), said)
    }

    @Test
    fun threeTriesInVainLeaveTheRestForTheNextStart() {
        val pending = recording()
        answers += { 200 }
        repeat(3) { answers += { throw IOException("connection reset") } }
        recording("soak-20261231-111500")
        sweep()
        assertEquals(listOf("$name failed 2 files 3 tries: connection reset"), said)
        assertEquals(listOf("$name.csv", "$name.log"), pending.files().map { it.name })
        // The next folder would have met the same network: it was not tried.
        assertTrue(calls.all { it.first.endsWith(name) })

        said.clear()
        sweep()
        assertEquals(
            listOf("$name sent 2 files 8 bytes 1 tries", "soak-20261231-111500 sent 3 files 10 bytes 1 tries"),
            said,
        )
    }

    @Test
    fun aFileTheBucketRefusesDoesNotKeepTheNextFolderWaiting() {
        val pending = recording()
        recording("soak-20261231-111500")
        repeat(3) { answers += { 400 } }
        sweep()
        assertEquals(
            listOf(
                "$name failed 3 files 3 tries: HTTP 400 for phone-rear.soak.000.frames.json",
                "soak-20261231-111500 sent 3 files 10 bytes 1 tries",
            ),
            said,
        )
        assertTrue(pending.exists)
    }

    @Test
    fun aQuotaUsedUpIsNotAskedAgainNowButKept() {
        val pending = recording()
        signings += { throw SignRefused("resource-exhausted", "The day's upload quota is used up") }
        sweep()
        assertTrue(slept.isEmpty())
        assertEquals(
            listOf("$name failed 3 files 1 tries: resource-exhausted: The day's upload quota is used up"),
            said,
        )
        assertTrue(pending.exists)
        sweep()
        assertFalse(pending.exists)
    }

    @Test
    fun aRequestTheFunctionCannotTakeIsGivenUpAndTheNextFolderGoes() {
        val pending = recording()
        recording("soak-20261231-111500")
        signings += { throw SignRefused("invalid-argument", "folder is not one") }
        sweep()
        assertFalse(pending.exists)
        assertEquals(
            listOf(
                "$name dropped 3 files 1 tries: invalid-argument: folder is not one",
                "soak-20261231-111500 sent 3 files 10 bytes 1 tries",
            ),
            said,
        )
    }

    @Test
    fun aRecordingHoldsTheSendingWithoutAWord() {
        val pending = recording()
        answers += {
            mayGoOn = false
            throw SendingHeld()
        }
        sweep()
        assertTrue(said.isEmpty())
        assertEquals(evidence, pending.files().map { it.name })
        sweep()
        assertEquals(1, puts.size)
        mayGoOn = true
        sweep()
        assertEquals(listOf("$name sent 3 files 10 bytes 1 tries"), said)
    }

    @Test
    fun aCallAsksForAtMost64Files() {
        val dir = temporary.newFolder(name)
        repeat(70) { File(dir, "f${it.toString().padStart(2, '0')}.json").writeText("{}") }
        PendingFolder(dir).fill()
        sweep()
        assertEquals(listOf(64, 6), calls.map { it.second.size })
        assertEquals(70, puts.toSet().size)
    }

    @Test
    fun anUnreadableListIsMadeAgainFromTheFolder() {
        val pending = recording()
        File(pending.folder, PendingFolder.NAME).writeText("{")
        assertEquals(evidence, pending.files().map { it.name })
        File(pending.folder, PendingFolder.NAME).writeText("""{"files": ["../secret.txt", "$name.mp4", "$name.csv"]}""")
        assertEquals(listOf("$name.csv"), pending.files().map { it.name })
    }
}
