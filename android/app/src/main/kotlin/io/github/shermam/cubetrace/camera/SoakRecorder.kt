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
import io.github.shermam.cubetrace.camera.core.LightMeter
import io.github.shermam.cubetrace.camera.core.PictureMetrics
import io.github.shermam.cubetrace.camera.core.RateMeter
import io.github.shermam.cubetrace.camera.core.Readings3A
import io.github.shermam.cubetrace.camera.core.Samples
import io.github.shermam.cubetrace.camera.core.SoakReport
import io.github.shermam.cubetrace.camera.core.SoakRow
import io.github.shermam.cubetrace.camera.core.TimedFrame
import io.github.shermam.cubetrace.camera.core.framesJson
import io.github.shermam.cubetrace.camera.core.rig.RingSample
import io.github.shermam.cubetrace.camera.core.rig.SampleRing
import io.github.shermam.cubetrace.camera.core.thermalName
import java.io.File
import java.nio.ByteBuffer
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.abs

/** What the frames of a recording in the ring share: all that a clip of them needs. */
data class RingFormat(val media: MediaFormat, val rotation: Int, val mode: CaptureMode, val phoneClock: Boolean)

/**
 * One recording: its MP4 files of a minute each, a frames file beside each, the CSV of the meter's
 * seconds and the log, all in a folder of its own. As a camera of the rig it writes no video: its frames go
 * into the [ring], from which the host's clips are cut (docs/RTC.md §12).
 *
 * Two threads: the writer has the muxer, so that a slow write never holds the encoder's callback; the
 * meter gives the encoded frames their times on the sensor's clock, writes a row a second, and writes a file's
 * frames file once the file is closed and every one of its frames has its time.
 */
