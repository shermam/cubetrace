package io.github.shermam.cubetrace.camera.core.rig

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.File
import java.util.zip.CRC32

/** The protocol against the examples it shares with the web app: packages/rtc/fixtures (`npm run fixtures`). */
class FixturesTest {
    private fun fixture(name: String) = Json.readObject(File(System.getProperty("rtc.fixtures"), name).readText())

    private fun bytes(hex: String) = ByteArray(hex.length / 2) { hex.substring(2 * it, 2 * it + 2).toInt(16).toByte() }

    private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }

    private fun frame(example: Map<*, *>): Frame {
        val frame = example["frame"] as Map<*, *>
        return (frame["text"] as String?)?.let { Frame.Text(it) } ?: Frame.Binary(bytes(frame["hex"] as String))
    }

    /** Numbers as doubles, whatever they were parsed into, for a comparison of values. */
    private fun plain(value: Any?): Any? =
        when (value) {
            is Number -> value.toDouble()
            is Map<*, *> -> value.mapValues { plain(it.value) }
            is List<*> -> value.map(::plain)
            else -> value
        }

    private fun json(message: Message): Any? =
        plain(
            when (message) {
                is Control -> mapOf("type" to message.type) + message.fields
                is FileChunk ->
                    mapOf(
                        "type" to "file-chunk",
                        "id" to message.id,
                        "offset" to message.offset,
                        "bytes" to mapOf("hex" to hex(message.bytes)),
                    )
                is Thumbnail ->
                    mapOf(
                        "type" to "thumbnail",
                        "remoteMs" to message.remoteMs,
                        "width" to message.width,
                        "height" to message.height,
                        "jpeg" to mapOf("hex" to hex(message.jpeg)),
                    )
            },
        )

    private fun examples(name: String) = (fixture("messages.json")[name] as List<*>).map { it as Map<*, *> }

    @Test
    fun everyMessageBothWays() {
        assertEquals(Protocol.VERSION, fixture("messages.json")["version"])
        val types = HashSet<String>()
        for (example in examples("messages")) {
            val expected = plain(example["message"])
            val decoded = Protocol.decode(frame(example))
            assertEquals(expected, json(decoded))
            types += (expected as Map<*, *>)["type"] as String
            when (val encoded = Protocol.encode(decoded)) {
                is Frame.Binary -> assertEquals((example["frame"] as Map<*, *>)["hex"], hex(encoded.bytes))
                // The order of the fields and the digits of a number are the writer's own.
                is Frame.Text -> assertEquals(expected, plain(Json.readObject(encoded.text)))
            }
        }
        assertEquals(Protocol.types + setOf("file-chunk", "thumbnail"), types)
    }

    @Test
    fun whatAnotherBuildSends() {
        for (example in examples("tolerated")) {
            assertEquals(example["what"] as String, plain(example["message"]), json(Protocol.decode(frame(example))))
        }
    }

    @Test
    fun whatIsNoMessage() {
        for (example in examples("refused")) {
            assertThrows(example["what"] as String, ProtocolError::class.java) { Protocol.decode(frame(example)) }
        }
    }

    @Test
    fun theTransfersNumbersHeadersAndChecksums() {
        val transfer = fixture("transfer.json")
        fun number(name: String) = (transfer[name] as Number).toLong()
        assertEquals(number("chunkBytes"), FileSender.CHUNK_BYTES.toLong())
        assertEquals(number("smallChunkBytes"), FileSender.SMALL_CHUNK_BYTES.toLong())
        assertEquals(number("bufferedAmountLowThreshold"), FileSender.BUFFERED_AMOUNT_LOW_THRESHOLD)
        assertEquals(number("maxChecksumRetries"), FileSender.MAX_CHECKSUM_RETRIES.toLong())
        assertEquals(number("maxMotionFrames"), Protocol.MAX_MOTION_FRAMES.toLong())
        assertEquals(number("maxClipMotionFrames"), Protocol.MAX_CLIP_MOTION_FRAMES.toLong())
        for (chunk in transfer["chunks"] as List<*>) {
            chunk as Map<*, *>
            val id = (chunk["id"] as Number).toLong()
            val offset = (chunk["offset"] as Number).toLong()
            val bytes = bytes(chunk["bytes"] as String)
            val encoded = Protocol.encode(FileChunk(id, offset, bytes)) as Frame.Binary
            assertEquals(chunk["frame"], hex(encoded.bytes))
            val decoded = Protocol.decode(encoded) as FileChunk
            assertEquals(id, decoded.id)
            assertEquals(offset, decoded.offset)
            assertArrayEquals(bytes, decoded.bytes)
        }
        for (vector in transfer["crc32"] as List<*>) {
            vector as Map<*, *>
            val crc = CRC32()
            val piece = bytes(vector["hex"] as String)
            repeat((vector["repeat"] as Number?)?.toInt() ?: 1) { crc.update(piece) }
            assertEquals((vector["crc32"] as Number).toLong(), crc.value)
        }
    }

    @Test
    fun whatAPersonTypesOrScans() {
        val pairing = fixture("pairing.json")
        assertEquals((pairing["ttlMs"] as Number).toLong(), Pairing.TTL_MS)
        for (example in pairing["inputs"] as List<*>) {
            example as Map<*, *>
            val text = example["text"] as String
            assertEquals(text, example["token"], Pairing.normalizeToken(text))
            val input = Pairing.parse(text)
            assertEquals(text, example["input"], input?.let { mapOf("sessionId" to it.sessionId, "token" to it.token) })
            assertEquals(text, example["hash"], input?.let { Pairing.hash(it.token) })
        }
    }

    @Test
    fun aPairingIsTakenInItsTimeAndWithItsTokenAlone() {
        val hash = Pairing.hash("7R2KQ9WX")
        val pairing = Pairing.of(mapOf("pairing" to mapOf("tokenHash" to hash, "expiresMs" to 1_000L)))
        assertEquals(null, Pairing.refusal(pairing, hash, 999))
        assertEquals(Pairing.Refusal.EXPIRED, Pairing.refusal(pairing, hash, 1_000))
        assertEquals(Pairing.Refusal.WRONG_TOKEN, Pairing.refusal(pairing, Pairing.hash("7R2KQ9WY"), 0))
        assertEquals(Pairing.Refusal.NO_PAIRING, Pairing.refusal(Pairing.of(mapOf("pairing" to null)), hash, 0))
    }

    @Test
    fun aPingIsAnsweredWithItsOwnTimeAndThePhonesTwo() {
        val answer = pong(host("ping", "t1" to 1_790_000_000_123.5), 5_000.25) { 5_000.75 }
        assertEquals(mapOf("t1" to 1_790_000_000_123.5, "t2" to 5_000.25, "t3" to 5_000.75), answer.fields)
        val wire = (Protocol.encode(answer) as Frame.Text).text
        assertEquals(1_790_000_000_123.5, (Json.readObject(wire)["t1"] as Number).toDouble(), 0.0)
    }

    @Test
    fun nothingTheHostWouldRefuseIsEverSent() {
        assertThrows(ProtocolError::class.java) { Protocol.control("state", "recording" to true) }
        assertThrows(ProtocolError::class.java) { Protocol.control("leave", "reason" to "x".repeat(1001)) }
    }
}
