package io.github.shermam.cubetrace.camera.core.rig

import org.json.JSONException
import java.nio.ByteBuffer
import kotlin.math.floor

/** What a frame that is not a message of the protocol is answered with, here and never to the other side. */
class ProtocolError(message: String) : Exception(message)

/** A frame of the data channel: text for a control message, bytes for a file's chunk or a thumbnail. */
sealed interface Frame {
    class Text(val text: String) : Frame

    class Binary(val bytes: ByteArray) : Frame
}

/** A message of the data channel (docs/RTC.md §1). */
sealed interface Message

/**
 * A control message: its [type] and its [fields], checked against the protocol's own shape of that type,
 * so that a reader here takes them without a check. Whole numbers are `Long`, other numbers `Double`.
 */
class Control internal constructor(val type: String, val fields: Map<String, Any?>) : Message {
    fun text(name: String) = fields[name] as String

    fun number(name: String) = fields[name] as Double

    fun long(name: String) = fields[name] as Long

    fun flag(name: String) = fields[name] as Boolean

    @Suppress("UNCHECKED_CAST")
    fun map(name: String) = fields[name] as Map<String, Any?>

    override fun equals(other: Any?) = other is Control && other.type == type && other.fields == fields

    override fun hashCode() = 31 * type.hashCode() + fields.hashCode()

    override fun toString() = "$type $fields"
}

/** A piece of the file [id], its bytes from [offset]. */
class FileChunk(val id: Long, val offset: Long, val bytes: ByteArray) : Message

/** A small JPEG of the camera's picture, taken at [remoteMs] on the phone's clock. */
class Thumbnail(val remoteMs: Double, val width: Int, val height: Int, val jpeg: ByteArray) : Message

/**
 * The protocol of the data channel, version 1, as packages/rtc/src/protocol.ts has it: the messages of
 * both sides, encoded and decoded, with the checks of that file. The two are held to the same fixtures
 * (packages/rtc/fixtures/messages.json).
 */
object Protocol {
    const val VERSION = 1
    const val CHUNK_HEADER_BYTES = 13
    const val THUMBNAIL_HEADER_BYTES = 13

    /** The most frames of one `sync-motion`, and of a clip's `motion` in `cut-done`. */
    const val MAX_MOTION_FRAMES = 240
    const val MAX_CLIP_MOTION_FRAMES = 3600
    const val MAX_CONTROLS_MESSAGE = 500
    const val MAX_TEXT = 1000
    const val MAX_DEVICE_MODEL = 100

    /** The most capture modes a camera lists, and the most characters of a mode's id. */
    const val MAX_CAPTURE_MODES = 8
    const val MAX_CAPTURE_MODE_ID = 32

    private const val CHUNK_FRAME: Byte = 0x01
    private const val THUMBNAIL_FRAME: Byte = 0x02

    /** A control message of these fields; throws a [ProtocolError] on what the other side would refuse. */
    fun control(type: String, vararg fields: Pair<String, Any?>): Control = check(type, mapOf(*fields))

    fun encode(message: Message): Frame =
        when (message) {
            is Control -> Frame.Text(Json.write(linkedMapOf<String, Any?>("type" to message.type) + message.fields))
            is FileChunk ->
                Frame.Binary(
                    ByteBuffer.allocate(CHUNK_HEADER_BYTES + message.bytes.size)
                        .put(CHUNK_FRAME)
                        .putInt(message.id.toInt())
                        .putLong(message.offset)
                        .put(message.bytes)
                        .array(),
                )
            is Thumbnail ->
                Frame.Binary(
                    ByteBuffer.allocate(THUMBNAIL_HEADER_BYTES + message.jpeg.size)
                        .put(THUMBNAIL_FRAME)
                        .putDouble(message.remoteMs)
                        .putShort(message.width.toShort())
                        .putShort(message.height.toShort())
                        .put(message.jpeg)
                        .array(),
                )
        }

    fun decode(frame: Frame): Message =
        when (frame) {
            is Frame.Text -> decodeText(frame.text)
            is Frame.Binary -> decodeBinary(frame.bytes)
        }

