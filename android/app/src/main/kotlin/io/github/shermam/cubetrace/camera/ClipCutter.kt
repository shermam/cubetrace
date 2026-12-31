package io.github.shermam.cubetrace.camera

import android.media.MediaCodec
import android.media.MediaFormat
import android.media.MediaMuxer
import android.os.Process
import io.github.shermam.cubetrace.camera.core.TimedFrame
import io.github.shermam.cubetrace.camera.core.framesJson
import io.github.shermam.cubetrace.camera.core.rig.CutRequest
import io.github.shermam.cubetrace.camera.core.rig.Cutter
import io.github.shermam.cubetrace.camera.core.rig.MotionLog
import io.github.shermam.cubetrace.camera.core.rig.SampleRing
import io.github.shermam.cubetrace.camera.core.rig.Scheduler
import io.github.shermam.cubetrace.camera.core.rig.clipLatencies
import io.github.shermam.cubetrace.camera.core.rig.codecString
import io.github.shermam.cubetrace.camera.core.rig.tenth
import java.io.File
import java.nio.ByteBuffer

/**
 * Cuts the host's windows out of the ring: the frames copied into an MP4 as they came out of the encoder, and
 * their times into the frames file beside it (docs/DATA-MODEL.md §9). On a thread of its own, so that neither
 * the connection nor a file on its way waits for it.
 */
class ClipCutter(
    private val ring: SampleRing<RingFormat>,
    private val motion: MotionLog,
    private val scheduler: Scheduler,
    /** The sensor's times are on the phone's clock. */
    private val phoneClock: () -> Boolean,
) : Cutter {
    private val worker = Worker("cutter", Process.THREAD_PRIORITY_DEFAULT)

    override fun reaches(toMs: Double) = ring.reaches(sensorNs(toMs))

    override fun cut(request: CutRequest, folder: File, done: (Result<Map<String, Any?>>) -> Unit) {
        worker.post {
            val made = runCatching { make(request, folder) }
            scheduler.post { done(made) }
        }
    }

    /** A time of the phone's clock on the sensor's, ns. */
    private fun sensorNs(ms: Double): Long = (ms * 1e6).toLong() - if (phoneClock()) 0 else ring.arrivalOffsetNs()

    private fun make(request: CutRequest, folder: File): Map<String, Any?> {
        val startedNs = System.nanoTime()
        val cut = ring.cut(sensorNs(request.fromMs), sensorNs(request.toMs))
        try {
            val format = cut.format
            val frames = cut.samples.map { TimedFrame(it.timestampNs!!, it.key, it.arrivalNs) }
            // Written apart and renamed: the clip these names had before may still be on its way to the host.
            whole(folder, request.videoFile) { writeVideo(it, cut) }
            whole(folder, request.framesFile) {
                it.writeText(framesJson(request.camera, request.segment, CaptureEngine.BUILD, frames, format.phoneClock))
            }
            val (captureLatency, encodeLatency) = clipLatencies(cut.samples, format.phoneClock)
            val ms = (System.nanoTime() - startedNs) / 1_000_000
            Trace.i("rig: ${request.segment} of attempt ${request.attempt} cut: ${frames.size} frames in $ms ms")
            return mapOf(
                "codec" to codec(format.media),
                "audio" to null,
                "width" to format.mode.width,
                "height" to format.mode.height,
                "fpsNominal" to format.mode.fps.toDouble(),
                "frames" to frames.size,
                "crop" to null,
                "truncatedStart" to cut.truncatedStart,
                "lateMs" to tenth(cut.lateNs / 1e6),
                "bufferSeconds" to tenth(cut.heldNs / 1e9),
                "audioMissing" to null,
                "captureLatencyMs" to captureLatency,
                "encodeLatencyMs" to encodeLatency,
                "motion" to
                    if (request.segment == "solve") {
                        motion.within(frames.first().timestampNs, frames.last().timestampNs)
                    } else {
                        null
                    },
            )
        } finally {
            ring.release(cut)
        }
    }

    private fun whole(folder: File, name: String, write: (File) -> Unit) {
        val part = File(folder, "$name.part")
        try {
            write(part)
            check(part.renameTo(File(folder, name))) { "$name cannot be written" }
        } finally {
            part.delete()
        }
    }

    private fun writeVideo(file: File, cut: SampleRing.Cut<RingFormat>) {
        val muxer = MediaMuxer(file.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        try {
            muxer.setOrientationHint(cut.format.rotation)
            val track = muxer.addTrack(cut.format.media)
            muxer.start()
            val info = MediaCodec.BufferInfo()
            for (sample in cut.samples) {
                val flags = if (sample.key) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0
                info.set(0, sample.size, sample.ptsUs - cut.samples.first().ptsUs, flags)
                muxer.writeSampleData(track, ByteBuffer.wrap(ring.read(sample)), info)
            }
            muxer.stop()
        } finally {
            muxer.release()
        }
    }

    private fun codec(format: MediaFormat): String {
        val hevc = format.getString(MediaFormat.KEY_MIME) == MediaFormat.MIMETYPE_VIDEO_HEVC
        val csd = format.getByteBuffer("csd-0")?.duplicate() ?: return codecString(hevc, ByteArray(0))
        csd.rewind()
        return codecString(hevc, ByteArray(csd.remaining()).also(csd::get))
    }
}
