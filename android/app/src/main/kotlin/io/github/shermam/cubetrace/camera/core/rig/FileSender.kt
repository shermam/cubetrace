package io.github.shermam.cubetrace.camera.core.rig

import java.io.File
import java.io.RandomAccessFile
import java.util.zip.CRC32

/** The connection's channel, as what sends over it sees it. Its members are safe on any thread. */
interface Channel {
    val open: Boolean

    /** Bytes given to the channel and not yet sent. */
    val bufferedAmount: Long

    /** The most bytes of one frame; null when unknown. */
    val maxMessageSize: Long?

    /** Queues a message; false when the channel is not open. */
    fun send(message: Message): Boolean
}

/** What a file is, as `file-begin` says it. */
class FileDescription(val name: String, val kind: String, val attempt: Long, val segment: String)

/** How a file reached the other side. */
data class Sent(val bytes: Long, val resumedFrom: Long, val retries: Int, val crc32: Long)

/** Why a file did not: the connection [CLOSED], the host refused it, or refused its checksum too often. */
class TransferError(val reason: Reason, message: String) : Exception(message) {
    enum class Reason { CLOSED, ABORTED, CHECKSUM }
}

/**
 * Sends files over one connection, one at a time, as `FileSender` of packages/rtc/src/transfer.ts: chunks
 * only while the channel has no more than the threshold queued, from the offset the host asks for, with the
 * CRC-32 of the whole file at the end; a file whose checksum the host refuses goes again, twice at most.
 *
 * [send] blocks the thread that calls it; [onMessage], [onRoom] and [onClosed] come from another.
 */
class FileSender(private val channel: Channel) {
    private val lock = Object()
    private val answers = ArrayDeque<Control>()
    private var id = 0L
    private var closed: String? = null
    private var rooms = 0L

    val chunkBytes: Int = channel.maxMessageSize.let { if (it != null && it < CHUNK_BYTES + 64) SMALL_CHUNK_BYTES else CHUNK_BYTES }

    /** The host's `file-resume`, `file-ack` and `file-abort`; anything else is ignored. */
    fun onMessage(message: Control) {
        synchronized(lock) {
            val answer = message.type == "file-resume" || message.type == "file-abort" ||
                (message.type == "file-ack" && message.flag("done"))
            if (answer && message.long("id") == id) {
                answers += message
                lock.notifyAll()
            }
        }
    }

    /** The channel's queue got shorter. */
    fun onRoom() =
        synchronized(lock) {
            rooms += 1
            lock.notifyAll()
        }

    /** The connection ended: a [send] under way, and every later one, fails. */
    fun onClosed(reason: String) =
        synchronized(lock) {
            if (closed == null) closed = reason
            lock.notifyAll()
        }

    /** Sends [file]; returns once the host has all of it and its checksum matched. */
    fun send(file: File, description: FileDescription): Sent {
        val name = description.name
        val bytes = file.length()
        val id =
            synchronized(lock) {
                answers.clear()
                ++id
            }
        say(
            Protocol.control(
                "file-begin",
                "id" to id,
                "name" to name,
                "bytes" to bytes,
                "kind" to description.kind,
                "attempt" to description.attempt,
                "segment" to description.segment,
            ),
        )
        val first = answer(name)
        // The host had the whole file already.
        if (first.type == "file-ack") return Sent(bytes, bytes, 0, 0)
        val resumedFrom = minOf(first.long("offset"), bytes)
        var offset = resumedFrom
        var retries = 0
        RandomAccessFile(file, "r").use { from ->
            while (true) {
                val crc32 = pass(from, id, offset, bytes)
                say(Protocol.control("file-done", "id" to id, "crc32" to crc32))
                val outcome = answer(name)
                if (outcome.type == "file-ack") return Sent(bytes, resumedFrom, retries, crc32)
                retries += 1
                if (retries > MAX_CHECKSUM_RETRIES) {
                    val why = "the checksum did not match $retries times"
                    channel.send(Protocol.control("file-abort", "id" to id, "reason" to why))
                    throw TransferError(TransferError.Reason.CHECKSUM, "$name was given up: $why.")
                }
                offset = minOf(outcome.long("offset"), bytes)
            }
        }
    }

    /** One pass over the file: the chunks from [offset] on, and the checksum of all of it. */
    private fun pass(from: RandomAccessFile, id: Long, offset: Long, bytes: Long): Long {
        val crc = CRC32()
        val buffer = ByteArray(chunkBytes)
        var at = 0L
        from.seek(0)
        while (at < bytes) {
            // What the host holds is read again, for the checksum covers the whole file.
            val end = if (at < offset) offset else bytes
            val size = minOf(chunkBytes.toLong(), end - at).toInt()
            from.readFully(buffer, 0, size)
            crc.update(buffer, 0, size)
            if (at >= offset) {
                waitForRoom()
                say(FileChunk(id, at, buffer.copyOf(size)))
            } else {
                failIfClosed()
            }
            at += size
        }
        return crc.value
    }

    private fun say(message: Message) {
        failIfClosed()
        if (!channel.send(message)) throw TransferError(TransferError.Reason.CLOSED, "The connection is not open.")
    }

    private fun waitForRoom() {
        while (true) {
            failIfClosed()
            val seen = synchronized(lock) { rooms }
            // Not under the lock: the channel may answer on the thread that is calling onRoom.
            if (channel.bufferedAmount <= BUFFERED_AMOUNT_LOW_THRESHOLD) return
            synchronized(lock) { if (rooms == seen && closed == null) lock.wait(ROOM_CHECK_MS) }
        }
    }

    private fun answer(name: String): Control {
        synchronized(lock) {
            while (answers.isEmpty() && closed == null) lock.wait()
            val answer = answers.removeFirstOrNull()
            if (answer != null) {
                if (answer.type == "file-abort") {
                    throw TransferError(TransferError.Reason.ABORTED, "The host refused $name: ${answer.text("reason")}")
                }
                return answer
            }
        }
        failIfClosed()
        error("No answer and no end.")
    }

    private fun failIfClosed() {
        val reason = synchronized(lock) { closed } ?: return
        throw TransferError(TransferError.Reason.CLOSED, "The connection closed: $reason")
    }

    companion object {
        const val CHUNK_BYTES = 64 * 1024
        const val SMALL_CHUNK_BYTES = 16 * 1024
        const val BUFFERED_AMOUNT_LOW_THRESHOLD = 256 * 1024L
        const val MAX_CHECKSUM_RETRIES = 2
        private const val ROOM_CHECK_MS = 50L
    }
}
