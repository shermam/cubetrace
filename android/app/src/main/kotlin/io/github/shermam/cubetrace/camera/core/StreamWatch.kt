package io.github.shermam.cubetrace.camera.core

/**
 * Watches the camera's two streams, the preview's and the encoder's, from the session's start: both
 * must flow all the time, recording or not. Safe from any thread.
 */
class StreamWatch(startNs: Long, private val limitNs: Long) {
    private class Stream(val name: String, var lastNs: Long) {
        var total = 0L
        var sinceRead = 0
    }

    private val preview = Stream("the preview", startNs)
    private val encoder = Stream("the encoder", startNs)
    private var readNs = startNs

    /** A frame reached the preview; true when it is the first. */
    fun onPreview(nowNs: Long): Boolean = frame(preview, nowNs)

    /** A frame came out of the encoder; true when it is the first. */
    fun onEncoded(nowNs: Long): Boolean = frame(encoder, nowNs)

    /** What is wrong, when a stream has had no frame for the limit; null while both flow. */
    @Synchronized
    fun verdict(nowNs: Long): String? {
        val silent = listOf(preview, encoder).filter { nowNs - it.lastNs > limitNs }
        if (silent.isEmpty()) return null
        return "The camera's frames do not flow: " +
            silent.joinToString(", ") { "${it.name} had ${it.total}, the last ${(nowNs - it.lastNs) / 1_000_000} ms ago" }
    }

    /** The streams' rates since the last reading, for the log. */
    @Synchronized
    fun rates(nowNs: Long): String {
        val seconds = (nowNs - readNs) / 1e9
        readNs = nowNs
        return listOf(preview, encoder).joinToString(", ") {
            val rate = if (seconds > 0) it.sinceRead / seconds else 0.0
            it.sinceRead = 0
            "${it.name} ${decimal(rate, 1)} fps"
        }
    }

    @Synchronized
    private fun frame(stream: Stream, nowNs: Long): Boolean {
        stream.lastNs = nowNs
        stream.total += 1
        stream.sinceRead += 1
        return stream.total == 1L
    }
}
