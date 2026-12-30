package io.github.shermam.cubetrace.camera.core

import kotlin.math.abs

/**
 * Gives each encoded frame the `SENSOR_TIMESTAMP` of its capture result, by its presentation time.
 *
 * The presentation time of a frame out of the encoder is the timestamp the camera gave the buffer,
 * in µs. By default Android puts the buffers it sends to a video encoder on the monotonic clock
 * (`System.nanoTime`, which stops in deep sleep), whatever clock the sensor's timestamps count on
 * (`OutputConfiguration.TIMESTAMP_BASE_DEFAULT`; the choice exists since API 33 only). So the two
 * differ by a constant: nothing, or the time the phone has slept since it booted. [candidateBasesNs]
 * holds the possible constants, the likeliest first, and [chooseBase] finds which one it is by
 * matching.
 */
class FrameMatcher(
    intervalNs: Long,
    private val candidateBasesNs: List<Long>,
) {
    /** The match of a frame: its result's timestamp, and when that reached the app. */
    data class Match(val timestampNs: Long, val arrivalNs: Long)

    private val toleranceNs = minOf(2_000_000L, intervalNs / 4)
    private val timestamps = ArrayList<Long>()
    private val arrivals = ArrayList<Long>()

    /** What to add to a presentation time (ns) for the sensor's clock; null until chosen. */
    var baseNs: Long? = null
        private set

    /** Takes a capture result; results come in the order of their frames. */
    fun addResult(timestampNs: Long, arrivalNs: Long) {
        if (timestamps.isNotEmpty() && timestampNs <= timestamps.last()) return
        timestamps += timestampNs
        arrivals += arrivalNs
    }

    /**
     * Chooses the base from the presentation times seen so far: the candidate under which the most
     * frames have a result, the closest one between equals, the likeliest where they cannot be told
     * apart. False, and nothing chosen, while too few frames match under any.
     */
    fun chooseBase(ptsUs: List<Long>): Boolean {
        if (baseNs != null) return true
        if (ptsUs.size < MIN_FRAMES) return false
        val fits =
            candidateBasesNs.map { base ->
                val residuals =
                    ptsUs
                        .mapNotNull { pts -> nearest(pts * 1000 + base)?.let { abs(timestamps[it] - pts * 1000 - base) } }
                        .filter { it <= toleranceNs }
                        .sorted()
                Fit(base, residuals.size, if (residuals.isEmpty()) Long.MAX_VALUE else residuals[residuals.size / 2])
            }
        val most = fits.maxOf { it.matched }
        if (most < MIN_FRAMES) return false
        val good = fits.filter { it.matched * 10 >= most * 9 }
        val closest = good.minOf { it.residualNs }
        baseNs = good.first { it.residualNs <= closest + SAME_NS }.baseNs
        return true
    }

    /** Settles for the likeliest base, when none could be found by matching. */
    fun assumeBase() {
        if (baseNs == null) baseNs = candidateBasesNs.first()
    }

    /** The presentation time on the sensor's clock, ns: within some µs of the frame's timestamp. */
    fun sensorTime(ptsUs: Long): Long = ptsUs * 1000 + (baseNs ?: candidateBasesNs.first())

    /** The result of the frame of this presentation time; null when it has not come (or never will). */
    fun match(ptsUs: Long): Match? {
        val time = sensorTime(ptsUs)
        val index = nearest(time) ?: return null
        if (abs(timestamps[index] - time) > toleranceNs) return null
        return Match(timestamps[index], arrivals[index])
    }

    /** How many results are newer than the frame at [timestampNs]: captured, and not encoded yet. */
    fun newerThan(timestampNs: Long): Int {
        var count = 0
        while (count < timestamps.size && timestamps[timestamps.size - 1 - count] > timestampNs) count += 1
        return count
    }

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
        /** Frames that must match before a base is believed: a quarter of a second at 120 fps. */
        const val MIN_FRAMES = 30

        /** Residuals this close (the clocks' offset is itself measured to some µs) do not tell bases apart. */
        const val SAME_NS = 100_000L
    }
}
