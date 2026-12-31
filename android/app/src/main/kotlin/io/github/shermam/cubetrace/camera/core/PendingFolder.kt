package io.github.shermam.cubetrace.camera.core

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.IOException

/**
 * What of a folder is still to reach the bucket, in its `pending.json`, so that a send goes on after the
 * app was closed. A folder without that file has nothing to send.
 */
class PendingFolder(val folder: File) {
    private val list = File(folder, NAME)

    val exists: Boolean get() = list.exists()

    /** Queues every file of the folder that is evidence: never a video. */
    fun fill() = write(evidence())

    /** The files still to send, those since deleted left out. */
    fun files(): List<File> {
        val names =
            try {
                val names = JSONObject(list.readText()).getJSONArray("files")
                List(names.length()) { names.getString(it) }
            } catch (_: JSONException) {
                // Not this app's own writing, which is whole or absent: everything again.
                evidence()
            }
        return names.filter(::isEvidence).map { File(folder, it) }.filter { it.isFile && it.length() in 1..MAX_BYTES }
    }

    fun sent(file: File) = write(files().map { it.name } - file.name)

    /** Nothing more of the folder is to be sent. */
    fun clear() {
        list.delete()
    }

    private fun evidence(): List<String> =
        folder.listFiles().orEmpty().filter { it.isFile }.map { it.name }.filter(::isEvidence).sorted()

    /** Whole or not at all, by a rename. */
    private fun write(names: List<String>) {
        val part = File(folder, "$NAME.part")
        part.writeText(JSONObject().put("schema", 1).put("files", JSONArray(names)).toString(2) + "\n")
        if (!part.renameTo(list)) throw IOException("$NAME cannot be written in ${folder.name}")
    }

    companion object {
        const val NAME = "pending.json"

        /** The largest file the function signs. */
        const val MAX_BYTES = 32_000_000L

        /** The type the bucket takes a file as, by its extension; null for what is never sent. */
        fun contentType(name: String): String? =
            when (name.substringAfterLast('.', "")) {
                "csv" -> "text/csv"
                "txt", "log" -> "text/plain"
                "json" -> "application/json"
                else -> null
            }

        private fun isEvidence(name: String) = name != NAME && contentType(name) != null
    }
}
