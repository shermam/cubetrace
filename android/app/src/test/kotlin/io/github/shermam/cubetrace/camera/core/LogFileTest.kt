package io.github.shermam.cubetrace.camera.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class LogFileTest {
    @get:Rule val temporary = TemporaryFolder()

    @Test
    fun aStartsLinesAreInItsFile() {
        val log = LogFile(File(temporary.root, "logs"), "20261231-101500")
        log.line("opening camera")
        log.line("the first frame, 4 × 3")
        assertEquals("log-20261231-101500.txt", log.file.name)
        assertEquals("opening camera\nthe first frame, 4 × 3\n", log.file.readText())
    }

    @Test
    fun theOldestLogsPastTheLimitAreDeletedAndNothingElse() {
        val dir = temporary.root
        for (day in 10..29) File(dir, "log-202612$day-101500.txt").writeText("old\n")
        File(dir, "notes.txt").writeText("mine")
        LogFile(dir, "20261231-101500").line("new")
        val logs = dir.list()!!.filter { it.startsWith("log-") }.sorted()
        assertEquals(20, logs.size)
        assertEquals("log-20261211-101500.txt", logs.first())
        assertEquals("log-20261231-101500.txt", logs.last())
        assertTrue(File(dir, "notes.txt").exists())
    }

    @Test
    fun aFullLogSaysSoOnceAndStops() {
        val log = LogFile(temporary.root, "20261231-101500", maxBytes = 200)
        repeat(100) { log.line("a line of the capture") }
        assertTrue(log.file.length() <= 200)
        assertEquals(1, log.file.readLines().count { it.startsWith("The log is full") })
        assertTrue(log.file.readLines().last().startsWith("The log is full"))
    }

    @Test
    fun aLogThatCannotBeWrittenIsNoError() {
        val notAFolder = temporary.newFile("logs")
        LogFile(notAFolder, "20261231-101500").line("nowhere")
    }
}
