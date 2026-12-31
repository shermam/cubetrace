package io.github.shermam.cubetrace.camera.core

import java.io.File
import java.io.IOException

/**
 * The log of one start of the app, `log-<start>.txt` in [dir]: at most [maxBytes], after which it says so
 * and stops; making it deletes the oldest logs past [keep]. A log that cannot be written is given up: it is
 * never a reason for the capture to fail. Used from one thread.
 */
class LogFile(
    dir: File,
    start: String,
    private val maxBytes: Long = MAX_BYTES,
    keep: Int = KEEP,
) {
    val file = File(dir, "log-$start.txt")
    private var written = 0L
    private var full = false

    init {
        dir.mkdirs()
        written = file.length()
        // The names sort by their starts; this start's own counts among those kept.
        dir.listFiles { found -> NAME.matches(found.name) && found != file }
            .orEmpty()
            .sortedByDescending { it.name }
            .drop(keep - 1)
            .forEach { it.delete() }
    }

    fun line(text: String) {
        if (full) return
        val bytes = "$text\n".toByteArray()
        try {
            if (written + bytes.size + END.size > maxBytes) {
                full = true
                file.appendBytes(END)
            } else {
                file.appendBytes(bytes)
                written += bytes.size
            }
        } catch (_: IOException) {
            full = true
        }
    }

    companion object {
        const val MAX_BYTES = 5_000_000L
        const val KEEP = 20
        private val NAME = Regex("log-\\d{8}-\\d{6}\\.txt")
        private val END = "The log is full: nothing more of this start is in it.\n".toByteArray()
    }
}
