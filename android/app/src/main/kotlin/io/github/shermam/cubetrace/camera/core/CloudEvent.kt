package io.github.shermam.cubetrace.camera.core

import kotlin.random.Random

/** The device of an event (docs/DATA-MODEL.md §10), as the rules take it: nothing else may be in it. */
data class EventDevice(val label: String, val installation: String, val model: String) {
    fun document(): Map<String, Any> =
        mapOf(
            "label" to label,
            "platform" to "Android",
            "installed" to true,
            "installation" to installation,
            "model" to model,
        )

    companion object {
        private const val MODEL_LENGTH = 100

        /**
         * [name] is the phone's, as its person knows it, [installationId] the UUID made once on this phone,
         * of which only the first eight digits leave it; [maker] and [model] are `Build`'s.
         */
        fun of(name: String, installationId: String, maker: String, model: String): EventDevice {
            val installation = installationId.take(8).lowercase()
            require(INSTALLATION.matches(installation)) { "Not an installation id." }
            val whole = "$maker $model".trim().take(MODEL_LENGTH).ifBlank { "unknown" }
            return EventDevice(name.trim().ifEmpty { whole }, installation, whole)
        }

        private val INSTALLATION = Regex("[0-9a-f]{8}")
    }
}

/** A document of `users/{uid}/events` and its id. */
class CloudEvent(val id: String, val kind: String, val document: Map<String, Any?>)

/**
 * The event of schema 1 that says [kind] at [tsMs], as `cloudEvent` in packages/core/src/cloud-event.ts
 * builds it: every bound of the rules is held here, because they refuse a whole batch for one bad
 * document. [suffix] is the id's random half.
 */
fun cloudEvent(
    tsMs: Long,
    kind: String,
    app: AppBuild,
    device: EventDevice,
    data: Map<String, Any?>,
    suffix: Int = Random.nextInt(),
): CloudEvent {
    require(kind.length <= KIND_LENGTH && KIND.matches(kind)) { "Not an event's kind: $kind" }
    val document =
        mapOf(
            "schema" to 1,
            "tsMs" to tsMs,
            "kind" to kind,
            "app" to mapOf("version" to app.version, "commit" to app.commit),
            "device" to device.document(),
            "data" to facts(data),
        )
    return CloudEvent(eventId(tsMs, suffix), kind, document)
}

/** The time as 13 digits, a dash and 8 hex digits: a device's ids sort by time. */
fun eventId(tsMs: Long, suffix: Int): String {
    val time = tsMs.coerceAtLeast(0).toString().padStart(13, '0').takeLast(13)
    return "$time-${suffix.toUInt().toString(16).padStart(8, '0')}"
}

/** [text] without what looks like a MAC address or an email, then cut to the length of a fact. */
fun scrubbed(text: String): String {
    val clean = text.replace(MAC, "[mac]").replace(EMAIL, "[email]")
    return if (clean.length <= TEXT_LENGTH) clean else clean.take(TEXT_LENGTH - 1) + "…"
}

/** The first [MAX_FACTS] facts of [input] that can be one, or a map of them: one level of nesting. */
private fun facts(input: Map<String, Any?>): Map<String, Any?> {
    val out = LinkedHashMap<String, Any?>()
    for ((name, value) in input) {
        if (out.size == MAX_FACTS) break
        if (isFact(value)) {
            out[name] = fact(value)
        } else if (value is Map<*, *>) {
            out[name] =
                value.entries
                    .filter { (key, inner) -> key is String && isFact(inner) }
                    .associate { (key, inner) -> key as String to fact(inner) }
        }
    }
    return out
}

private fun isFact(value: Any?) = value == null || value is String || value is Number || value is Boolean

private fun fact(value: Any?): Any? =
    when (value) {
        is String -> scrubbed(value)
        is Double -> value.takeIf { it.isFinite() }
        is Float -> value.toDouble().takeIf { it.isFinite() }
        else -> value
    }

const val MAX_FACTS = 32
private const val TEXT_LENGTH = 500
private const val KIND_LENGTH = 64
private val KIND = Regex("[a-z][a-z0-9]*(\\.[a-z][a-z0-9]*)+")
private val MAC = Regex("\\b[0-9a-f]{2}(?:[:-][0-9a-f]{2}){5}\\b", RegexOption.IGNORE_CASE)
private val EMAIL = Regex("[^\\s@\"'<>()]+@[^\\s@\"'<>()]+\\.[^\\s@\"'<>()]+")
