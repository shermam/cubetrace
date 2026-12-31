package io.github.shermam.cubetrace.camera.core

import java.io.File
import java.io.IOException

/** A file as `signDiagnosticUpload` is asked for it (functions/README.md). */
data class FileToSign(val name: String, val bytes: Long, val contentType: String)

/** Where and with what headers a file is PUT. */
data class SignedFile(val name: String, val url: String, val headers: Map<String, String>)

/** The function said no, for a reason that asking again now does not change. */
class SignRefused(
    /** The callable's code, `resource-exhausted`. */
    val code: String,
    message: String?,
) : Exception(message)

/** The sending stopped in the middle of a file, because it may not go on. */
class SendingHeld : Exception()

/** The bucket answered a PUT with something other than success. */
private class NotTaken(status: Int, file: String) : IOException("HTTP $status for $file")

interface Signer {
    /** Throws [SignRefused], or an [IOException] for what another try may cure. */
    fun sign(folder: String, files: List<FileToSign>): List<SignedFile>
}

interface Transport {
    /**
     * PUTs the [bytes] of [file], asking [goOn] as it goes; gives the HTTP status. Throws [SendingHeld]
     * when it may not go on, and an [IOException] when the network fails.
     */
    fun put(file: File, bytes: Long, to: SignedFile, goOn: () -> Boolean): Int
}

/**
 * Sends what the folders have pending, one file at a time: the function signs, the file is PUT, and
 * `pending.json` forgets it. Three tries with a backoff, counted again after any file that got through, then
 * the folder waits for the next occasion. Blocks its thread.
 */
class DiagnosticsSender(
    /** The first eight digits of the installation id, the phone's folder in the bucket. */
    private val installation: String,
    private val signer: Signer,
    private val transport: Transport,
    /** False while a recording runs, whose encoder shares nothing with an upload, and signed out. */
    private val goOn: () -> Boolean,
    private val sleep: (Long) -> Unit,
    private val nowMs: () -> Long,
    private val listener: Listener,
) {
    interface Listener {
        fun onSent(folder: String, files: Int, bytes: Long, ms: Long, tries: Int)

        /** [dropped]: refused for good, never to be tried again; else it waits for the next occasion. */
        fun onFailed(folder: String, reason: String, files: Int, tries: Int, dropped: Boolean)
    }

    private enum class End { NEXT, STOP }

    /** Sends the folders under [roots] that have something pending, the oldest first. */
    fun sweep(roots: List<File>) {
        val pending =
            roots
                .flatMap { it.listFiles().orEmpty().toList() }
                .map(::PendingFolder)
                .filter { it.exists }
                .sortedBy { it.folder.name.substringAfter('-') }
        for (folder in pending) {
            if (send(folder) == End.STOP) return
        }
    }

    /** What stops one folder (a recording, the network, the quota) would stop the next; its own files would not. */
    private fun send(pending: PendingFolder): End {
        val name = pending.folder.name
        val startMs = nowMs()
        var files = 0
        var bytes = 0L
        var tries = 0
        var inVain = 0
        while (true) {
            if (!goOn()) return End.STOP
            tries += 1
            val before = files
            val failure =
                try {
                    round(pending) {
                        files += 1
                        bytes += it
                    }
                    null
                } catch (_: SendingHeld) {
                    return End.STOP
                } catch (e: SignRefused) {
                    val left = pending.files().size
                    // A request the function cannot take will not be better tomorrow.
                    val dropped = e.code == INVALID
                    if (dropped) pending.clear()
                    listener.onFailed(name, "${e.code}: ${e.message}", left, tries, dropped)
                    return if (dropped) End.NEXT else End.STOP
                } catch (e: IOException) {
                    e
                }
            if (failure == null) {
                pending.clear()
                if (files > 0) listener.onSent(name, files, bytes, nowMs() - startMs, tries)
                return End.NEXT
            }
            if (files > before) inVain = 0
            inVain += 1
            if (inVain == TRIES) {
                val reason = failure.message ?: failure.javaClass.simpleName
                listener.onFailed(name, reason, pending.files().size, tries, dropped = false)
                return if (failure is NotTaken) End.NEXT else End.STOP
            }
            sleep(BACKOFF_MS[inVain - 1])
        }
    }

    /** One try at everything pending. */
    private fun round(pending: PendingFolder, onFile: (Long) -> Unit) {
        while (true) {
            val batch = pending.files().take(FILES_A_CALL)
            if (batch.isEmpty()) return
            val asked = batch.map { FileToSign(it.name, it.length(), PendingFolder.contentType(it.name)!!) }
            val signed = signer.sign("$installation/${pending.folder.name}", asked).associateBy { it.name }
            for ((file, ask) in batch.zip(asked)) {
                if (!goOn()) throw SendingHeld()
                val to = signed[file.name] ?: throw IOException("${file.name} was not signed")
                val status = transport.put(file, ask.bytes, to, goOn)
                if (status !in 200..299) throw NotTaken(status, file.name)
                pending.sent(file)
                onFile(ask.bytes)
            }
        }
    }

    companion object {
        const val FILES_A_CALL = 64
        const val TRIES = 3
        private const val INVALID = "invalid-argument"
        private val BACKOFF_MS = longArrayOf(2_000, 10_000)
    }
}
