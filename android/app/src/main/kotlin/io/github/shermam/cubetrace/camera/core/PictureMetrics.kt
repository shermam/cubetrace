package io.github.shermam.cubetrace.camera.core

import kotlin.math.abs

/** What one read-back picture measures. */
data class PictureMetrics(
    /** Mean absolute difference from the previous picture's luma, in levels (0 to 255). */
    val motionMean: Double,
    /** The share of the pixels whose luma moved by more than 12 levels, 0 to 1. */
    val motionChanged: Double,
    /** The variance of the luma's 4-neighbour Laplacian. */
    val sharpness: Double,
)

/**
 * The motion and the sharpness of a series of small luma pictures, with the arithmetic of the web
 * capture (`compareLuma` in packages/capture/src/motion.ts, `sharpness` in sharpness.ts). The numbers
 * are not comparable with the web's: its pictures are 160 and 320 pixels wide, these [width].
 */
class PictureMeter(private val width: Int, private val height: Int) {
    private var previous: ByteArray? = null

    /** Measures the next picture, a byte a pixel; its motion is 0 when it is the first. */
    fun measure(luma: ByteArray): PictureMetrics {
        require(luma.size == width * height) { "A picture of ${luma.size} pixels, not ${width * height}." }
        var sum = 0L
        var changed = 0
        previous?.let { before ->
            for (i in luma.indices) {
                val difference = abs((luma[i].toInt() and 0xff) - (before[i].toInt() and 0xff))
                sum += difference
                if (difference > CHANGE_LEVELS) changed += 1
            }
        }
        previous = luma.copyOf()
        return PictureMetrics(sum.toDouble() / luma.size, changed.toDouble() / luma.size, sharpness(luma))
    }

    private fun sharpness(luma: ByteArray): Double {
        if (width < 3 || height < 3) return 0.0
        fun at(i: Int) = luma[i].toInt() and 0xff
        var sum = 0.0
        var squares = 0.0
        for (y in 1 until height - 1) {
            for (x in 1 until width - 1) {
                val i = y * width + x
                val laplacian = (at(i - width) + at(i + width) + at(i - 1) + at(i + 1) - 4 * at(i)).toDouble()
                sum += laplacian
                squares += laplacian * laplacian
            }
        }
        val count = (width - 2) * (height - 2)
        val mean = sum / count
        return maxOf(0.0, squares / count - mean * mean)
    }

    companion object {
        /** The size of the pictures the preview reads back: 16:9, as the sensor gives it. */
        const val WIDTH = 64
        const val HEIGHT = 36

        /** A pixel has changed when its luma moved by more than this (`CHANGE_LEVELS` of motion.ts). */
        const val CHANGE_LEVELS = 12
    }
}

/**
 * A preview frame's time on the sensor's clock, ns, from the timestamp of its buffer and when it was taken
 * from it. Android leaves the sensor's own timestamp on a preview texture's buffers, by its documentation;
 * where a phone puts them on the monotonic clock, as it does an encoder's, that clock is [sleptNs] behind.
 */
fun previewTimeNs(timestampNs: Long, takenNs: Long, sleptNs: Long): Long =
    listOf(timestampNs, timestampNs + sleptNs).firstOrNull { takenNs - it in 0..1_000_000_000L } ?: timestampNs
