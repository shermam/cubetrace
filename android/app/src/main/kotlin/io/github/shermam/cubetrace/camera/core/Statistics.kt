package io.github.shermam.cubetrace.camera.core

import kotlin.math.ceil

/** The median of [sorted] values (the mean of the middle two when even), or null of none. */
fun medianOfSorted(sorted: DoubleArray): Double? {
    if (sorted.isEmpty()) return null
    val middle = sorted.size / 2
    return if (sorted.size % 2 == 1) sorted[middle] else (sorted[middle - 1] + sorted[middle]) / 2
}

/** The 95th percentile of [sorted] values, nearest rank as the web capture takes it, or null. */
fun p95OfSorted(sorted: DoubleArray): Double? =
    if (sorted.isEmpty()) null else sorted[ceil(0.95 * sorted.size).toInt() - 1]

/** Values gathered for a median and a 95th percentile. */
class Samples {
    private var values = DoubleArray(256)
    var size = 0
        private set

    fun add(value: Double) {
        if (size == values.size) values = values.copyOf(size * 2)
        values[size++] = value
    }

    fun addAll(other: Samples) {
        for (i in 0 until other.size) add(other.values[i])
    }

    fun clear() {
        size = 0
    }

    fun read(): Reading {
        val sorted = values.copyOf(size).also { it.sort() }
        return Reading(medianOfSorted(sorted), p95OfSorted(sorted))
    }
}

/** A median and a 95th percentile, null when nothing was measured. */
data class Reading(val median: Double?, val p95: Double?)
