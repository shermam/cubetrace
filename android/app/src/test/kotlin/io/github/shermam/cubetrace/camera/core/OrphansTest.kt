package io.github.shermam.cubetrace.camera.core

import org.junit.Assert.assertEquals
import org.junit.Test

class OrphansTest {
    private val start = "20261231-120000"
    private val dead = "soak-20261231-101500"
    private val files = listOf("$dead.csv", "$dead.log", "phone-rear.soak.000.mp4")

    @Test
    fun aRecordingWhoseProcessDiedIsFoundWithTheLogOfItsStart() {
        val logs = listOf("log-$start.txt", "log-20261231-110000.txt", "log-20261231-100000.txt", "log-20261230-100000.txt")
        assertEquals(listOf(Orphan(dead, "log-20261231-100000.txt")), orphans(mapOf(dead to files), logs, start))
    }

    @Test
    fun withoutThatLogTheNewestEarlierOneServesAndNeverThisStarts() {
        val logs = listOf("log-20261231-110000.txt", "log-$start.txt", "notes.txt")
        assertEquals("log-20261231-110000.txt", orphans(mapOf(dead to files), logs, start).single().log)
        assertEquals(listOf(Orphan(dead, null)), orphans(mapOf(dead to files), listOf("log-$start.txt"), start))
    }

    @Test
    fun whatWasQueuedOrSentIsNoOrphan() {
        val folders =
            mapOf(
                "soak-20261231-101501" to files + "pending.json",
                "soak-20261231-101502" to files + "log-20261231-100000.txt",
            )
        assertEquals(emptyList<Orphan>(), orphans(folders, emptyList(), start))
    }

    @Test
    fun aRecordingOfThisStartAndAnotherFolderAreLeftAlone() {
        val folders = mapOf("soak-$start" to files, "soak-20261231-120007" to files, "other" to files)
        assertEquals(emptyList<Orphan>(), orphans(folders, emptyList(), start))
    }

    @Test
    fun evenAnEmptyFolderIsFoundTheOldestFirst() {
        val folders = mapOf(dead to emptyList<String>(), "soak-20261230-101500" to files)
        assertEquals(listOf("soak-20261230-101500", dead), orphans(folders, emptyList(), start).map { it.folder })
    }
}