    private fun decodeBinary(bytes: ByteArray): Message {
        if (bytes.isEmpty()) refuse("An empty binary frame.")
        val buffer = ByteBuffer.wrap(bytes)
        when (val kind = buffer.get()) {
            CHUNK_FRAME -> {
                if (bytes.size < CHUNK_HEADER_BYTES) refuse("A chunk frame of ${bytes.size} bytes: too short.")
                val id = buffer.int.toLong() and 0xffffffffL
                return FileChunk(id, buffer.long, bytes.copyOfRange(CHUNK_HEADER_BYTES, bytes.size))
            }
            THUMBNAIL_FRAME -> {
                if (bytes.size < THUMBNAIL_HEADER_BYTES) refuse("A thumbnail frame of ${bytes.size} bytes: too short.")
                val remoteMs = buffer.double
                if (!remoteMs.isFinite()) refuse("A thumbnail frame whose time is not finite.")
                val width = buffer.short.toInt() and 0xffff
                val height = buffer.short.toInt() and 0xffff
                return Thumbnail(remoteMs, width, height, bytes.copyOfRange(THUMBNAIL_HEADER_BYTES, bytes.size))
            }
            else -> refuse("A binary frame of an unknown kind, $kind.")
        }
    }

    private fun decodeText(text: String): Control {
        val json =
            try {
                Json.readObject(text)
            } catch (_: JSONException) {
                refuse("A text frame that is not a JSON object.")
            }
        val type = json["type"]
        if (type == "file-chunk" || type == "thumbnail") refuse("A $type message as text: it goes as a binary frame.")
        return check(type as? String ?: refuse("A message of an unknown type, $type."), json)
    }

    private fun check(type: String, fields: Map<String, Any?>): Control {
        if (type == "set-controls") {
            if (fields["reset"] == true) return Control(type, mapOf("reset" to true))
            val values = controlValues.read(fields.getOrDefault("values", Absent), "values")
            if ((values as Map<*, *>).isEmpty()) refuse("values must hold one control or more, got none.")
            return Control(type, mapOf("values" to values))
        }
        val shape = SHAPES[type] ?: refuse("A message of an unknown type, $type.")
        @Suppress("UNCHECKED_CAST")
        return Control(type, shape.read(fields, type) as Map<String, Any?>)
    }

    // ---- The shapes ----

    /** Reads a field, [Absent] when the object has none of that name; throws on what it does not take. */
    private fun interface Shape {
        fun read(value: Any?, key: String): Any?
    }

    private object Absent {
        override fun toString() = "nothing"
    }

    private fun refuse(why: String): Nothing = throw ProtocolError(why)

    private fun wrong(key: String, must: String, value: Any?): Nothing =
        refuse("$key must be $must, got ${value.toString().take(40)}.")

    private fun number(min: Double = Double.NEGATIVE_INFINITY, max: Double = Double.POSITIVE_INFINITY) =
        Shape { value, key ->
            val number = (value as? Number)?.toDouble()
            if (number == null || !number.isFinite() || number < min || number > max) wrong(key, "a number ≥ $min", value)
            number
        }

    /** The largest whole number that a JavaScript number holds with all its neighbours. */
    private const val MAX_SAFE = 9_007_199_254_740_991L

    private fun whole(min: Long, max: Long = MAX_SAFE) =
        Shape { value, key ->
            val number = (value as? Number)?.toDouble()
            if (number == null || number != floor(number) || number < min || number > max) {
                wrong(key, "an integer ≥ $min", value)
            }
            number.toLong()
        }

    private val flag = Shape { value, key -> value as? Boolean ?: wrong(key, "true or false", value) }

    private fun text(max: Int = MAX_TEXT) =
        Shape { value, key ->
            if (value !is String || value.length > max) wrong(key, "a string of at most $max characters", value)
            value
        }

    private fun matching(regex: Regex, what: String, max: Int = Int.MAX_VALUE) =
        Shape { value, key ->
            if (value !is String || value.length > max || !regex.matches(value)) wrong(key, what, value)
            value
        }

    private fun oneOf(vararg values: String) =
        Shape { value, key ->
            if (value !in values) wrong(key, "one of ${values.joinToString()}", value)
            value
        }

