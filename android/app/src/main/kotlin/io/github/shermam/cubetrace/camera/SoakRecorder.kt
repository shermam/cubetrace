package io.github.shermam.cubetrace.camera

import android.media.MediaCodec
import android.media.MediaFormat
import android.media.MediaMuxer
import android.os.Process
import android.os.SystemClock
import io.github.shermam.cubetrace.camera.core.AppBuild
import io.github.shermam.cubetrace.camera.core.CaptureMode
import io.github.shermam.cubetrace.camera.core.FrameMatcher
import io.github.shermam.cubetrace.camera.core.GapDetector
import io.github.shermam.cubetrace.camera.core.PictureMetrics
import io.github.shermam.cubetrace.camera.core.RateMeter
import io.github.shermam.cubetrace.camera.core.Samples
import io.github.shermam.cubetrace.camera.core.SoakReport
import io.github.shermam.cubetrace.camera.core.SoakRow
import io.github.shermam.cubetrace.camera.core.TimedFrame
import io.github.shermam.cubetrace.camera.core.framesJson
import io.github.shermam.cubetrace.camera.core.thermalName
import java.io.File
import java.nio.ByteBuffer
import java.util.concurrent.atomic.AtomicBoolean

/**
 * One recording: its MP4 files of a minute each, a frames file beside each, the CSV of the meter's
 * seconds and the log, all in a folder of its own.
 *
 * Two threads: the writer has the muxer, so that a slow write never holds the encoder's callback; the
 * meter gives the encoded frames their sensor timestamps, writes a row a second, and writes a file's
 * frames file once the file is closed and every one of its frames has its time.
 */
