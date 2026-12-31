package io.github.shermam.cubetrace.camera.core.rig

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.CRC32
import kotlin.concurrent.thread

class FileSenderTest {
    @get:Rule val folder = TemporaryFolder()

    private val bytes = ByteArray(300_000) { (it * 7919 shr 3).toByte() }
    private val description = FileDescription("phone-rear.solve.mp4", "mp4", 17, "solve")
    private lateinit var file: File
    private val channel = FakeChannel()
    private lateinit var sender: FileSender

    @Before
    fun aFileToSend() {
        file = folder.newFile().apply { writeBytes(bytes) }
        sender = FileSender(channel)
    }

    /**
     * The host's side as `FileReceiver` has it: it holds [held] already, and finds the checksum of its first
     * [spoiled] passes wrong.
     */
    private fun receive(held: Int = 0, spoiled: Int = 0): ByteArrayOutputStream {
        val got = ByteArrayOutputStream().apply { write(bytes, 0, held) }
        var left = spoiled
        channel.onSend = { message ->
            when {
                message is FileChunk -> {
                    assertEquals(got.size().toLong(), message.offset)
                    got.write(message.bytes)
                }
                message !is Control -> Unit
                message.type == "file-begin" ->
                    sender.onMessage(host("file-resume", "id" to message.long("id"), "offset" to got.size()))
                message.type == "file-done" -> {
                    val crc = CRC32().apply { update(got.toByteArray()) }.value
                    if (left-- > 0) {
                        got.reset()
                        sender.onMessage(host("file-resume", "id" to message.long("id"), "offset" to 0))
                    } else {
                        assertEquals(crc, message.long("crc32"))
                        sender.onMessage(host("file-ack", "id" to message.long("id"), "offset" to got.size(), "done" to true))
                    }
                }
            }
        }
        return got
    }

    @Test
    fun aFileInChunksWithItsChecksum() {
        val got = receive()
        val sent = sender.send(file, description)
        assertArrayEquals(bytes, got.toByteArray())
        assertEquals(Sent(300_000, 0, 0, CRC32().apply { update(bytes) }.value), sent)
        assertEquals(listOf(65_536, 65_536, 65_536, 65_536, 37_856), channel.chunks.map { it.bytes.size })
        val begin = channel.of("file-begin").single()
        assertEquals(
            mapOf(
                "id" to 1L,
                "name" to "phone-rear.solve.mp4",
                "bytes" to 300_000L,
                "kind" to "mp4",
                "attempt" to 17L,
                "segment" to "solve",
            ),
            begin.fields,
        )
        // The next file has a number of its own.
        sender.send(file, description).also { assertEquals(2L, channel.of("file-begin").last().long("id")) }
    }

    @Test
    fun smallChunksForAChannelOfSmallMessages() {
        assertEquals(16_384, FileSender(FakeChannel(maxMessageSize = 65_536)).chunkBytes)
        assertEquals(65_536, FileSender(FakeChannel(maxMessageSize = null)).chunkBytes)
    }

    @Test
    fun onFromWhereTheHostIs() {
        val got = receive(held = 100_001)
        val sent = sender.send(file, description)
        assertArrayEquals(bytes, got.toByteArray())
        assertEquals(100_001L, sent.resumedFrom)
        assertEquals(100_001L, channel.chunks.first().offset)
        assertEquals("the checksum is the whole file's", CRC32().apply { update(bytes) }.value, sent.crc32)
    }

    @Test
    fun twiceAgainAfterAWrongChecksumAndThenGivenUp() {
        val got = receive(spoiled = 2)
        assertEquals(2, sender.send(file, description).retries)
        assertArrayEquals(bytes, got.toByteArray())

        receive(spoiled = 3)
        val error = assertThrows(TransferError::class.java) { sender.send(file, description) }
        assertEquals(TransferError.Reason.CHECKSUM, error.reason)
        assertEquals(2L, channel.of("file-abort").single().long("id"))
    }

    @Test
    fun aRefusalEndsIt() {
        channel.onSend = {
            if (it is Control && it.type == "file-begin") {
                // An answer to another file is none to this one.
                sender.onMessage(host("file-resume", "id" to 99, "offset" to 0))
                sender.onMessage(host("file-abort", "id" to it.long("id"), "reason" to "no room"))
            }
        }
        val error = assertThrows(TransferError::class.java) { sender.send(file, description) }
        assertEquals(TransferError.Reason.ABORTED, error.reason)
        assertTrue(channel.chunks.isEmpty())
    }

    @Test
    fun aFileTheHostHasWholeIsNotSent() {
        channel.onSend = {
            if (it is Control && it.type == "file-begin") {
                sender.onMessage(host("file-ack", "id" to it.long("id"), "offset" to 300_000, "done" to true))
            }
        }
        assertEquals(300_000L, sender.send(file, description).resumedFrom)
        assertTrue(channel.chunks.isEmpty())
    }

    @Test(timeout = 10_000)
    fun noMoreIsQueuedThanTheChannelHasRoomFor() {
        val got = receive()
        val receiving = channel.onSend
        channel.onSend = {
            receiving(it)
            // Nothing leaves the channel until the thread below lets it.
            if (it is FileChunk) channel.bufferedAmount += FileSender.BUFFERED_AMOUNT_LOW_THRESHOLD + 1
        }
        val sending = thread { sender.send(file, description) }
        for (chunk in 1..5) {
            while (channel.chunks.size < chunk) Thread.sleep(1)
            Thread.sleep(20)
            assertEquals(chunk, channel.chunks.size)
            channel.bufferedAmount = 0
            sender.onRoom()
        }
        sending.join()
        assertArrayEquals(bytes, got.toByteArray())
    }

    @Test(timeout = 10_000)
    fun theConnectionsEndWakesASenderThatWaits() {
        var error: Throwable? = null
        // Nobody answers the begin.
        val sending = thread { error = runCatching { sender.send(file, description) }.exceptionOrNull() }
        while (channel.of("file-begin").isEmpty()) Thread.sleep(1)
        sender.onClosed("the Wi-Fi dropped")
        sending.join()
        assertEquals(TransferError.Reason.CLOSED, (error as TransferError).reason)
        val later = assertThrows(TransferError::class.java) { sender.send(file, description) }
        assertEquals(TransferError.Reason.CLOSED, later.reason)
    }
}
