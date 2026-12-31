package io.github.shermam.cubetrace.camera.core.rig

import java.io.EOFException
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.channels.FileChannel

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
 * their times from another; the cuts are read by a third. **No thread touches the storage under the ring's lock**,
 * which guards the index alone: the thread that gives the frames their times holds the recorder's lock
 * meanwhile, which the encoder's callback and the camera's wait for, so that a write that waited for the
 * storage would stop the encoder, and then the camera, for as long.
 */
class SampleRing<F : Any>(
    private val folder: File,
    private val keepNs: Long = KEEP_NS,
    private val partNs: Long = PART_NS,
    /** Opens a file of the ring, and writes a frame's bytes at that place of one; the tests have their own. */
    private val open: (File) -> FileChannel = ::openFile,
    private val write: (FileChannel, ByteBuffer, Long) -> Unit = ::writeFully,
) {
    /** A file of frames, begun at a keyframe. */
    internal class Part(val file: File, val channel: FileChannel, val firstPtsUs: Long) {
        /** The appending thread's. */
        var size = 0L

        /** The cuts that read it, and the write under way: it is not deleted before they are through. */
        var users = 0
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
        val now = if (key) format() else null
        val take: Take<F>
        var into: Part?
        synchronized(lock) {
            var going = takes.lastOrNull()?.takeUnless { it.ended }
            if (now != null && going != null && going.format != now) {
                going.ended = true
                going = null
            }
            take = going ?: Take(now ?: return null)
            into = part?.takeUnless { going == null || (key && (ptsUs - it.firstPtsUs) * 1000 >= partNs) }
            into?.let { it.users += 1 }
        }
        val target =
            into ?: newPart(ptsUs).also {
                it.users = 1
                deleting { gone ->
                    part = it
                    forgetBefore(ptsUs - keepNs / 1000, gone)
                }
            }
        try {
            write(target.channel, ByteBuffer.wrap(data), target.size)
            val sample = RingSample(ptsUs, key, data.size, outputNs, target, target.size)
            target.size += data.size
            synchronized(lock) {
                // Unless the ring was cleared meanwhile.
                if (!target.dropped) {
                    if (takes.lastOrNull() !== take) takes += take
                    take.samples += sample
                }
            }
            return sample
        } finally {
            deleting { gone -> leave(target, gone) }
        }
    }

    private fun newPart(firstPtsUs: Long): Part {
        val file = File(folder, "ring-${(made++).toString().padStart(6, '0')}.bin")
        return Part(file, open(file), firstPtsUs)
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
            parts.forEach { it.users += 1 }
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
        val data = ByteBuffer.allocate(sample.size)
        while (data.hasRemaining()) {
            if (sample.part.channel.read(data, sample.offset + data.position()) < 0) throw EOFException()
        }
        return data.array()
    }

    /** The cut was read: its files may go when their time comes. */
    fun release(cut: Cut<F>) = deleting { gone -> cut.parts.forEach { leave(it, gone) } }

    /** Forgets everything but what a cut still reads. */
    fun clear() =
        deleting { gone ->
            takes.flatMap { it.samples }.map { it.part }.distinct().forEach { drop(it, gone) }
            part?.let { drop(it, gone) }
            part = null
            // An append that is opening a file still has its take, and puts it back with the frame it writes.
            takes.forEach { it.samples.clear() }
            takes.clear()
        }

    /** Runs [task] under the lock, and deletes after it, without the lock, the files it says are gone. */
    private fun deleting(task: (gone: MutableList<Part>) -> Unit) {
        val gone = ArrayList<Part>()
        synchronized(lock) { task(gone) }
        for (part in gone) {
            runCatching { part.channel.close() }
            part.file.delete()
        }
    }

    /** Forgets the files whose frames are all older than [ptsUs]. */
    private fun forgetBefore(ptsUs: Long, gone: MutableList<Part>) {
        for (take in takes) {
            while (true) {
                val oldest = take.samples.firstOrNull()?.part ?: break
                val next = take.samples.firstOrNull { it.part !== oldest }
                // The part ends where the next one begins, or with its recording.
                val endUs = next?.ptsUs ?: if (take.ended) take.samples.last().ptsUs else break
                if (endUs > ptsUs) break
                while (take.samples.firstOrNull()?.part === oldest) take.samples.removeFirst()
                drop(oldest, gone)
            }
        }
        takes.removeAll { it.ended && it.samples.isEmpty() }
    }

    private fun drop(part: Part, gone: MutableList<Part>) {
        if (part.dropped) return
        part.dropped = true
        if (part.users == 0) gone += part
    }

    private fun leave(part: Part, gone: MutableList<Part>) {
        part.users -= 1
        if (part.dropped && part.users == 0) gone += part
    }

    private companion object {
        /** A solve longer than this with its scramble's margin loses its start. */
        const val KEEP_NS = 180_000_000_000L
        const val PART_NS = 10_000_000_000L
        const val OFFSET_FRAMES = 500

        fun openFile(file: File): FileChannel = RandomAccessFile(file, "rw").channel

        fun writeFully(channel: FileChannel, data: ByteBuffer, at: Long) {
            val start = at - data.position()
            while (data.hasRemaining()) channel.write(data, start + data.position())
        }
    }
}