class SoakRecorder(
    private val folder: File,
    start: String,
    private val mode: CaptureMode,
    private val app: AppBuild,
    /** The sensor's timestamps count on the phone's clock. */
    private val phoneClock: Boolean,
    /** Degrees clockwise to turn the picture upright (the MP4's rotation). */
    private val rotation: Int,
    header: List<String>,
    private val thermalStatus: () -> Int,
    private val batteryPercent: () -> Int?,
    private val listener: Listener,
) {
    /** Called on the recorder's own threads. */
    interface Listener {
        fun onRow(row: SoakRow, droppedShare: Double, files: Int)

        /** The recording cannot go on: it is to be stopped. */
        fun onRecordingError(message: String)

        /** Everything is on the storage. */
        fun onFinished(report: SoakReport)
    }

    /** An MP4 file and its frames; [frames] is the meter's, the rest the writer's until it closes. */
    private class Segment(val index: Int, val muxer: MediaMuxer, val track: Int, val firstPtsUs: Long) {
        var written = 0
        val frames = ArrayList<TimedFrame>()
    }

    private class Encoded(val segment: Segment, val ptsUs: Long, val key: Boolean, val outputNs: Long)

    private val writer = Worker("writer", Process.THREAD_PRIORITY_DEFAULT)
    private val meter = Worker("meter", Process.THREAD_PRIORITY_DEFAULT)
    private val startNs = SystemClock.elapsedRealtimeNanos()
    private val startUptimeMs = SystemClock.uptimeMillis()
    private val stopping = AtomicBoolean(false)
    private val failed = AtomicBoolean(false)

    // The writer's.
    private var segment: Segment? = null
    private var segments = 0

    // Shared, under the lock: what the camera, the encoder and the preview bring between two rows.
    private val lock = Any()
    private val matcher: FrameMatcher
    private val pending = ArrayDeque<Encoded>()
    private val closed = ArrayDeque<Segment>()
    private val sensorGaps = GapDetector(mode.intervalNs)
    private val sensorRate = RateMeter()
    private var lastOutputPtsUs: Long? = null
    private var queueMax: Int? = null
    private val readBack = Samples()
    private var motionSum = 0.0
    private var changedSum = 0.0
    private var sharpnessSum = 0.0
    private var lost = 0L

    // The meter's.
    private val encodedGaps = GapDetector(mode.intervalNs)
    private val allEncoder = Samples()
    private val allSensor = Samples()
    private var second = 0
    private var segmentsClosed = 0
    private var lastFrameNs = Long.MIN_VALUE
    private var unmatched = 0L
    private var worstThermal = 0
    private var sensorBefore = 0L
    private var sensorDroppedBefore = 0L
    private var encodedBefore = 0L
    private var droppedBefore = 0L

    private val csv = File(folder, "soak-$start.csv").bufferedWriter()
    private val log = File(folder, "soak-$start.log").bufferedWriter()

    init {
        // What the phone has slept since it booted: how far its two clocks are apart.
        val sleptNs = clockDifference()
        // The camera service puts an encoder's buffers on the monotonic clock when the sensor's is not.
        matcher = FrameMatcher(mode.intervalNs, if (phoneClock) listOf(sleptNs, 0L) else listOf(0L, sleptNs))
        csv.write(SoakRow.CSV_HEADER + "\n")
        csv.flush()
        header.forEach(::note)
        meter.handler.postAtTime(::tick, startUptimeMs + 1000)
    }

    /** A recorded frame's capture result. */
    fun onResult(timestampNs: Long, arrivalNs: Long) {
        synchronized(lock) {
            matcher.addResult(timestampNs, arrivalNs)
            sensorGaps.add(timestampNs)
            sensorRate.add(timestampNs)
            val last = lastOutputPtsUs
            if (last != null && matcher.baseNs != null) {
                val queue = matcher.newerThan(matcher.sensorTime(last) + mode.intervalNs / 2)
                queueMax = maxOf(queueMax ?: 0, queue)
            }
        }
    }

    /** A recorded frame the camera lost. */
    fun onLost(what: String) {
        val count = synchronized(lock) { ++lost }
        // A camera in trouble says so for every frame: the first ones tell the story.
        if (count <= 20) note(what)
    }

    /** A picture the preview read back. */
    fun onPicture(metrics: PictureMetrics, costMs: Double) {
        synchronized(lock) {
            readBack.add(costMs)
            motionSum += metrics.motionMean
            changedSum += metrics.motionChanged
            sharpnessSum += metrics.sharpness
        }
    }

    /** A frame out of the encoder. */
    fun onSample(sample: EncodedSample) {
        writer.post { write(sample) }
    }

    /** The phone's thermal status changed: a hot moment between two rows counts too. */
    fun onThermal(status: Int) {
        meter.post { worstThermal = maxOf(worstThermal, status) }
        note("the phone's thermal status is ${thermalName(status)}")
    }

    /** A line for the log, with the seconds since the start. */
    fun note(line: String) {
        val seconds = (SystemClock.elapsedRealtimeNanos() - startNs) / 1_000_000_000
        meter.post {
            runCatching {
                log.write("[${seconds}s] $line\n")
                log.flush()
            }
        }
    }

    /** Closes the files, once the frames still in the encoder have come; `onFinished` follows. */
    fun stop() {
        if (!stopping.compareAndSet(false, true)) return
        writer.handler.postDelayed({
            closeSegment()
            meter.post(::finish)
            writer.quit()
        }, DRAIN_MS)
    }

    private fun write(sample: EncodedSample) {
        if (failed.get()) return
        try {
            val current = segment
            if (sample.key && (current == null || sample.ptsUs - current.firstPtsUs >= SEGMENT_US)) {
                closeSegment()
                segment = openSegment(sample.format, sample.ptsUs)
            }
            // Before the first keyframe nothing can be decoded.
            val open = segment ?: return
            val info =
                MediaCodec.BufferInfo().apply {
                    set(
                        0,
                        sample.data.size,
                        sample.ptsUs - open.firstPtsUs,
                        if (sample.key) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0,
                    )
                }
            open.muxer.writeSampleData(open.track, ByteBuffer.wrap(sample.data), info)
            open.written += 1
            synchronized(lock) {
                lastOutputPtsUs = sample.ptsUs
                pending += Encoded(open, sample.ptsUs, sample.key, sample.outputNs)
            }
        } catch (e: Exception) {
            fail("A video file cannot be written: ${e.message}")
        }
    }

    private fun openSegment(format: MediaFormat, firstPtsUs: Long): Segment {
        val muxer = MediaMuxer(video(segments).path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        try {
            muxer.setOrientationHint(rotation)
            val track = muxer.addTrack(format)
            muxer.start()
            return Segment(segments++, muxer, track, firstPtsUs)
        } catch (e: Exception) {
            muxer.release()
            throw e
        }
    }

    private fun closeSegment() {
        val open = segment ?: return
        segment = null
        try {
            open.muxer.stop()
        } catch (e: Exception) {
            fail("${video(open.index).name} does not close: ${e.message}")
        } finally {
            open.muxer.release()
        }
        synchronized(lock) { closed += open }
    }

    private fun video(index: Int) = File(folder, "${stem(index)}.mp4")

    private fun stem(index: Int) = "$CAMERA.$SEGMENT.${index.toString().padStart(3, '0')}"

    private fun fail(message: String) {
        if (!failed.compareAndSet(false, true)) return
        note(message)
        listener.onRecordingError(message)
    }

    private fun tick() {
        if (stopping.get()) return
        row(final = false)
        val next = startUptimeMs + (second + 1) * 1000L
        meter.handler.postAtTime(::tick, next)
        if (folder.usableSpace < MIN_FREE_BYTES) fail("The storage is nearly full.")
    }

    /** Resolves the frames that have come and writes a row of them. */
    private fun row(final: Boolean) {
        val encoder = Samples()
        val sensor = Samples()
        val nowNs = SystemClock.elapsedRealtimeNanos()
        val thermal = thermalStatus()
        worstThermal = maxOf(worstThermal, thermal)
        val battery = batteryPercent()
        second += 1
        val row: SoakRow
        val files: Int
        synchronized(lock) {
            resolve(nowNs, final, encoder, sensor)
            val pictures = readBack.size
            row =
                SoakRow(
                    second = second,
                    bootMs = nowNs / 1e6,
                    sensorFps = sensorRate.read(),
                    sensorFrames = (sensorGaps.frames - sensorBefore).toInt(),
                    sensorDropped = (sensorGaps.dropped - sensorDroppedBefore).toInt(),
                    encodedFrames = (encodedGaps.frames - encodedBefore).toInt(),
                    dropped = (encodedGaps.dropped - droppedBefore).toInt(),
                    queueMax = queueMax,
                    encoderMs = encoder.read(),
                    sensorToOutputMs = sensor.read(),
                    thermal = thermal,
                    batteryPercent = battery,
                    readBacks = pictures,
                    readBackMs = readBack.read(),
                    picture =
                        if (pictures == 0) {
                            null
                        } else {
                            PictureMetrics(motionSum / pictures, changedSum / pictures, sharpnessSum / pictures)
                        },
                )
            sensorBefore = sensorGaps.frames
            sensorDroppedBefore = sensorGaps.dropped
            queueMax = null
            readBack.clear()
            motionSum = 0.0
            changedSum = 0.0
            sharpnessSum = 0.0
            files = segmentsClosed + closed.size
        }
        encodedBefore = encodedGaps.frames
        droppedBefore = encodedGaps.dropped
        allEncoder.addAll(encoder)
        allSensor.addAll(sensor)
        writeFramesFiles()
        try {
            csv.write(row.csv() + "\n")
            csv.flush()
        } catch (e: Exception) {
            fail("The CSV cannot be written: ${e.message}")
        }
        listener.onRow(row, encodedGaps.droppedShare, files)
    }

    /** Gives the pending frames their results' timestamps, in order; those whose result may still come wait. */
    private fun resolve(nowNs: Long, final: Boolean, encoder: Samples, sensor: Samples) {
        if (matcher.baseNs == null && pending.isNotEmpty()) {
            val found = matcher.chooseBase(pending.map { it.ptsUs })
            if (!found && (final || nowNs - pending.first().outputNs > BASE_WAIT_NS)) matcher.assumeBase()
            matcher.baseNs?.let {
                note(
                    "presentation times are the sensor's timestamps less ${it / 1e6} ms" +
                        if (found) "" else " (assumed: the capture results do not match them)",
                )
            }
        }
        if (matcher.baseNs == null) return
        while (pending.isNotEmpty()) {
            val frame = pending.first()
            val match = matcher.match(frame.ptsUs)
            if (match == null && !final && nowNs - frame.outputNs < RESULT_WAIT_NS) break
            pending.removeFirst()
            if (match == null) unmatched += 1
            // Without its result, the buffer's own timestamp: the sensor's too, to some µs.
            val timestampNs = maxOf(match?.timestampNs ?: matcher.sensorTime(frame.ptsUs), lastFrameNs + 1)
            lastFrameNs = timestampNs
            encodedGaps.add(timestampNs)
            frame.segment.frames += TimedFrame(timestampNs, frame.key, match?.arrivalNs)
            if (match != null) encoder.add((frame.outputNs - match.arrivalNs) / 1e6)
            if (phoneClock) sensor.add((frame.outputNs - timestampNs) / 1e6)
        }
        if (lastFrameNs != Long.MIN_VALUE) matcher.forgetBefore(lastFrameNs - KEEP_NS)
    }

    /** The frames files of the video files that are closed and whose frames all have their times. */
    private fun writeFramesFiles() {
        while (true) {
            val done =
                synchronized(lock) {
                    val first = closed.firstOrNull()
                    if (first == null || first.frames.size < first.written) return
                    segmentsClosed += 1
                    closed.removeFirst()
                }
            if (done.frames.isEmpty()) continue
            try {
                val target = File(folder, "${stem(done.index)}.frames.json")
                val part = File(folder, "${target.name}.part")
                part.writeText(framesJson(CAMERA, SEGMENT, app, done.frames, phoneClock))
                check(part.renameTo(target)) { "it cannot be renamed" }
            } catch (e: Exception) {
                fail("The frames file of ${video(done.index).name} cannot be written: ${e.message}")
            }
        }
    }

    private fun finish() {
        val seconds = ((SystemClock.elapsedRealtimeNanos() - startNs) / 1_000_000_000).toInt()
        row(final = true)
        val report =
            SoakReport(
                seconds = seconds,
                encodedFrames = encodedGaps.frames,
                droppedFrames = encodedGaps.dropped,
                droppedShare = encodedGaps.droppedShare,
                worstThermal = worstThermal,
                encoderMs = allEncoder.read(),
                sensorToOutputMs = allSensor.read(),
                unmatched = unmatched,
            )
        report.lines().forEach(::note)
        synchronized(lock) { lost }.let { if (it > 0) note("captures or buffers the camera lost: $it") }
        // After the notes, which are queued on this thread.
        meter.post {
            runCatching { csv.close() }
            runCatching { log.close() }
            listener.onFinished(report)
            meter.quit()
        }
    }

    private companion object {
        const val CAMERA = "phone-rear"
        const val SEGMENT = "soak"

        /** A minute a file, begun at the first keyframe after it (or just before: they come every second). */
        const val SEGMENT_US = 59_500_000L

        /** For the frames already shot to come out of the encoder when recording stops. */
        const val DRAIN_MS = 1000L
        const val RESULT_WAIT_NS = 1_000_000_000L
        const val BASE_WAIT_NS = 5_000_000_000L
        const val KEEP_NS = 1_000_000_000L
        const val MIN_FREE_BYTES = 300_000_000L

        /** `elapsedRealtimeNanos − nanoTime`, from the closest of some readings of the two. */
        fun clockDifference(): Long {
            var best = Long.MAX_VALUE
            var difference = 0L
            repeat(10) {
                val before = System.nanoTime()
                val boot = SystemClock.elapsedRealtimeNanos()
                val after = System.nanoTime()
                if (after - before < best) {
                    best = after - before
                    difference = boot - (before + after) / 2
                }
            }
            return difference
        }
    }
}
