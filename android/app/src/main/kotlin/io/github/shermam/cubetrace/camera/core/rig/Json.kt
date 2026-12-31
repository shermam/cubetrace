package io.github.shermam.cubetrace.camera.core.rig

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/**
 * JSON as plain maps, lists, texts, numbers, booleans and nulls, written and read. The writer is the app's
 * own: Android's `JSONObject` and the library of that name in the JVM tests do not treat a null alike.
 */
object Json {
    fun write(value: Any?): String = buildString { put(this, value) }

    /** The object that [text] is; throws `JSONException` when it is none. */
    fun readObject(text: String): Map<String, Any?> {
        val trimmed = text.trimStart()
        if (!trimmed.startsWith('{')) throw JSONException("Not an object.")
        return plain(JSONObject(trimmed))
    }

    private fun plain(json: JSONObject): Map<String, Any?> =
        json.keys().asSequence().associateWith { plainValue(json.get(it)) }

    private fun plainValue(value: Any?): Any? =
        when (value) {
            null, JSONObject.NULL -> null
            is JSONObject -> plain(value)
            is JSONArray -> List(value.length()) { plainValue(value.get(it)) }
            else -> value
        }

    private fun put(out: StringBuilder, value: Any?) {
        when (value) {
            null -> out.append("null")
            is String -> putText(out, value)
            is Boolean, is Int, is Long -> out.append(value)
            is Number -> {
                val number = value.toDouble()
                require(number.isFinite()) { "Not a number JSON has: $number" }
                // Whole numbers as such, as JavaScript writes them; the rest in digits that read back the same.
                val whole = number.toLong()
                if (whole.toDouble() == number && whole != Long.MAX_VALUE) out.append(whole) else out.append(number)
            }
            is Map<*, *> -> {
                out.append('{')
                value.entries.forEachIndexed { index, (key, inner) ->
                    if (index > 0) out.append(',')
                    putText(out, key as String)
                    out.append(':')
                    put(out, inner)
                }
                out.append('}')
            }
            is List<*> -> {
                out.append('[')
                value.forEachIndexed { index, inner ->
                    if (index > 0) out.append(',')
                    put(out, inner)
                }
                out.append(']')
            }
            else -> throw IllegalArgumentException("Not a value JSON has: ${value.javaClass.name}")
        }
    }

    private fun putText(out: StringBuilder, text: String) {
        out.append('"')
        for (c in text) {
            when {
                c == '"' || c == '\\' -> out.append('\\').append(c)
                c < ' ' -> out.append("\\u").append(c.code.toString(16).padStart(4, '0'))
                else -> out.append(c)
            }
        }
        out.append('"')
    }
}
