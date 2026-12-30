package io.github.shermam.cubetrace.camera.core

/**
 * Counts the frames missing from a series of frame times: a gap of over 1.5 nominal intervals misses
 * as many frames as whole intervals fit in it, less one. A time may stand for several frames, itself
 * the last of them (a burst's result): the gap before it is then as many intervals longer.
 */
class GapDetector(private val intervalNs: Long) {
    private var previousNs: Long? = null

    /** Frames seen and frames missing between them, since the start. */
    var frames = 0L
        private set
    var dropped = 0L
        private set

    /** Takes the next time, of the last of [count] frames; the number of frames missing before them. */
    fun add(timestampNs: Long, count: Int = 1): Int {
        val previous = previousNs
        previousNs = timestampNs
        frames += count
        if (previous == null) return 0
        val gap = timestampNs - previous
        if (gap * 2 <= intervalNs * (2 * count + 1)) return 0
        val missing = maxOf(1L, (gap + intervalNs / 2) / intervalNs - count).toInt()
        dropped += missing
        return missing
    }

    /**
     * The series ended [silenceNs] before it was meant to: the frames of that time are missing too. A
     * silence within [graceNs] is the way a recording stops, and misses nothing.
     */
    fun end(silenceNs: Long, graceNs: Long): Long {
        if (frames == 0L || silenceNs <= graceNs) return 0
        val missing = silenceNs / intervalNs
        dropped += missing
        return missing
    }

    /** The share of the frames that should have been there that are missing, 0 to 1. */
    val droppedShare: Double
        get() = if (frames == 0L) 0.0 else dropped.toDouble() / (frames + dropped)
}

/** The frame rate a series of frame times says, a period at a time. */
class RateMeter {
    private var fromNs: Long? = null
    private var lastNs = 0L
    private var count = 0

    /** Takes the next time, of the last of [frames] frames. */
    fun add(timestampNs: Long, frames: Int = 1) {
        // The very first time only starts the count.
        if (fromNs == null) fromNs = timestampNs else count += frames
        lastNs = timestampNs
    }

    /** The rate of the frames since the last reading, from their own times; null of too few. */
    fun read(): Double? {
        val from = fromNs ?: return null
        val frames = count
        count = 0
        fromNs = lastNs
        return if (frames < 1 || lastNs <= from) null else frames * 1e9 / (lastNs - from)
    }
}
