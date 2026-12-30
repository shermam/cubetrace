package io.github.shermam.cubetrace.camera.core

import kotlin.math.abs
import kotlin.math.floor

/** One frame of a clip, as its frames file needs it. */
data class TimedFrame(
    /** The sensor's timestamp of the frame, ns. */
    val timestampNs: Long,
    val key: Boolean,
    /** When its capture result reached the app, ns of the phone's clock; null when none did. */
    val arrivalNs: Long?,
)

/** The fit of the frames' arrival times on their timestamps (docs/DATA-MODEL.md §9), ms. */
data class ArrivalFit(val offsetMs: Double, val residualP95Ms: Double)

/** The build that wrote a file. */
data class AppBuild(val version: String, val commit: String)

/**
 * The median of arrival minus timestamp and the 95th percentile of the absolute residuals, as the web
 * capture computes them (`arrivalFit` in packages/capture/src/cut.ts); zeros when no arrival is known.
 */
fun arrivalFit(frames: List<TimedFrame>): ArrivalFit {
    val offsets =
        frames
            .mapNotNull { frame -> frame.arrivalNs?.let { (it - frame.timestampNs) / 1e6 } }
            .toDoubleArray()
            .also { it.sort() }
    val offset = medianOfSorted(offsets) ?: return ArrivalFit(0.0, 0.0)
    val residuals = DoubleArray(offsets.size) { abs(offsets[it] - offset) }.also { it.sort() }
    return ArrivalFit(hundredths(offset), hundredths(p95OfSorted(residuals) ?: 0.0))
}

/**
 * Per frame, the time since the previous one in tenths of a millisecond, the first 0: rounded as
 * offsets from the first frame and then differenced, so that the running sum never drifts from the
 * frames' times by more than half a tenth.
 */
fun intervalTenths(timestampsNs: LongArray): LongArray {
    var previous = 0L
    return LongArray(timestampsNs.size) { k ->
        // Rounded half up, as JavaScript's Math.round.
        val tenths = Math.floorDiv(timestampsNs[k] - timestampsNs[0] + 50_000L, 100_000L)
        (tenths - previous).also { previous = tenths }
    }
}

/**
 * The text of a `frames.json` of schema 2 (docs/DATA-MODEL.md §9).
 *
 * [phoneClock]: whether the sensor's timestamps count on the phone's clock (a REALTIME timestamp
 * source). The first frame's time is then its timestamp; otherwise it is the timestamp put on the
 * phone's clock by the arrival fit, as the web capture does.
 */
fun framesJson(
    camera: String,
    segment: String,
    app: AppBuild,
    frames: List<TimedFrame>,
    phoneClock: Boolean,
): String {
    require(frames.isNotEmpty()) { "A frames file needs a frame." }
    require(frames[0].key) { "A clip begins at a keyframe." }
    val fit = arrivalFit(frames)
    val firstMs = frames[0].timestampNs / 1e6
    val t0 = if (phoneClock) firstMs else firstMs + fit.offsetMs
    val intervals = intervalTenths(LongArray(frames.size) { frames[it].timestampNs })
    require(intervals.all { it >= 0 }) { "The frames are not in the order of their times." }
    return buildString(frames.size * 5 + 512) {
        append("{\n  \"schema\": 2,\n")
        append("  \"camera\": ").append(quoted(camera)).append(",\n")
        append("  \"segment\": ").append(quoted(segment)).append(",\n")
        append("  \"app\": {\"version\": ").append(quoted(app.version))
        append(", \"commit\": ").append(quoted(app.commit)).append("},\n")
        append("  \"t0HostMs\": ").append(decimal(t0, 2)).append(",\n")
        append("  \"dtMs\": [")
        intervals.forEachIndexed { k, tenths ->
            if (k > 0) append(", ")
            append(tenths / 10)
            if (tenths % 10 != 0L) append('.').append(tenths % 10)
        }
        append("],\n  \"keyframes\": [")
        var first = true
        frames.forEachIndexed { k, frame ->
            if (frame.key) {
                if (!first) append(", ")
                append(k)
                first = false
            }
        }
        append("],\n  \"arrival\": {\"offsetMs\": ").append(decimal(fit.offsetMs, 2))
        append(", \"residualP95Ms\": ").append(decimal(fit.residualP95Ms, 2)).append("}\n}\n")
    }
}

/**
 * [value] rounded half up to [digits] decimals, in plain digits whatever its size and the phone's
 * language, without trailing zeros.
 */
fun decimal(value: Double, digits: Int): String {
    require(value.isFinite()) { "Not a number for a file: $value" }
    var scale = 1L
    repeat(digits) { scale *= 10 }
    val scaled = floor(value * scale + 0.5).toLong()
    val whole = abs(scaled) / scale
    val fraction = (abs(scaled) % scale).toString().padStart(digits, '0').trimEnd('0')
    val sign = if (scaled < 0) "-" else ""
    return if (fraction.isEmpty() || digits == 0) "$sign$whole" else "$sign$whole.$fraction"
}

private fun hundredths(value: Double): Double = floor(value * 100 + 0.5) / 100

private fun quoted(text: String): String =
    buildString {
        append('"')
        for (c in text) {
            when {
                c == '"' || c == '\\' -> append('\\').append(c)
                c < ' ' -> append("\\u").append(c.code.toString(16).padStart(4, '0'))
                else -> append(c)
            }
        }
        append('"')
    }
