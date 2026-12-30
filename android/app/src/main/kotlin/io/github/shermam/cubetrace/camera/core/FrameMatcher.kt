package io.github.shermam.cubetrace.camera.core

import kotlin.math.abs

/**
 * Puts each encoded frame's presentation time on the clock of `SENSOR_TIMESTAMP`.
 *
 * The presentation time of a frame out of the encoder is the timestamp the camera gave its buffer,
 * in µs: the frame's own time, where only one capture result in a burst is measured (BurstResults). By
 * default Android puts the buffers it sends to a video encoder on the monotonic clock
 * (`System.nanoTime`, which stops in deep sleep), whatever clock the sensor's timestamps count on
 * (`OutputConfiguration.TIMESTAMP_BASE_DEFAULT`; the choice exists since API 33 only). So the two
 * differ by a constant: nothing, or the time the phone has slept since it booted. [candidateBasesNs]
 * holds the possible constants, the likeliest first, and [chooseBase] finds which one it is by
 * matching the presentation times with the measured results.
 */
class FrameMatcher(
    intervalNs: Long,
    private val candidateBasesNs: List<Long>,
) {
    /** A frame's measured result: its timestamp, and when it reached the app. */
    data class Match(val timestampNs: Long, val arrivalNs: Long)

    private val toleranceNs = minOf(2_000_000L, intervalNs / 4)
    private val timestamps = ArrayList<Long>()
    private val arrivals = ArrayList<Long>()

    /** What to add to a presentation time (ns) for the sensor's clock; null until chosen. */
    var baseNs: Long? = null
        private set

    /** The newest measured result's timestamp; null before the first. */
    val newestNs: Long? get() = timestamps.lastOrNull()

    /** Takes a measured capture result; they come in the order of their frames. */
    fun addResult(timestampNs: Long, arrivalNs: Long) {
        if (timestamps.isNotEmpty() && timestampNs <= timestamps.last()) return
        timestamps += timestampNs
        arrivals += arrivalNs
    }

    /**
     * Chooses the base from the presentation times seen so far: the candidate under which the most
     * frames have a result, the closest one between equals, the likeliest where they cannot be told
     * apart; then corrected by the median of what is left between them. False, and nothing chosen, while too few frames match under any.
     */
    fun chooseBase(ptsUs: List<Long>): Boolean {
        if (baseNs != null) return true
        if (ptsUs.size < MIN_FRAMES) return false
        val fits =
            candidateBasesNs.map { base ->
                val residuals =
                    ptsUs
                        .mapNotNull { pts -> nearest(pts * 1000 + base)?.let { timestamps[it] - pts * 1000 - base } }
                        .filter { abs(it) <= toleranceNs }
                        .sorted()
                Fit(base, residuals.size, residuals.getOrNull(residuals.size / 2) ?: Long.MAX_VALUE)
            }
        val most = fits.maxOf { it.matched }
        if (most < MIN_FRAMES) return false
        val good = fits.filter { it.matched * 10 >= most * 9 }
        val closest = good.minOf { abs(it.residualNs) }
        baseNs = good.first { abs(it.residualNs) <= closest + SAME_NS }.let { it.baseNs + it.residualNs }
        return true
    }

    /** Settles for the likeliest base, when none could be found by matching. */
    fun assumeBase() {
        if (baseNs == null) baseNs = candidateBasesNs.first()
    }

    /** A presentation time on the sensor's clock, ns: the frame's own time, to some µs. */
    fun sensorTime(ptsUs: Long): Long = ptsUs * 1000 + (baseNs ?: candidateBasesNs.first())

    /** The measured result of the frame of this presentation time; null when it has none, or not yet. */
    fun match(ptsUs: Long): Match? {
        val time = sensorTime(ptsUs)
        val index = nearest(time) ?: return null
        if (abs(timestamps[index] - time) > toleranceNs) return null
        return Match(timestamps[index], arrivals[index])
    }

    /** Whether the results have come up to this frame: if it has none now, it never will. */
    fun covers(ptsUs: Long): Boolean = newestNs.let { it != null && it >= sensorTime(ptsUs) - toleranceNs }

    /** Forgets the results older than [timestampNs]. */
    fun forgetBefore(timestampNs: Long) {
        val keep = timestamps.binarySearch(timestampNs).let { if (it < 0) -it - 1 else it }
        timestamps.subList(0, keep).clear()
        arrivals.subList(0, keep).clear()
    }

    private fun nearest(timeNs: Long): Int? {
        if (timestamps.isEmpty()) return null
        val found = timestamps.binarySearch(timeNs)
        if (found >= 0) return found
        val after = -found - 1
        return when {
            after == 0 -> 0
            after == timestamps.size -> after - 1
            timeNs - timestamps[after - 1] <= timestamps[after] - timeNs -> after - 1
            else -> after
        }
    }

    private data class Fit(val baseNs: Long, val matched: Int, val residualNs: Long)

    private companion object {
        /** Frames that must match before a base is believed: at a result a burst, under half a second. */
        const val MIN_FRAMES = 12

        /** Residuals this close (the clocks' offset is itself measured to some µs) do not tell bases apart. */
        const val SAME_NS = 100_000L
    }
}
