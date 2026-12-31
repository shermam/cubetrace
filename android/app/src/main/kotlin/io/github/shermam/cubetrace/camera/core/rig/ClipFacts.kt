package io.github.shermam.cubetrace.camera.core.rig

import io.github.shermam.cubetrace.camera.core.Samples
import kotlin.math.floor

/** What the host asks a clip of (`cut`): the window is on the phone's clock, ms. */
data class CutRequest(
    val attempt: Long,
    /** When the attempt's scramble was shown, on the host's clock: it tells an attempt begun again. */
    val scrambleShown: Double,
    val segment: String,
    val fromMs: Double,
    val toMs: Double,
    /** The label the host gives this camera, the first name of the clip's files. */
    val camera: String,
) {
    val framesFile get() = "$camera.$segment.frames.json"
    val videoFile get() = "$camera.$segment.mp4"

    companion object {
        fun of(message: Control) =
            CutRequest(
                message.long("attempt"),
                message.number("scrambleShown"),
                message.text("segment"),
                message.number("fromRemoteMs"),
                message.number("toRemoteMs"),
                message.text("camera"),
            )
    }
}

/** The motion of the pictures read back, by their time on the sensor's clock: the last minutes of it. */
class MotionLog(private val keepNs: Long = 180_000_000_000L) {
    private class Moved(val timestampNs: Long, val changed: Double)

    private val moved = ArrayDeque<Moved>()

    fun add(timestampNs: Long, changed: Double) {
        synchronized(moved) {
            moved += Moved(timestampNs, changed)
            while (moved.first().timestampNs < timestampNs - keepNs) moved.removeFirst()
        }
    }

    /**
     * `cut-done`'s `motion` for a clip whose frames go from [firstNs] to [lastNs]: each picture's time after
     * the clip's first frame and its changed area; null without any, or with more than the protocol takes.
     */
    fun within(firstNs: Long, lastNs: Long): Map<String, List<Double>>? {
        val inside = synchronized(moved) { moved.filter { it.timestampNs in firstNs..lastNs } }
        if (inside.isEmpty() || inside.size > Protocol.MAX_CLIP_MOTION_FRAMES) return null
        return mapOf(
            "atMs" to inside.map { rounded((it.timestampNs - firstNs) / 1e6, 10) },
            "changed" to inside.map { rounded(it.changed, 1_000_000) },
        )
    }
}

/**
 * `cut-done`'s two latencies, from the frames that have a capture result of their own: from the sensor's
 * time of a frame to its result in the app, which only a [phoneClock] for the sensor's times can tell, and
 * from there to the frame out of the encoder.
 */
fun clipLatencies(samples: List<RingSample>, phoneClock: Boolean): Pair<Map<String, Any?>?, Map<String, Any?>?> {
    val capture = Samples()
    val encode = Samples()
    for (sample in samples) {
        val arrivalNs = sample.arrivalNs ?: continue
        val timestampNs = sample.timestampNs ?: continue
        capture.add(maxOf(0.0, (arrivalNs - timestampNs) / 1e6))
        encode.add(maxOf(0.0, (sample.outputNs - arrivalNs) / 1e6))
    }
    if (encode.size == 0) return null to null
    val captured = capture.read()
    val encoded = encode.read()
    return (
        if (phoneClock) {
            mapOf("p50" to tenth(captured.median!!), "p95" to tenth(captured.p95!!), "basis" to "capture-time")
        } else {
            null
        }
    ) to mapOf("p50" to tenth(encoded.median!!), "p95" to tenth(encoded.p95!!))
}

fun tenth(value: Double) = rounded(value, 10)

private fun rounded(value: Double, steps: Int) = floor(value * steps + 0.5) / steps

/**
 * The codec string of an encoder's output (`avc1.640028`, `hvc1.1.6.L153.90`), from its parameter sets
 * ([csd]: Annex B, as `csd-0` has them), as RFC 6381 and ISO/IEC 14496-15 write it; the bare four letters
 * when they say nothing that can be read.
 */
fun codecString(hevc: Boolean, csd: ByteArray): String {
    val units = nalUnits(csd)
    if (!hevc) {
        val sps = units.firstOrNull { it.size > 3 && (it[0].toInt() and 0x1f) == 7 } ?: return "avc1"
        return "avc1." + (1..3).joinToString("") { "%02x".format(sps[it]) }
    }
    // The sequence parameter set: two bytes of header, one of ids, then the profile, the tier and the level.
    val sps = units.firstOrNull { it.size > 14 && (it[0].toInt() shr 1 and 0x3f) == 33 } ?: return "hvc1"
    fun at(index: Int) = sps[3 + index].toInt() and 0xff
    val space = listOf("", "A", "B", "C")[at(0) shr 6]
    val tier = if (at(0) and 0x20 == 0) "L" else "H"
    val compatibility = (1..4).fold(0) { sum, index -> (sum shl 8) or at(index) }
    val constraints = (5..10).map(::at).dropLastWhile { it == 0 }
    return "hvc1.$space${at(0) and 0x1f}.${Integer.toHexString(Integer.reverse(compatibility)).uppercase()}" +
        ".$tier${at(11)}" + constraints.joinToString("") { ".%X".format(it) }
}

/** The units between the start codes of [bytes], without the bytes that only keep them from looking like one. */
private fun nalUnits(bytes: ByteArray): List<ByteArray> {
    val starts = (0..bytes.size - 3).filter { bytes[it] == ZERO && bytes[it + 1] == ZERO && bytes[it + 2] == ONE }
    return starts.mapIndexed { index, start ->
        val end = starts.getOrNull(index + 1) ?: bytes.size
        val unit = ArrayList<Byte>()
        var zeros = 0
        for (k in start + 3 until end) {
            val byte = bytes[k]
            if (zeros >= 2 && byte == THREE) {
                zeros = 0
                continue
            }
            zeros = if (byte == ZERO) zeros + 1 else 0
            unit += byte
        }
        unit.toByteArray()
    }
}

private const val ZERO: Byte = 0
private const val ONE: Byte = 1
private const val THREE: Byte = 3
