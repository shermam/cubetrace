package io.github.shermam.cubetrace.camera.core

/**
 * Whether the light was enough for the mode: the share of the capture results whose exposure was at its
 * longest for the frame rate with a sensitivity that shows as noise.
 */
class LightMeter(intervalNs: Long) {
    /** The exposure ends some of the interval early: 8.23 ms of 8.33 and 4.07 of 4.17 on the Moto g60. */
    private val limitMs = intervalNs / 1e6 * 0.95
    private var results = 0L
    private var limited = 0L
    private var exposureMs = 0.0
    private var iso = 0

    fun add(exposureMs: Double?, iso: Int?) {
        if (exposureMs == null || iso == null) return
        results += 1
        if (exposureMs >= limitMs && iso > NOISY_ISO) {
            limited += 1
            this.exposureMs = exposureMs
            this.iso = maxOf(this.iso, iso)
        }
    }

    fun read(): Light? =
        if (results == 0L) null else Light(limited * 2 > results, limited.toDouble() / results, exposureMs, iso)

    private companion object {
        const val NOISY_ISO = 800
    }
}

/** [exposureMs] and [iso] are those of the results at the limit. */
data class Light(val short: Boolean, val limitedShare: Double, val exposureMs: Double, val iso: Int)
