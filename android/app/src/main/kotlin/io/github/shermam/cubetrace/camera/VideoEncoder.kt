package io.github.shermam.cubetrace.camera

import android.media.MediaCodec
import android.media.MediaCodecInfo.CodecCapabilities
import android.media.MediaCodecInfo.EncoderCapabilities
import android.media.MediaCodecList
import android.media.MediaFormat
import android.os.Bundle
import android.os.Process
import android.os.SystemClock
import android.view.Surface
import io.github.shermam.cubetrace.camera.core.CaptureMode
import io.github.shermam.cubetrace.camera.core.EncoderChoice
import io.github.shermam.cubetrace.camera.core.EncoderListing
import io.github.shermam.cubetrace.camera.core.encoderOrder

/** A frame out of the encoder, its bytes copied. */
class EncodedSample(
    val data: ByteArray,
    /** The camera's timestamp of the buffer, µs (FrameMatcher says on which clock). */
    val ptsUs: Long,
    val key: Boolean,
    /** When it came out, ns of the phone's clock. */
    val outputNs: Long,
    val format: MediaFormat,
)

/**
 * The encoder on its input surface, which the camera writes into. It runs as long as the camera's
 * session: the frames begin and end with the requests that target its surface.
 */
class VideoEncoder(
    mode: CaptureMode,
    private val choice: EncoderChoice,
    private val onSample: (EncodedSample) -> Unit,
    private val onError: (String) -> Unit,
) {
    private val worker = Worker("encoder", Process.THREAD_PRIORITY_URGENT_DISPLAY)
    private val codec: MediaCodec

    /** Where the camera writes the frames to encode. */
    val surface: Surface

    /** The encoder chosen and what was asked of it, for the log. */
    val description: String

    init {
        val considered = list(mode)
        val refusals = mutableListOf<String>()
        var made: Triple<MediaCodec, Surface, EncoderListing>? = null
        for (candidate in encoderOrder(considered, choice.hevc)) {
            try {
                made = open(candidate, mode)
                break
            } catch (e: Exception) {
                // An encoder may refuse at configure what its capabilities list; the next one is tried.
                refusals += "${candidate.name} refused: ${e.message}"
            }
        }
        if (made == null) {
            worker.quit()
            error("No encoder takes ${mode.label}. ${refusals.joinToString("; ")}")
        }
        codec = made.first
        surface = made.second
        description =
            buildString {
                val chosen = made.third
                append(if (chosen.hevc) "HEVC" else "H.264").append(", ").append(chosen.name)
                append(", ${choice.mbps} Mbps, a keyframe a second")
                if (!chosen.listsRate) append(" (its capabilities do not list ${mode.label})")
                append("; considered: ")
                append(
                    considered.joinToString(", ") {
                        "${it.name} (${if (it.hevc) "HEVC" else "H.264"}, " +
                            "${if (it.hardware) "hardware" else "software"}, " +
                            "${if (it.listsRate) "lists" else "does not list"} the rate)"
                    },
                )
                refusals.forEach { append("; ").append(it) }
            }
    }

    /** Asks for a keyframe at once: a recording can only begin at one. */
    fun requestKeyframe() {
        worker.post {
            runCatching {
                codec.setParameters(Bundle().apply { putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0) })
            }
        }
    }

    /**
     * Ends the encoder, and returns when it has: the hardware is then free for another one. The camera
     * must no longer write into [surface].
     */
    fun release() {
        worker.call {
            runCatching { codec.stop() }
            codec.release()
            surface.release()
        }
        worker.quit()
    }

    private fun open(candidate: EncoderListing, mode: CaptureMode): Triple<MediaCodec, Surface, EncoderListing> {
        val mime = if (candidate.hevc) MediaFormat.MIMETYPE_VIDEO_HEVC else MediaFormat.MIMETYPE_VIDEO_AVC
        val format =
            MediaFormat.createVideoFormat(mime, mode.width, mode.height).apply {
                setInteger(MediaFormat.KEY_COLOR_FORMAT, CodecCapabilities.COLOR_FormatSurface)
                setInteger(MediaFormat.KEY_BIT_RATE, choice.mbps * 1_000_000)
                setInteger(MediaFormat.KEY_BITRATE_MODE, EncoderCapabilities.BITRATE_MODE_VBR)
                setInteger(MediaFormat.KEY_FRAME_RATE, mode.fps)
                setInteger(MediaFormat.KEY_OPERATING_RATE, mode.fps)
                setInteger(MediaFormat.KEY_PRIORITY, 0)
                setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
                // The frames come out in the order they were shot.
                setInteger(MediaFormat.KEY_MAX_B_FRAMES, 0)
            }
        val created = MediaCodec.createByCodecName(candidate.name)
        var input: Surface? = null
        try {
            created.setCallback(Output(), worker.handler)
            created.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            input = created.createInputSurface()
            created.start()
            return Triple(created, input, candidate)
        } catch (e: Exception) {
            created.release()
            input?.release()
            throw e
        }
    }

    private fun list(mode: CaptureMode): List<EncoderListing> =
        MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos
            .filter { it.isEncoder && !it.isAlias }
            .flatMap { info ->
                listOf(MediaFormat.MIMETYPE_VIDEO_AVC, MediaFormat.MIMETYPE_VIDEO_HEVC)
                    .filter { mime -> info.supportedTypes.any { it.equals(mime, ignoreCase = true) } }
                    .mapNotNull { mime ->
                        val capabilities = info.getCapabilitiesForType(mime)
                        if (CodecCapabilities.COLOR_FormatSurface !in capabilities.colorFormats) {
                            return@mapNotNull null
                        }
                        EncoderListing(
                            info.name,
                            hevc = mime == MediaFormat.MIMETYPE_VIDEO_HEVC,
                            hardware = info.isHardwareAccelerated,
                            listsRate =
                                capabilities.videoCapabilities
                                    ?.areSizeAndRateSupported(mode.width, mode.height, mode.fps.toDouble()) == true,
                        )
                    }
            }

    private inner class Output : MediaCodec.Callback() {
        private var format: MediaFormat? = null

        override fun onInputBufferAvailable(codec: MediaCodec, index: Int) = Unit

        override fun onOutputBufferAvailable(codec: MediaCodec, index: Int, info: MediaCodec.BufferInfo) {
            val outputNs = SystemClock.elapsedRealtimeNanos()
            try {
                val config = info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0
                if (!config && info.size > 0) {
                    val buffer = codec.getOutputBuffer(index)
                    val format = format
                    if (buffer != null && format != null) {
                        buffer.position(info.offset)
                        val data = ByteArray(info.size)
                        buffer.get(data)
                        val key = info.flags and MediaCodec.BUFFER_FLAG_KEY_FRAME != 0
                        onSample(EncodedSample(data, info.presentationTimeUs, key, outputNs, format))
                    }
                }
                codec.releaseOutputBuffer(index, false)
            } catch (e: IllegalStateException) {
                onError("The encoder stopped: ${e.message}.")
            }
        }

        override fun onOutputFormatChanged(codec: MediaCodec, format: MediaFormat) {
            // Comes before the first frame, with the parameter sets the MP4 needs.
            this.format = format
        }

        override fun onError(codec: MediaCodec, e: MediaCodec.CodecException) {
            onError("The encoder failed: ${e.diagnosticInfo}.")
        }
    }
}
