package io.github.shermam.cubetrace.camera.core.rig

import java.io.File

/** Cuts a window of the recording into files (the app's `ClipCutter`). Called on the [Scheduler]'s thread. */
interface Cutter {
    /** Whether the frames up to [toMs], on the phone's clock, are all there, or no more will come. */
    fun reaches(toMs: Double): Boolean

    /**
     * Cuts [request] into its two files in [folder], which exists, and calls [done] on the scheduler's
     * thread with `cut-done`'s `clip`.
     */
    fun cut(request: CutRequest, folder: File, done: (Result<Map<String, Any?>>) -> Unit)
}

/**
 * The clips of the host, as the web companion's `CameraDeviceClips` has them (docs/RTC.md §9): each `cut`
 * made once its window's end is recorded, staged, offered (`cut-done`) and sent, the frames file first; kept
 * until the host's `clip-ack`, and offered again, the oldest first, over each connection until then.
 *
 * On the scheduler's thread but for the files' sending, which blocks a thread of its own.
 */
class RigClips(
    private val scheduler: Scheduler,
    private val staging: ClipStaging,
    private val cutter: Cutter,
    /** Runs a task on the thread that sends files, one task after the other. */
    private val sending: (() -> Unit) -> Unit,
    private val listener: Listener,
) {
    interface Listener {
        /** How many clips wait for the host's word. */
        fun onPending(clips: Int)

        fun onCutFailed(request: CutRequest, reason: String, delayMs: Long)

        /** Something of the log's. */
        fun onNote(line: String)
    }

    /** One connection's part. */
    private class Link(val channel: Channel) {
        val sender = FileSender(channel)
        val offered = ArrayList<StagedClip>()
    }

    private var session: String? = null
    private var staged: List<StagedClip> = emptyList()
    // Volatile for onRoom.
    @Volatile private var link: Link? = null

    /** The cuts waiting for their window's end or being made. */
    private val cutting = HashSet<String>()

    /** The clip whose files are being sent, and whether the host answered for it meanwhile. */
    private var current: StagedClip? = null

    @Volatile private var answered = false

    val pending: Int get() = staged.size

    /** The app started: clips that no host came for go. */
    fun start() = quietly("the staged clips could not be pruned") { staging.prune(oldest(), null) }

    /** The phone joins [sessionId]: other sessions' clips go, its own are offered first. */
    fun join(sessionId: String) {
        if (session == sessionId) return
        session = sessionId
        cutting.clear()
        quietly("the staged clips could not be read") { staging.prune(oldest(), sessionId) }
        show(staging.list().filter { it.session == sessionId })
    }

    /** A connection is open, its hellos exchanged. */
    fun attach(channel: Channel) {
        link = Link(channel)
        offerNext()
    }

    /** The connection ended. */
    fun detach(reason: String) {
        link?.sender?.onClosed(reason)
        link = null
    }

    /** The channel's queue got shorter; from any thread. */
    fun onRoom() {
        link?.sender?.onRoom()
    }

    fun onMessage(message: Control) {
        when (message.type) {
            "cut" -> asked(CutRequest.of(message))
            "clip-ack" -> acknowledged(message)
            "file-resume", "file-ack", "file-abort" -> link?.sender?.onMessage(message)
        }
    }

    // ---- The cuts ----

    private fun asked(request: CutRequest) {
        val session = session ?: return
        val key = "${request.attempt}/${request.scrambleShown}/${request.segment}"
        val slot = staged.filter { it.sameSlot(session, request.attempt, request.segment) }
        // The host asks again over a new connection for what it has had no answer to.
        if (key in cutting || slot.any { it.scrambleShown == request.scrambleShown }) return
        // The attempt was begun again: what was staged of its first try is nobody's.
        if (slot.isNotEmpty()) show(staged - slot.toSet())
        cutting += key
        val until = request.toMs + SETTLE_MS
        scheduler.later(maxOf(0.0, until - scheduler.nowMs()).toLong()) { waitAndCut(request, session, key) }
    }

    /** The frames get their times up to a second after they were taken: the cut waits for them. */
    private fun waitAndCut(request: CutRequest, session: String, key: String) {
        if (this.session != session) return
        if (!cutter.reaches(request.toMs) && scheduler.nowMs() < request.toMs + WAIT_MS) {
            scheduler.later(POLL_MS) { waitAndCut(request, session, key) }
            return
        }
        val folder = staging.folder(session, request.attempt)
        folder.mkdirs()
        cutter.cut(request, folder) { cut ->
            val made = cut.mapCatching { stage(request, session, folder, it) }
            if (this.session != session) return@cut
            cutting -= key
            made.onFailure { refuse(request, it.message ?: it.toString()) }
            offerNext()
        }
    }

    private fun stage(request: CutRequest, session: String, folder: File, facts: Map<String, Any?>) {
        // Another session was joined meanwhile, and its files already pruned.
        if (this.session != session) return
        val files = listOf(request.framesFile, request.videoFile).map { it to File(folder, it).length() }
        val clip =
            StagedClip(
                session,
                request.attempt,
                request.scrambleShown,
                request.segment,
                scheduler.wallMs(),
                facts,
                files,
            )
        staging.add(clip)
        show(staged.filterNot { it.sameSlot(session, request.attempt, request.segment) } + clip)
    }

    private fun refuse(request: CutRequest, reason: String) {
        link?.channel?.send(
            Protocol.control(
                "cut-failed",
                "attempt" to request.attempt,
                "scrambleShown" to request.scrambleShown,
                "segment" to request.segment,
                "reason" to reason.take(Protocol.MAX_TEXT),
            ),
        )
        listener.onCutFailed(request, reason, (scheduler.nowMs() - request.toMs).toLong())
    }

    // ---- The offers and the files ----

    /** Offers the oldest clip not offered over this connection yet, once the one before is done with. */
    private fun offerNext() {
        val link = link ?: return
        if (current != null || !link.channel.open) return
        val clip = staged.firstOrNull { it !in link.offered } ?: return
        link.offered += clip
        if (!link.channel.send(clip.offer)) return
        current = clip
        answered = false
        sending {
            val outcome = runCatching { sendFiles(link.sender, clip) }
            scheduler.post { sent(clip, outcome) }
        }
    }

    /** On the sending thread. */
    private fun sendFiles(sender: FileSender, clip: StagedClip): String {
        val startMs = scheduler.nowMs()
        var bytes = 0L
        for (file in staging.files(clip)) {
            // The host may have the clip, or not want it: it says so before the files are through.
            if (answered) break
            val description =
                FileDescription(file.name, StagedClip.kind(file.name), clip.attempt, clip.segment)
            val sent = sender.send(file, description)
            bytes += sent.bytes - sent.resumedFrom
        }
        val ms = scheduler.nowMs() - startMs
        return "$bytes bytes in ${ms.toLong()} ms"
    }

    private fun sent(clip: StagedClip, outcome: Result<String>) {
        val what = "the ${clip.segment} clip of attempt ${clip.attempt}"
        // Not sent, it waits for the host's word or for the next connection.
        listener.onNote(outcome.fold({ "$what sent: $it" }, { "$what not sent: ${it.message}" }))
        current = null
        if (answered) forget(clip)
        offerNext()
    }

    private fun acknowledged(message: Control) {
        val clip =
            staged.firstOrNull {
                it.attempt == message.long("attempt") && it.segment == message.text("segment") &&
                    it.scrambleShown == message.number("scrambleShown")
            } ?: return
        if (!message.flag("stored")) {
            listener.onNote("the host does not take the ${clip.segment} clip of attempt ${clip.attempt}: ${message.text("reason")}")
        }
        // The one being sent goes once its file under way is done with.
        if (clip === current) answered = true else forget(clip)
    }

    private fun forget(clip: StagedClip) {
        show(staged - clip)
        quietly("a staged clip could not be deleted") { staging.remove(clip) }
    }

    private fun show(clips: List<StagedClip>) {
        staged = clips
        listener.onPending(clips.size)
    }

    private fun oldest() = scheduler.wallMs() - ClipStaging.MAX_AGE_MS

    private fun quietly(what: String, task: () -> Unit) {
        runCatching(task).onFailure { listener.onNote("$what: ${it.message}") }
    }

    companion object {
        /** For the last frames to come out of the encoder (`ENCODER_SETTLE_MS` of the web app). */
        const val SETTLE_MS = 250.0

        /** Past this a cut is made of what there is. */
        const val WAIT_MS = 5_000.0
        private const val POLL_MS = 100L
    }
}
