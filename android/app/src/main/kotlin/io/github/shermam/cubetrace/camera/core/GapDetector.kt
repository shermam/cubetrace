package io.github.shermam.cubetrace.camera.core

/**
 * Counts the frames missing from a series of frame times: a gap of over 1.5 nominal intervals misses
 * as many frames as whole intervals fit in it, less one.
 */
class GapDetector(private val intervalNs: Long) {
    private var previousNs: Long? = null

    /** Frames seen and frames missing between them, since the start. */
    var frames = 0L
        private set
    var dropped = 0L
        private set

    /** Takes the next frame's time; the number of frames missing just before it. */
    fun add(timestampNs: Long): Int {
        val previous = previousNs
        previousNs = timestampNs
        frames += 1
        if (previous == null) return 0
        val gap = timestampNs - previous
        if (gap * 2 <= intervalNs * 3) return 0
        val missing = maxOf(1L, (gap + intervalNs / 2) / intervalNs - 1).toInt()
        dropped += missing
        return missing
    }

    /** The share of the frames that should have been there that are missing, 0 to 1. */
    val droppedShare: Double
        get() = if (frames == 0L) 0.0 else dropped.toDouble() / (frames + dropped)
}

/** The frame rate a series of frame times says, a period at a time. */
class RateMeter {
    private var previousLastNs: Long? = null
    private var firstNs: Long? = null
    private var lastNs = 0L
    private var count = 0

    fun add(timestampNs: Long) {
        if (firstNs == null) firstNs = timestampNs
        lastNs = timestampNs
        count += 1
    }

    /** The rate of the frames since the last reading, from their own times; null of too few. */
    fun read(): Double? {
        val first = firstNs ?: return null
        val from = previousLastNs ?: first
        val intervals = if (previousLastNs == null) count - 1 else count
        previousLastNs = lastNs
        firstNs = null
        count = 0
        return if (intervals < 1 || lastNs <= from) null else intervals * 1e9 / (lastNs - from)
    }
}
