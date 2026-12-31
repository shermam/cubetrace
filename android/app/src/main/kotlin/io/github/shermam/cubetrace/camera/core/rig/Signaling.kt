package io.github.shermam.cubetrace.camera.core.rig

/** A document as the store gives it: its id and its fields, unchecked. */
class Document(val id: String, val fields: Map<String, Any?>)

/** An ICE candidate, as `RTCIceCandidateInit` has it. */
data class IceCandidate(val candidate: String, val sdpMid: String?, val sdpMLineIndex: Int?)

/**
 * The few Firestore calls of the phone's side of the signaling (docs/DATA-MODEL.md §10). Each calls back on
 * the [Scheduler]'s thread; a watcher with the current documents once it has them, then at each change.
 */
interface SignalingStore {
    /** `sessions/{id}`, or null when there is none. */
    fun session(sessionId: String, done: (Result<Document?>) -> Unit)

    /** The account's newest sessions, [limit] of them at most. */
    fun newestSessions(limit: Int, done: (Result<List<Document>>) -> Unit)

    fun createPeer(sessionId: String, peerId: String, fields: Map<String, Any?>, done: (Throwable?) -> Unit)

    fun updatePeer(sessionId: String, peerId: String, fields: Map<String, Any?>, done: (Throwable?) -> Unit)

    /** The peer's document, null once it is gone. */
    fun watchPeer(sessionId: String, peerId: String, next: (Document?) -> Unit): Cancel

    /** Adds one of this side's candidates (`callerCandidates`). */
    fun addCandidate(sessionId: String, peerId: String, fields: Map<String, Any?>, done: (Throwable?) -> Unit)

    /** The host's candidates (`calleeCandidates`), every one so far. */
    fun watchCandidates(sessionId: String, peerId: String, next: (List<Document>) -> Unit): Cancel
}

/**
 * The caller's side of one connection's signaling, as `PeerSignaling` of packages/rtc/src/signaling.ts: the
 * first offer creates the peer document, a later one (an ICE restart) replaces it and clears the answer, the
 * same one again writes nothing; the host's answer and candidates come to the [listener].
 */
class PeerSignaling(
    private val store: SignalingStore,
    private val scheduler: Scheduler,
    private val owner: String,
    private val sessionId: String,
    private val peerId: String,
    private val tokenHash: String,
    private val listener: Listener,
) {
    interface Listener {
        fun onAnswer(sdp: String)

        fun onCandidate(candidate: IceCandidate)

        /** The host left the pairing, or its documents are gone. */
        fun onClosed(reason: String)

        /** A write was refused: the connection cannot be made. */
        fun onError(message: String)
    }

    private var offer: String? = null
    private var answer: String? = null
    private val seen = HashSet<String>()

    /** This side's candidates that came before the offer was written: the rules want the peer first. */
    private val held = ArrayList<IceCandidate>()
    private var watching: List<Cancel> = emptyList()
    private var closed = false
    private var ended = false

    fun sendOffer(sdp: String) {
        if (closed || sdp == offer) return
        val first = offer == null
        offer = sdp
        val described = mapOf("type" to "offer", "sdp" to sdp)
        if (!first) {
            val fields = mapOf("offer" to described, "answer" to null, "state" to "offered")
            return store.updatePeer(sessionId, peerId, fields) { failed("the offer", it) }
        }
        val peer =
            mapOf(
                "schema" to 1,
                "owner" to owner,
                "role" to "camera",
                "createdMs" to scheduler.wallMs(),
                "tokenHash" to tokenHash,
                "offer" to described,
                "answer" to null,
                "state" to "offered",
            )
        store.createPeer(sessionId, peerId, peer) { error ->
            failed("the offer", error)
            if (error == null && !closed) watch()
        }
        held.forEach(::sendCandidate)
        held.clear()
    }

    fun sendCandidate(candidate: IceCandidate) {
        if (closed || ended) return
        if (offer == null) {
            held += candidate
            return
        }
        val fields =
            mapOf(
                "candidate" to candidate.candidate,
                "sdpMid" to candidate.sdpMid,
                "sdpMLineIndex" to candidate.sdpMLineIndex,
                "createdMs" to scheduler.wallMs(),
            )
        store.addCandidate(sessionId, peerId, fields) { failed("a candidate", it) }
    }

    /** Ends this side's part: the document marked closed, unless the host took it away already. */
    fun close() {
        if (closed) return
        closed = true
        unwatch()
        if (offer != null && !ended) store.updatePeer(sessionId, peerId, mapOf("state" to "closed")) {}
    }

    private fun failed(what: String, error: Throwable?) {
        if (error != null && !closed && !ended) listener.onError("$what could not be written: ${error.message}")
    }

    private fun watch() {
        watching =
            listOf(
                store.watchPeer(sessionId, peerId, ::peerChanged),
                store.watchCandidates(sessionId, peerId, ::candidatesCame),
            )
    }

    private fun unwatch() {
        watching.forEach(Cancel::cancel)
        watching = emptyList()
    }

    private fun peerChanged(peer: Document?) {
        if (closed || ended) return
        if (peer == null) return end("the documents are gone")
        if (peer.fields["state"] == "closed") return end("the other side left")
        val described = peer.fields["answer"] as? Map<*, *> ?: return
        val sdp = described["sdp"] as? String ?: return
        if (described["type"] != "answer" || sdp == answer) return
        answer = sdp
        listener.onAnswer(sdp)
    }

    private fun candidatesCame(documents: List<Document>) {
        for (document in documents) {
            if (closed || ended) return
            if (!seen.add(document.id)) continue
            val line = document.fields["candidate"] as? String ?: continue
            val index = (document.fields["sdpMLineIndex"] as? Number)?.toInt()
            listener.onCandidate(IceCandidate(line, document.fields["sdpMid"] as? String, index))
        }
    }

    private fun end(reason: String) {
        ended = true
        unwatch()
        listener.onClosed(reason)
    }
}