    /** A field that may be null or not there, null in both cases. */
    private fun nullable(shape: Shape) =
        Shape { value, key -> if (value == null || value === Absent) null else shape.read(value, key) }

    private fun list(shape: Shape, max: Int = Int.MAX_VALUE) =
        Shape { value, key ->
            if (value !is List<*>) wrong(key, "an array", value)
            if (value.size > max) refuse("$key must hold at most $max, got ${value.size}.")
            value.map { shape.read(it, "an item of $key") }
        }

    /** An object of these fields; those of other names are of a later build, and left out. */
    private fun fields(vararg shapes: Pair<String, Shape>) =
        Shape { value, key ->
            if (value !is Map<*, *>) wrong(key, "an object", value)
            shapes.associate { (name, shape) ->
                name to shape.read(if (value.containsKey(name)) value[name] else Absent, name)
            }
        }

    private val anyObject = Shape { value, key -> value as? Map<*, *> ?: wrong(key, "an object", value) }

    private val time = number()
    private val atLeastZero = number(0.0)
    private val count = whole(0)
    private val attempt = whole(1)
    private val segment = oneOf("scramble", "solve")
    private val fileKind = oneOf("mp4", "frames")
    private val rectangle = fields("x" to count, "y" to count, "w" to whole(1), "h" to whole(1))

    /** A camera's label, the first name of its clips' files. */
    private val label =
        matching(Regex("[a-z0-9]+(-[a-z0-9]+)*"), "a camera label", max = 100)
    private val fileName =
        Shape { value, key ->
            if (value !is String || !FILE_NAME.matches(value) || ".." in value) wrong(key, "a file name without a path", value)
            value
        }
    private val FILE_NAME = Regex("[A-Za-z0-9][A-Za-z0-9._-]{0,254}")

    private val device =
        fields(
            "label" to text(),
            "platform" to text(),
            "id" to nullable(matching(Regex("[0-9A-Za-z-]{8,64}"), "an installation id")),
            "model" to nullable({ value, key -> (text(MAX_DEVICE_MODEL).read(value, key) as String).ifEmpty { null } }),
        )

    /** A camera as an entry of `cameras` in session.json has it (`parseCameraInfo` of packages/core). */
    private val camera =
        Shape { value, key ->
            val microphone =
                fields(
                    "label" to text(),
                    "processing" to oneOf("raw", "voice"),
                    "echoCancellation" to nullable(flag),
                    "noiseSuppression" to nullable(flag),
                    "autoGainControl" to nullable(flag),
                    "voiceIsolation" to nullable(flag),
                    "sampleRate" to nullable(atLeastZero),
                    "channelCount" to nullable(whole(1)),
                )
            val remote = fields("label" to text(), "platform" to text(), "model" to nullable(text()))
            val read =
                fields(
                    "label" to label,
                    "local" to flag,
                    "facing" to oneOf("user", "environment", "unknown"),
                    "deviceLabel" to text(),
                    "settings" to anyObject,
                    "capabilities" to anyObject,
                    "constraints" to anyObject,
                    "crop" to nullable(rectangle),
                    "mode" to oneOf("full", "crop"),
                    "microphone" to nullable(microphone),
                    "remote" to nullable(remote),
                ).read(value, key) as Map<*, *>
            if ((read["local"] == true) != (read["remote"] == null)) {
                refuse("hello.camera is not a camera: remote is there exactly when it is not local.")
            }
            if (read["remote"] == null) read - "remote" else read
        }

    private val clip =
        fields(
            "codec" to text(),
            "audio" to nullable(text()),
            "width" to whole(1),
            "height" to whole(1),
            "fpsNominal" to number(Double.MIN_VALUE),
            "frames" to whole(1),
            "crop" to nullable(rectangle),
            "truncatedStart" to flag,
            "lateMs" to atLeastZero,
            "bufferSeconds" to atLeastZero,
            "audioMissing" to nullable(text()),
            "captureLatencyMs" to
                nullable(
                    fields("p50" to atLeastZero, "p95" to atLeastZero, "basis" to oneOf("capture-time", "timestamp")),
                ),
            "encodeLatencyMs" to nullable(fields("p50" to atLeastZero, "p95" to atLeastZero)),
            "motion" to
                nullable({ value, key ->
                    val motion =
                        fields(
                            "atMs" to list(atLeastZero, MAX_CLIP_MOTION_FRAMES),
                            "changed" to list(number(0.0, 1.0), MAX_CLIP_MOTION_FRAMES),
                        ).read(value, key) as Map<*, *>
                    if ((motion["atMs"] as List<*>).size != (motion["changed"] as List<*>).size) {
                        refuse("motion must have as many times as areas.")
                    }
                    motion
                }),
        )

