package io.github.shermam.cubetrace.camera.core.rig

import java.io.File
import java.io.RandomAccessFile

/** Why a window cannot be cut. */
class CutRefused(message: String) : Exception(message)

/** One frame out of the encoder, its bytes in the ring's files. */
class RingSample internal constructor(
    val ptsUs: Long,
    val key: Boolean,
    val size: Int,
    /** When it came out of the encoder, ns of the phone's clock. */
    val outputNs: Long,
    internal val part: SampleRing.Part,
    internal val offset: Long,
) {
    /** Its time on the sensor's clock, ns; null until [SampleRing.time]. */
    var timestampNs: Long? = null
        internal set

    /** When its capture result reached the app, ns; null when it had none. */
    var arrivalNs: Long? = null
        internal set
}

/**
 * The last minutes of the encoder's output, on the storage: the frames as they come, one after the other in
 * files of some seconds each, and in memory only where each one is. A clip is cut out of it by copying the
 * frames of its window, never by encoding again; three minutes at 12 Mbps are 270 MB, which no memory of
 * this app could hold.
 *
 * [F] is what the frames of a recording share (their format). The frames are appended by one thread and get
 * their times from another; the cuts are read by a third.
 */
class SampleRing<F : Any>(
    private val folder: File,
    private val keepNs: Long = KEEP_NS,
    private val partNs: Long = PART_NS,
) {
    /** A file of frames, begun at a keyframe. */
    internal class Part(val file: File, val firstPtsUs: Long) {
        val out = RandomAccessFile(file, "rw")
        var size = 0L
        var cuts = 0
        var dropped = false
    }

    /** One recording's frames: a clip never spans two, whose formats and clocks may differ. */
    private class Take<F : Any>(val format: F) {
        val samples = ArrayDeque<RingSample>()
        var ended = false
    }

    /** The frames of a window, held until [release]. */
    class Cut<F : Any> internal constructor(
        val format: F,
        val samples: List<RingSample>,
        /** The window begins before what the ring holds: the clip begins later than asked. */
        val truncatedStart: Boolean,
        /** How much later, ns; 0 when it begins where asked. */
        val lateNs: Long,
        /** What the ring held of that recording, ns. */
        val heldNs: Long,
        internal val parts: List<Part>,
    )

    private val lock = Any()
    private val takes = ArrayDeque<Take<F>>()
    private var part: Part? = null
    private var made = 0

    init {
        folder.mkdirs()
        // What an earlier process left cannot be read: its index was in that process's memory.
        folder.listFiles()?.forEach { it.delete() }
    }

    /**
     * The next frame of the recording that goes on, or of a new one; null before a recording's first keyframe.
     * [format] is asked at the keyframes: where it is another than before, the frames from there on are a take
     * of their own, as another recording's are (the phone was turned).
     */
    fun append(data: ByteArray, ptsUs: Long, key: Boolean, outputNs: Long, format: () -> F): RingSample? {
        synchronized(lock) {
            val now = if (key) format() else null
            var going = takes.lastOrNull()?.takeUnless { it.ended }
            if (now != null && going != null && going.format != now) {
                going.ended = true
                going = null
            }
            val take = going ?: Take(now ?: return null).also { takes += it }
            val open = part
            if (open == null || going == null || (key && (ptsUs - open.firstPtsUs) * 1000 >= partNs)) {
                part = Part(File(folder, "ring-${(made++).toString().padStart(6, '0')}.bin"), ptsUs)
                forgetBefore(ptsUs - keepNs / 1000)
            }
            val into = part!!
            val sample = RingSample(ptsUs, key, data.size, outputNs, into, into.size)
            into.out.seek(into.size)
            into.out.write(data)
            into.size += data.size
            take.samples += sample
            return sample
        }
    }

    /** The recording ended: its frames stay to be cut, and the next frame begins another. */
    fun end() = synchronized(lock) { takes.lastOrNull()?.ended = true }

    /** A frame's time became known. */
    fun time(sample: RingSample, timestampNs: Long, arrivalNs: Long?) {
        // Under the lock: who reads one of the two finds the other.
        synchronized(lock) {
            sample.arrivalNs = arrivalNs
            sample.timestampNs = timestampNs
        }
    }

    /** Whether every frame up to [timeNs] is here with its time, or none will come any more. */
    fun reaches(timeNs: Long): Boolean =
        synchronized(lock) {
            val take = takes.lastOrNull() ?: return false
            val timed = take.samples.lastOrNull { it.timestampNs != null }?.timestampNs
            (timed != null && timed >= timeNs) || (take.ended && take.samples.all { it.timestampNs != null })
        }

    /**
     * What puts the sensor's times on the phone's clock when they are not on it already: the median of arrival
     * less timestamp over the newest frames, ns, as a frames file has it (`arrivalFit`); 0 without any.
     */
    fun arrivalOffsetNs(): Long =
        synchronized(lock) {
            val samples = takes.lastOrNull()?.samples ?: return 0
            val offsets = ArrayList<Long>()
            for (k in samples.indices.reversed()) {
                val arrivalNs = samples[k].arrivalNs ?: continue
                offsets += arrivalNs - samples[k].timestampNs!!
                if (offsets.size == OFFSET_FRAMES) break
            }
            offsets.sorted().getOrElse(offsets.size / 2) { 0 }
        }

    /**
     * The frames of the window [fromNs] to [toNs], on the sensor's clock, as the web capture cuts them
     * (`cut` of packages/capture/src/cut.ts): from the last keyframe at or before its start to the last frame
     * at or before its end, or from the first keyframe held when the start is older than that.
     */
    fun cut(fromNs: Long, toNs: Long): Cut<F> {
        synchronized(lock) {
            if (toNs < fromNs) throw CutRefused("the window ends before it begins")
            var best: Take<F>? = null
            var bestNs = -1L
            for (take in takes) {
                val first = take.samples.firstOrNull()?.timestampNs ?: continue
                val last = take.samples.last { it.timestampNs != null }.timestampNs!!
                val shared = minOf(last, toNs) - maxOf(first, fromNs)
                if (shared >= 0 && shared >= bestNs) {
                    best = take
                    bestNs = shared
                }
            }
            val take = best ?: throw CutRefused(whyNone(toNs))
            val samples = take.samples.filter { it.timestampNs != null }
            val last = samples.indexOfLast { it.timestampNs!! <= toNs }
            val truncated = fromNs < samples.first().timestampNs!!
            var first = if (truncated) 0 else samples.indexOfLast { it.timestampNs!! <= fromNs }
            // A recording begins at a keyframe, and only whole files of frames, each begun at one, are forgotten.
            while (!samples[first].key) first -= 1
            val chosen = samples.subList(first, last + 1).toList()
            val parts = chosen.map { it.part }.distinct()
            parts.forEach { it.cuts += 1 }
            return Cut(
                take.format,
                chosen,
                truncated,
                if (truncated) chosen.first().timestampNs!! - fromNs else 0L,
                samples.last().timestampNs!! - samples.first().timestampNs!!,
                parts,
            )
        }
    }

    private fun whyNone(toNs: Long): String {
        val oldest = takes.firstOrNull()?.samples?.firstOrNull()?.timestampNs
        return when {
            oldest == null -> "the phone was not recording"
            toNs < oldest -> "the window is older than the phone's buffer"
            else -> "the phone was not recording during the window"
        }
    }

    /** The bytes of a frame of a cut not yet released. */
    fun read(sample: RingSample): ByteArray {
        val data = ByteArray(sample.size)
        synchronized(lock) {
            sample.part.out.seek(sample.offset)
            sample.part.out.readFully(data)
        }
        return data
    }

    /** The cut was read: its files may go when their time comes. */
    fun release(cut: Cut<F>) =
        synchronized(lock) {
            for (part in cut.parts) {
                part.cuts -= 1
                if (part.dropped && part.cuts == 0) delete(part)
            }
        }

    /** Forgets everything but what a cut still reads. */
    fun clear() =
        synchronized(lock) {
            takes.flatMap { it.samples }.map { it.part }.distinct().forEach(::drop)
            part?.let(::drop)
            part = null
            takes.clear()
        }

    /** Forgets the files whose frames are all older than [ptsUs]. */
    private fun forgetBefore(ptsUs: Long) {
        for (take in takes) {
            while (true) {
                val oldest = take.samples.firstOrNull()?.part ?: break
                val next = take.samples.firstOrNull { it.part !== oldest }
                // The part ends where the next one begins, or with its recording.
                val endUs = next?.ptsUs ?: if (take.ended) take.samples.last().ptsUs else break
                if (endUs > ptsUs) break
                while (take.samples.firstOrNull()?.part === oldest) take.samples.removeFirst()
                drop(oldest)
            }
        }
        takes.removeAll { it.ended && it.samples.isEmpty() }
    }

    private fun drop(part: Part) {
        if (part.dropped) return
        part.dropped = true
        if (part.cuts == 0) delete(part)
    }

    private fun delete(part: Part) {
        runCatching { part.out.close() }
        part.file.delete()
    }

    private companion object {
        /** A solve longer than this with its scramble's margin loses its start. */
        const val KEEP_NS = 180_000_000_000L
        const val PART_NS = 10_000_000_000L
        const val OFFSET_FRAMES = 500
    }
}