class SoakRecorder(
    private val folder: File,
    start: String,
    private val mode: CaptureMode,
    private val app: AppBuild,
    /** The sensor's timestamps count on the phone's clock. */
    private val phoneClock: Boolean,
    /**
     * Degrees clockwise to turn the picture upright (the MP4's rotation). Set anew while a rig's recording runs,
     * it holds from the next keyframe on.
     */
    @Volatile var rotation: Int,
    header: List<String>,
    /** The phone's heat and battery, asked once a row with the row's second. */
    private val phoneState: (Int) -> PhoneState,
    /** Where the frames go instead of files, for the rig. */
    private val ring: SampleRing<RingFormat>?,
    private val listener: Listener,
) {
    class PhoneState(
        val thermal: Int,
        val headroom: Double?,
        val batteryPercent: Int?,
        val batteryCelsius: Double?,
    )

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

    /** A written frame that waits for its time, in a file or in the ring. */
    private class Encoded(
        val segment: Segment?,
        val inRing: RingSample?,
        val ptsUs: Long,
        val key: Boolean,
        val outputNs: Long,
    )

    private val writer = Worker("writer", Process.THREAD_PRIORITY_DEFAULT)
    private val meter = Worker("meter", Process.THREAD_PRIORITY_DEFAULT)
    private val startNs = SystemClock.elapsedRealtimeNanos()
    private val startUptimeMs = SystemClock.uptimeMillis()
    private val stopping = AtomicBoolean(false)
    private val failure = AtomicReference<String?>(null)

    @Volatile private var stopNs = 0L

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
    private var lastOutputNs: Long? = null
    private var queueMax: Int? = null
    private val readBack = Samples()
    private var motionSum = 0.0
    private var changedSum = 0.0
    private var sharpnessSum = 0.0
    private var lost = 0L
    private var readings: Readings3A? = null
    private val light = LightMeter(mode.intervalNs)
    private var writeMaxMs: Double? = null

    // The meter's.
    private val encodedGaps = GapDetector(mode.intervalNs)
    private val allEncoder = Samples()
    private val allSensor = Samples()
    private var second = 0
    private var segmentsClosed = 0
    private var lastFrameNs = Long.MIN_VALUE
    private var firstFrameNs: Long? = null
    private var checked = 0L
    private var worstDifferenceNs = 0L
    private var worstThermal = 0
    private var worstHeadroom: Double? = null
    private var worstCelsius: Double? = null
    private var sensorBefore = 0L
    private var sensorDroppedBefore = 0L
    private var encodedBefore = 0L
    private var droppedBefore = 0L

    private val csv = File(folder, "soak-$start.csv").bufferedWriter()
    private val log = File(folder, "soak-$start.log").bufferedWriter()

    init {
        // What the phone has slept since it booted: how far its two clocks are apart.
        val sleptNs = PhoneClock.sleptNs()
        // The camera service puts an encoder's buffers on the monotonic clock when the sensor's is not.
        matcher = FrameMatcher(mode.intervalNs, if (phoneClock) listOf(sleptNs, 0L) else listOf(0L, sleptNs))
        csv.write(SoakRow.CSV_HEADER + "\n")
        csv.flush()
        header.forEach(::note)
        meter.handler.postAtTime(::tick, startUptimeMs + 1000)
    }

    /** A measured capture result, which stands for [frames] frames, itself the last. */
    fun onResult(timestampNs: Long, arrivalNs: Long, frames: Int, readings: Readings3A) {
        synchronized(lock) {
            matcher.addResult(timestampNs, arrivalNs)
            // After Stop a result only serves the last frames' times.
            if (stopping.get()) return
            this.readings = readings
            light.add(readings.exposureMs, readings.iso)
            sensorGaps.add(timestampNs, frames)
            sensorRate.add(timestampNs, frames)
            val last = lastOutputPtsUs
            if (last != null && matcher.baseNs != null) {
                val behindNs = timestampNs - matcher.sensorTime(last)
                queueMax = maxOf(queueMax ?: 0, ((behindNs + mode.intervalNs / 2) / mode.intervalNs).toInt())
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
        // The stream goes on after Stop; the recording does not.
        if (stopping.get()) return
        // Here and not when written: a slow file is not the encoder's queue.
        synchronized(lock) {
            lastOutputPtsUs = sample.ptsUs
            lastOutputNs = sample.outputNs
        }
        writer.post { write(sample) }
    }

    /** The phone's thermal status changed: a hot moment between two rows counts too. */
    fun onThermal(status: Int) {
        meter.post { worstThermal = maxOf(worstThermal, status) }
        note("the phone's thermal status is ${thermalName(status)}")
    }

    /** A line for the log, with the seconds since the start. */
    fun note(line: String) {
        Trace.i("recording: $line")
        val seconds = (SystemClock.elapsedRealtimeNanos() - startNs) / 1_000_000_000
        meter.post {
            runCatching {
                log.write("[${seconds}s] $line\n")
                log.flush()
            }
        }
    }

    /** Ends the recording with the frames that are out of the encoder; `onFinished` follows. */
    fun stop() {
        if (stopping.get()) return
        stopNs = SystemClock.elapsedRealtimeNanos()
        stopping.set(true)
        writer.handler.postDelayed({
            closeSegment()
            meter.post(::finish)
            writer.quit()
        }, DRAIN_MS)
    }

    private fun write(sample: EncodedSample) {
        if (failure.get() != null) return
        if (ring != null) return writeIntoRing(ring, sample)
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
            written(Encoded(open, null, sample.ptsUs, sample.key, sample.outputNs))
        } catch (e: Exception) {
            fail("A video file cannot be written: ${e.message}")
        }
    }

    private fun writeIntoRing(ring: SampleRing<RingFormat>, sample: EncodedSample) {
        try {
            val kept =
                ring.append(sample.data, sample.ptsUs, sample.key, sample.outputNs) {
                    RingFormat(sample.format, rotation, mode, phoneClock)
                } ?: return
            written(Encoded(null, kept, sample.ptsUs, sample.key, sample.outputNs))
        } catch (e: Exception) {
            fail("The ring of frames cannot be written: ${e.message}")
        }
    }

    private fun written(frame: Encoded) {
        val wroteMs = (SystemClock.elapsedRealtimeNanos() - frame.outputNs) / 1e6
        synchronized(lock) {
            writeMaxMs = maxOf(writeMaxMs ?: 0.0, wroteMs)
            pending += frame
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

    /** The capture itself failed, and is being closed: the report is to say so. */
    fun abort(message: String) {
        if (failure.compareAndSet(null, message)) note(message)
    }

    private fun fail(message: String) {
        if (!failure.compareAndSet(null, message)) return
        note(message)
        listener.onRecordingError(message)
    }

    private fun tick() {
        if (stopping.get()) return
        row(final = false)
        val next = startUptimeMs + (second + 1) * 1000L
        meter.handler.postAtTime(::tick, next)
        val nowNs = SystemClock.elapsedRealtimeNanos()
        val lastNs = synchronized(lock) { lastOutputNs } ?: (startNs + START_NS)
        if (nowNs - lastNs > STALL_NS) {
            fail("No frame has come out of the encoder for ${(nowNs - lastNs) / 1_000_000_000} s.")
        }
        if (folder.usableSpace < MIN_FREE_BYTES) fail("The storage is nearly full.")
    }

    /** Resolves the frames that have come and writes a row of them. */
    private fun row(final: Boolean) {
        val encoder = Samples()
        val sensor = Samples()
        val nowNs = SystemClock.elapsedRealtimeNanos()
        second += 1
        val phone = phoneState(second)
        worstThermal = maxOf(worstThermal, phone.thermal)
        worstHeadroom = listOfNotNull(worstHeadroom, phone.headroom).maxOrNull()
        worstCelsius = listOfNotNull(worstCelsius, phone.batteryCelsius).maxOrNull()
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
                    thermal = phone.thermal,
                    thermalHeadroom = phone.headroom,
                    batteryPercent = phone.batteryPercent,
                    batteryCelsius = phone.batteryCelsius,
                    readBacks = pictures,
                    readBackMs = readBack.read(),
                    picture =
                        if (pictures == 0) {
                            null
                        } else {
                            PictureMetrics(motionSum / pictures, changedSum / pictures, sharpnessSum / pictures)
                        },
                    readings = readings,
                    writeMaxMs = writeMaxMs,
                )
            sensorBefore = sensorGaps.frames
            sensorDroppedBefore = sensorGaps.dropped
            queueMax = null
            readings = null
            writeMaxMs = null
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

    /**
     * Puts the pending frames' presentation times on the sensor's clock, in order; a frame waits while a
     * measured result of its own may still come, for its arrival and to check the time against.
     */
    private fun resolve(nowNs: Long, final: Boolean, encoder: Samples, sensor: Samples) {
        if (matcher.baseNs == null && pending.isNotEmpty()) {
            val found = matcher.chooseBase(pending.map { it.ptsUs })
            if (!found && (final || nowNs - pending.first().outputNs > BASE_WAIT_NS)) matcher.assumeBase()
            matcher.baseNs?.let {
                note(
                    "presentation times are the sensor's clock less ${it / 1e6} ms" +
                        if (found) "" else " (assumed: the capture results do not match them)",
                )
            }
        }
        if (matcher.baseNs == null) return
        while (pending.isNotEmpty()) {
            val frame = pending.first()
            val match = matcher.match(frame.ptsUs)
            if (match == null && !matcher.covers(frame.ptsUs) && !final && nowNs - frame.outputNs < RESULT_WAIT_NS) break
            pending.removeFirst()
            // The buffer's own timestamp for every frame: a burst has one measured result only.
            val timestampNs = matcher.sensorTime(frame.ptsUs)
            if (firstFrameNs == null) firstFrameNs = timestampNs
            lastFrameNs = timestampNs
            encodedGaps.add(timestampNs)
            frame.segment?.let { it.frames += TimedFrame(timestampNs, frame.key, match?.arrivalNs) }
            frame.inRing?.let { ring?.time(it, timestampNs, match?.arrivalNs) }
            if (match != null) {
                encoder.add((frame.outputNs - match.arrivalNs) / 1e6)
                checked += 1
                worstDifferenceNs = maxOf(worstDifferenceNs, abs(match.timestampNs - timestampNs))
            }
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
        row(final = true)
        ring?.end()
        // A stream that fell silent before the stop lost the frames of its silence.
        val lastNs = synchronized(lock) { lastOutputNs }
        val silent = if (lastNs == null) 0L else encodedGaps.end(stopNs - lastNs, STOP_GRACE_NS)
        val seconds = firstFrameNs?.let { ((lastFrameNs - it + mode.intervalNs) / 1_000_000_000).toInt() } ?: 0
        val report =
            SoakReport(
                seconds = seconds,
                error = failure.get(),
                encodedFrames = encodedGaps.frames,
                droppedFrames = encodedGaps.dropped,
                droppedShare = encodedGaps.droppedShare,
                silentFrames = silent,
                sensorDropped = synchronized(lock) { sensorGaps.dropped },
                worstThermal = worstThermal,
                worstHeadroom = worstHeadroom,
                worstBatteryCelsius = worstCelsius,
                encoderMs = allEncoder.read(),
                sensorToOutputMs = allSensor.read(),
                light = synchronized(lock) { light.read() },
                checkedFrames = checked,
                worstDifferenceMs = worstDifferenceNs / 1e6,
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

        /** For the last frames' capture results to come. */
        const val DRAIN_MS = 300L
        const val RESULT_WAIT_NS = 1_000_000_000L
        const val BASE_WAIT_NS = 5_000_000_000L
        const val KEEP_NS = 1_000_000_000L
        /** No frame for this long is a stream that died, and the first second is for the keyframe asked for. */
        const val STALL_NS = 2_000_000_000L
        const val START_NS = 1_000_000_000L

        /** The silence before a stop that is only its way of ending. */
        const val STOP_GRACE_NS = 500_000_000L
        const val MIN_FREE_BYTES = 300_000_000L
    }
}