    private val modeNames = arrayOf("continuous", "single-shot", "manual", "none")
    private val mode = oneOf(*modeNames)

    private val modes =
        Shape { value, key ->
            val list = list(mode, modeNames.size).read(value, key) as List<*>
            if (list.distinct().size != list.size) refuse("$key lists a mode twice.")
            list
        }

    private val range =
        nullable({ value, key ->
            val read = fields("min" to time, "max" to time, "step" to nullable(number(Double.MIN_VALUE))).read(value, key)
            read as Map<*, *>
            if (read["max"] as Double <= read["min"] as Double) refuse("$key.max must be above its min.")
            if (read["step"] == null) read - "step" else read
        })

    /** Each control of a camera and what a value of it is, in the order they are applied. */
    private val controlShapes =
        linkedMapOf(
            "exposureMode" to mode,
            "exposureTime" to time,
            "iso" to time,
            "focusMode" to mode,
            "focusDistance" to time,
            "whiteBalanceMode" to mode,
            "colorTemperature" to time,
            "zoom" to time,
            "torch" to flag,
        )

    private val modeId =
        Shape { value, key ->
            if (value !is String || value.isEmpty() || value.length > MAX_CAPTURE_MODE_ID) {
                wrong(key, "a text of 1 to $MAX_CAPTURE_MODE_ID characters", value)
            }
            value
        }

    /** The controls, and the capture mode, which is none of them: no drift is of it. */
    private val valueShapes = controlShapes + ("mode" to modeId)

    private val controlValues =
        Shape { value, key ->
            if (value !is Map<*, *>) wrong(key, "an object", value)
            valueShapes.filterKeys(value::containsKey).mapValues { (name, shape) ->
                shape.read(value[name], "$key.$name")
            }
        }

    /** The capture modes a camera offers, each id once. */
    private val captureModes =
        Shape { value, key ->
            val list =
                list(
                    fields(
                        "id" to modeId,
                        "width" to whole(1),
                        "height" to whole(1),
                        "fps" to number(Double.MIN_VALUE),
                    ),
                    MAX_CAPTURE_MODES,
                ).read(value, key) as List<*>
            if (list.distinctBy { (it as Map<*, *>)["id"] }.size != list.size) refuse("$key lists a mode twice.")
            list
        }

    private val cameraControls =
        Shape { value, key ->
            val read =
                fields(
                    "exposureModes" to modes,
                    "exposureTime" to range,
                    "iso" to range,
                    "focusModes" to modes,
                    "focusDistance" to range,
                    "whiteBalanceModes" to modes,
                    "colorTemperature" to range,
                    "zoom" to range,
                    "torch" to flag,
                    "modes" to nullable(captureModes),
                ).read(value, key) as Map<*, *>
            // A browser's camera has none, and does not say so.
            if (read["modes"] == null) read - "modes" else read
        }

    private val drift =
        Shape { value, key ->
            val list =
                list({ item, _ ->
                    if (item !is Map<*, *>) wrong("a drift", "an object", item)
                    val shape = controlShapes[item["name"]] ?: wrong("name", "a control", item["name"])
                    fields("name" to text(), "expected" to shape, "actual" to shape).read(item, "a drift")
                }, controlShapes.size).read(value, key) as List<*>
            if (list.distinctBy { (it as Map<*, *>)["name"] }.size != list.size) refuse("drift names a control twice.")
            list
        }

    private val cutKey = arrayOf("attempt" to attempt, "scrambleShown" to time, "segment" to segment)
    private val onlyId = fields("id" to count)

