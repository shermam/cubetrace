package io.github.shermam.cubetrace.camera.core

/** A recording that was never queued, and the log that tells its end; null when none is left. */
data class Orphan(val folder: String, val log: String?)

/**
 * The recordings among [folders] (each with its files' names) whose process died before they were finished:
 * neither queued (`pending.json`) nor ever sent (the copy of a log, which stays). Only those begun before
 * [start], this process's own: a later one may still be recording.
 *
 * Each with the log, of [logs], of the start that recorded it: the newest not later than the recording,
 * else the newest of the earlier starts.
 */
fun orphans(folders: Map<String, List<String>>, logs: List<String>, start: String): List<Orphan> {
    val starts = logs.mapNotNull { LOG.matchEntire(it)?.groupValues?.get(1) }.filter { it < start }.sorted()
    return folders.keys.sorted().mapNotNull { folder ->
        val begun = RECORDING.matchEntire(folder)?.groupValues?.get(1)
        val files = folders.getValue(folder)
        if (begun == null || begun >= start || PendingFolder.NAME in files || files.any(LOG::matches)) {
            null
        } else {
            Orphan(folder, (starts.lastOrNull { it <= begun } ?: starts.lastOrNull())?.let { "log-$it.txt" })
        }
    }
}

private val RECORDING = Regex("soak-(\\d{8}-\\d{6})")
private val LOG = Regex("log-(\\d{8}-\\d{6})\\.txt")
