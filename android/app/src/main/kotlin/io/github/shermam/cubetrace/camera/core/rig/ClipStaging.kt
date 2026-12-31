package io.github.shermam.cubetrace.camera.core.rig

import java.io.File
import java.io.IOException

/** A clip cut for a host, kept until the host says what became of it (docs/RTC.md §9). */
class StagedClip(
    val session: String,
    val attempt: Long,
    val scrambleShown: Double,
    val segment: String,
    /** Ms since 1970: the phone's own clock begins again when it does, and the clip may outlive that. */
    val stagedMs: Long,
    /** `cut-done`'s `clip`. */
    val clip: Map<String, Any?>,
    /** Its files' names, the frames file first, and their bytes. */
    val files: List<Pair<String, Long>>,
) {
    /** Whether they are clips of one attempt's segment: their files have the same names. */
    fun sameSlot(session: String, attempt: Long, segment: String) =
        this.session == session && this.attempt == attempt && this.segment == segment

    /** The very same clip, not only one of its slot. */
    fun same(other: StagedClip) =
        sameSlot(other.session, other.attempt, other.segment) &&
            scrambleShown == other.scrambleShown && stagedMs == other.stagedMs

    val offer: Control
        get() =
            Protocol.control(
                "cut-done",
                "attempt" to attempt,
                "scrambleShown" to scrambleShown,
                "segment" to segment,
                "files" to files.map { (name, bytes) -> mapOf("name" to name, "bytes" to bytes, "kind" to kind(name)) },
                "clip" to clip,
            )

    companion object {
        fun kind(name: String) = if (name.endsWith(".mp4")) "mp4" else "frames"
    }
}

/**
 * The staged clips: their files in `<root>/sessions/<session>/attempts/<attempt>/`, as the web companion
 * lays them out, and `index.json` beside them, written whole in one step. Used from one thread.
 */
class ClipStaging(private val root: File) {
    private val index = File(root, "index.json")

    /** Where the clips of an attempt go. */
    fun folder(session: String, attempt: Long): File = File(File(File(File(root, "sessions"), session), "attempts"), "$attempt")

    fun files(clip: StagedClip): List<File> = clip.files.map { (name, _) -> File(folder(clip.session, clip.attempt), name) }

    /** The staged clips whose files are there, the oldest first. */
    fun list(): List<StagedClip> {
        val text =
            try {
                index.readText()
            } catch (_: IOException) {
                return emptyList()
            }
        val clips = runCatching { Json.readObject(text)["clips"] as? List<*> }.getOrNull().orEmpty()
        return clips.mapNotNull(::read).filter { clip -> files(clip).all { it.isFile } }
    }

    /** Adds a clip whose files are in its folder, in the place of one of the same attempt and segment. */
    fun add(clip: StagedClip) = write(list().filterNot { it.sameSlot(clip.session, clip.attempt, clip.segment) } + clip)

    /** Deletes a clip, its entry and its files, unless another took its place. */
    fun remove(clip: StagedClip) {
        val clips = list()
        if (clips.none(clip::same)) return
        write(clips.filterNot(clip::same))
        files(clip).forEach { it.delete() }
    }

    /**
     * Deletes the clips staged before [beforeMs], and those of every session but [keep] when it is given,
     * with the files that no clip has (a cut that the app's end interrupted).
     */
    fun prune(beforeMs: Long, keep: String?) {
        val clips = list()
        val kept = clips.filter { it.stagedMs >= beforeMs && (keep == null || it.session == keep) }
        if (kept.size < clips.size) write(kept)
        val files = kept.flatMap(::files).toSet()
        File(root, "sessions").walkBottomUp().forEach { if (it !in files) it.delete() }
    }

    private fun write(clips: List<StagedClip>) {
        root.mkdirs()
        val part = File(root, "index.json.part")
        part.writeText(Json.write(mapOf("schema" to 1, "clips" to clips.map(::entry))) + "\n")
        if (!part.renameTo(index)) throw IOException("The index of the staged clips cannot be written.")
    }

    private fun entry(clip: StagedClip) =
        mapOf(
            "session" to clip.session,
            "attempt" to clip.attempt,
            "scrambleShown" to clip.scrambleShown,
            "segment" to clip.segment,
            "stagedMs" to clip.stagedMs,
            "clip" to clip.clip,
            "files" to clip.files.map { (name, bytes) -> mapOf("name" to name, "bytes" to bytes) },
        )

    /** An entry of the index; null when it is not one, or not one the protocol would take. */
    private fun read(entry: Any?): StagedClip? =
        runCatching {
            entry as Map<*, *>
            @Suppress("UNCHECKED_CAST")
            val clip =
                StagedClip(
                    entry["session"] as String,
                    (entry["attempt"] as Number).toLong(),
                    (entry["scrambleShown"] as Number).toDouble(),
                    entry["segment"] as String,
                    (entry["stagedMs"] as Number).toLong(),
                    entry["clip"] as Map<String, Any?>,
                    (entry["files"] as List<*>).map {
                        it as Map<*, *>
                        it["name"] as String to (it["bytes"] as Number).toLong()
                    },
                )
            // What is offered must be a message of the protocol.
            clip.also { it.offer }
        }.getOrNull()

    companion object {
        /** A clip that no host came for in a day goes. */
        const val MAX_AGE_MS = 24 * 3_600_000L
    }
}