    private val SHAPES: Map<String, Shape> =
        mapOf(
            "hello" to
                fields(
                    "v" to count,
                    "role" to oneOf("host", "camera"),
                    "device" to device,
                    "app" to fields("version" to text(), "commit" to text()),
                    "camera" to nullable(camera),
                ),
            "ping" to fields("t1" to time),
            "pong" to fields("t1" to time, "t2" to time, "t3" to time),
            "clock" to fields("converged" to flag, "offsetMs" to time, "rttMs" to atLeastZero),
            "state" to
                fields(
                    "remoteMs" to time,
                    "recording" to flag,
                    "framing" to nullable(rectangle),
                    "frame" to nullable(fields("width" to whole(1), "height" to whole(1))),
                    "fps" to nullable(atLeastZero),
                    "sharpness" to nullable(atLeastZero),
                    "battery" to nullable(fields("level" to number(0.0, 1.0), "charging" to flag)),
                    "thermal" to nullable(oneOf("ok", "throttled")),
                    "batteryCelsius" to nullable(time),
                    "pressure" to nullable(oneOf("nominal", "fair", "serious", "critical")),
                    "pressureSource" to nullable(oneOf("cpu", "thermals")),
                    "pendingClips" to count,
                    "latencyMs" to nullable(atLeastZero),
                ),
            "cut" to
                fields(
                    *cutKey,
                    "fromRemoteMs" to time,
                    "toRemoteMs" to time,
                    "reason" to text(),
                    "camera" to label,
                ),
            "cut-done" to
                fields(
                    *cutKey,
                    "files" to list(fields("name" to fileName, "bytes" to count, "kind" to fileKind)),
                    "clip" to clip,
                ),
            "cut-failed" to fields(*cutKey, "reason" to text()),
            "clip-ack" to fields(*cutKey, "stored" to flag, "reason" to text()),
            "label" to fields("camera" to label),
            "file-begin" to
                fields(
                    "id" to count,
                    "name" to fileName,
                    "bytes" to count,
                    "kind" to fileKind,
                    // Null for a file of neither, and never left out.
                    "attempt" to Shape { value, key -> if (value == null) null else attempt.read(value, key) },
                    "segment" to Shape { value, key -> if (value == null) null else segment.read(value, key) },
                ),
            "file-ack" to fields("id" to count, "offset" to count, "done" to flag),
            "file-done" to fields("id" to count, "crc32" to whole(0, 0xffffffffL)),
            "file-resume" to fields("id" to count, "offset" to count),
            "file-abort" to fields("id" to count, "reason" to text()),
            "leave" to fields("reason" to text()),
            "sync-start" to onlyId,
            "sync-stop" to onlyId,
            "sync-motion" to
                fields(
                    "id" to count,
                    "frames" to
                        list(
                            fields(
                                "timestampUs" to time,
                                "arrivalMs" to time,
                                "receivedMs" to time,
                                "mean" to number(0.0, 255.0),
                                "changed" to number(0.0, 1.0),
                                "costMs" to atLeastZero,
                            ),
                            MAX_MOTION_FRAMES,
                        ),
                ),
            "sync-meter" to
                fields(
                    "id" to count,
                    "meter" to
                        fields(
                            "format" to nullable(text()),
                            "path" to oneOf("copy", "draw"),
                            "frameWidth" to whole(1),
                            "frameHeight" to whole(1),
                            "region" to rectangle,
                            "planeWidth" to whole(1),
                            "planeHeight" to whole(1),
                            "changeLevels" to atLeastZero,
                        ),
                ),
            "sync-error" to fields("id" to count, "message" to text()),
            "preview" to fields("on" to flag),
            "controls" to
                fields(
                    "controls" to cameraControls,
                    "values" to controlValues,
                    "applied" to controlValues,
                    "drift" to drift,
                    "remoteMs" to time,
                ),
            "controls-failed" to fields("message" to text(MAX_CONTROLS_MESSAGE)),
        )

    /** The types of the control messages but `set-controls`, for the tests to see that none is left out. */
    internal val types: Set<String> get() = SHAPES.keys + "set-controls"
}
