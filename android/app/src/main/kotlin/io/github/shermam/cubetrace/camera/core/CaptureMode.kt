package io.github.shermam.cubetrace.camera.core

/** One of the camera's high-speed configurations (or normal ranges) of a size: a range of fps. */
data class FpsRange(val lower: Int, val upper: Int) {
    val fixed: Boolean get() = lower == upper
}

/** What the camera's characteristics list for one picture size. */
data class SizeListing(
    val width: Int,
    val height: Int,
    val highSpeed: List<FpsRange>,
)

/** A way of capturing: a size at a fixed (or, in a normal session, the highest) range of fps. */
data class CaptureMode(
    val width: Int,
    val height: Int,
    val range: FpsRange,
    /** A constrained high-speed session, its requests in bursts; else a normal session. */
    val highSpeed: Boolean,
) {
    val fps: Int get() = range.upper

    /** Requests in a burst: the platform makes high-speed lists of 30 bursts a second. */
    val burst: Int get() = if (highSpeed) maxOf(1, fps / 30) else 1

    val intervalNs: Long get() = 1_000_000_000L / fps

    /** By default: about 12 Mbps at 120 fps, where the web app has 4 at 30 (docs/PLAN.md, N1). */
    val bitRate: Int
        get() =
            when {
                fps >= 120 -> 12_000_000
                fps > 30 -> 8_000_000
                else -> 4_000_000
            }

    /** What the host knows it by (docs/RTC.md §11). */
    val id: String get() = "${height}p$fps"

    val label: String get() = id + if (highSpeed) "" else " (normal session)"
}

/**
 * The modes the app offers, the default first: 1080p at the highest fixed high-speed rate the camera
 * lists, or, where it lists none for 1080p, a normal 1080p session at the highest range; then 720p at
 * its highest high-speed rate, where that is listed.
 *
 * Only fixed ranges are taken: a high-speed request with both a preview and an encoder surface must
 * have one.
 */
fun captureModes(sizes: List<SizeListing>, normalRanges: List<FpsRange>): List<CaptureMode> {
    val modes = mutableListOf<CaptureMode>()
    val full = highSpeedMode(sizes, 1920, 1080)
    if (full != null) {
        modes += full
    } else {
        normalRanges
            .maxWithOrNull(compareBy({ it.upper }, { it.lower }))
            ?.let { modes += CaptureMode(1920, 1080, it, highSpeed = false) }
    }
    highSpeedMode(sizes, 1280, 720)?.let { modes += it }
    return modes
}

private fun highSpeedMode(sizes: List<SizeListing>, width: Int, height: Int): CaptureMode? =
    sizes
        .firstOrNull { it.width == width && it.height == height }
        ?.highSpeed
        ?.filter { it.fixed }
        ?.maxByOrNull { it.upper }
        ?.let { CaptureMode(width, height, it, highSpeed = true) }

/** An encoder of the device, as far as the choice of one goes. */
data class EncoderListing(
    val name: String,
    val hevc: Boolean,
    val hardware: Boolean,
    /** Whether its capabilities list the mode's size at the mode's rate. */
    val listsRate: Boolean,
)

/**
 * The encoders to try, in order: a hardware HEVC encoder that lists the size at the rate, then the
 * hardware H.264 ones, those that list the rate first; the H.264 ones before it unless [preferHevc]. No software encoder keeps up with these modes: one
 * chosen without a word would only spoil the soak.
 */
fun encoderOrder(encoders: List<EncoderListing>, preferHevc: Boolean = true): List<EncoderListing> {
    val hevc = encoders.filter { it.hevc && it.hardware && it.listsRate }
    val avc =
        encoders
            .filter { !it.hevc && it.hardware }
            .sortedByDescending { it.listsRate }
    return if (preferHevc) hevc + avc else avc + hevc
}
