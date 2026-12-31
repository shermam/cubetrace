package io.github.shermam.cubetrace.camera.core.rig

import java.util.UUID

/** One peer connection with its data channel, made by a [Connector]. */
interface Connection {
    val channel: Channel

    /** Closes it, and its signaling; nothing is heard of it afterwards. */
    fun close()

    /** Called on the [Scheduler]'s thread but for [onRoom], which any thread may call. */
    interface Listener {
        fun onOpen()

        /** Every message but the pings, which the connection answers itself, at once. */
        fun onMessage(message: Message)

        fun onRoom()

        /** It could not be made, or it ended, by itself: once, and nothing after it. */
        fun onEnded(reason: String)
    }
}

/** Makes a connection as the caller, over the signaling that [signaling] gives for its listener. */
fun interface Connector {
    fun connect(signaling: (PeerSignaling.Listener) -> PeerSignaling, listener: Connection.Listener): Connection
}

/** Something of the rig that lives while a connection with the host does. On the scheduler's thread. */
interface LinkPart {
    /** The hellos are exchanged. */
    fun attach(channel: Channel)

    fun onMessage(message: Control)

    fun detach(reason: String)
}

/** `pong`, at once: [receivedMs] is when the ping came, and the time of the answer is taken here, last. */
fun pong(ping: Control, receivedMs: Double, clock: () -> Double): Control =
    Protocol.control("pong", "t1" to ping.number("t1"), "t2" to receivedMs, "t3" to clock())

/** What the host measures of the clocks (`clock`), for the screen: [offsetMs] is this phone's less the host's. */
data class HostClock(val converged: Boolean, val offsetMs: Double, val rttMs: Double)

/**
 * The phone as a camera of a host's session, as the web companion's `CameraDeviceService` is (docs/RTC.md §5,
 * §8): takes a code, finds and checks its session, calls, exchanges the hellos, reports every 2 s, calls again
 * for five minutes when the connection is lost, and leaves. It holds no camera and no socket: what it needs
 * comes in as interfaces, so that the whole of it runs in the JVM tests.
 *
 * On the scheduler's thread alone.
 */
class RigSession(
    private val scheduler: Scheduler,
    private val store: SignalingStore,
    private val connector: Connector,
    private val clips: RigClips,
    private val parts: List<LinkPart>,
    private val phone: Phone,
    private val listener: Listener,
) {
    /** What the session asks of the phone. */
    interface Phone {
        /** The account's uid; null signed out. */
        val uid: String?

        /** `hello`, as things are now. */
        fun hello(): Control

        /** `state`, as things are now. */
        fun state(pendingClips: Int): Control
    }

    enum class State {
        /** No code yet. */
        IDLE,

        /** The code against the session. */
        CHECKING,

        /** The code is not taken, or the host never answered: [Listener.onState]'s problem says why. */
        REFUSED,

        /** The connection is being made, for the first time; a call that failed is made again. */
        JOINING,
        CONNECTED,

        /** The connection ended without a word: it calls again. */
        RECONNECTING,

        /** Leave, or the host let the phone go. */
        LEFT,

        /** Five minutes of calling with no answer. */
        HOST_GONE,
        ;

        /** The phone is a camera of a session, or about to be: it records. */
        val joined: Boolean get() = this == JOINING || this == CONNECTED || this == RECONNECTING
    }

    interface Listener {
        fun onState(state: State, problem: String?)

        fun onHost(label: String)

        /** The label the host's session gives this camera. */
        fun onLabel(label: String)

        fun onClock(clock: HostClock)

        /** A diagnostics event (docs/DIAGNOSTICS.md). */
        fun onEvent(kind: String, facts: Map<String, Any?>)

        fun onNote(line: String)
    }

    private class Joined(val sessionId: String, val tokenHash: String, val untilMs: Double)

    /** One call, from the offer to the connection's end. */
    private inner class Call(val again: Boolean) : Connection.Listener {
        val startedMs = scheduler.nowMs()
        var connection: Connection? = null
        var timeout: Cancel? = null
        var opened = false
        var greeted = false
        private var said: Control? = null

        override fun onOpen() {
            if (call !== this) return
            opened = true
            timeout?.cancel()
            describe()
            timeout = scheduler.later(HELLO_TIMEOUT_MS) { failed("hello", "the host sent no hello") }
        }

        override fun onMessage(message: Message) {
            if (call !== this || message !is Control) return
            if (greeted) heard(message) else if (message.type == "hello") greet(this, message)
        }

        override fun onRoom() = clips.onRoom()

        override fun onEnded(reason: String) {
            if (call !== this) return
            if (greeted) disconnected(reason) else failed(if (opened) "hello" else "connect", reason)
        }

        /** Says hello, unless it would be the last one again. */
        fun describe() {
            val hello = phone.hello()
            if (hello != said && send(hello)) said = hello
        }

        fun send(message: Message) = connection?.channel?.send(message) == true

        fun failed(step: String, reason: String) {
            if (call !== this) return
            this@RigSession.failed(step, reason)
            end(this, reason)
            retry(again, reason)
        }
    }

    var state = State.IDLE
        private set
    private var sinceMs = 0.0
    private var joined: Joined? = null
    private var call: Call? = null
    private var connectedMs = 0.0
    private var host: String? = null
    private var retry: Cancel? = null
    private var reporting: Cancel? = null

    /** Each join and each end has a number: what an earlier one asked for is not this one's. */
    private var generation = 0

    /** Takes a code: the QR's URL, or the token typed by hand; false when the text is neither. */
    fun join(text: String): Boolean {
        val input = Pairing.parse(text) ?: return false
        end("a new code", LEAVE_GRACE_MS)
        val uid = phone.uid
        if (uid == null) {
            show(State.REFUSED, "Sign in first, to the account of the host.")
            return true
        }
        show(State.CHECKING, null)
        val number = generation
        val hash = Pairing.hash(input.token)
        if (input.sessionId != null) {
            store.session(input.sessionId) { found ->
                if (number == generation) checked(found.map { listOfNotNull(it) }, hash, onlyOne = true)
            }
        } else {
            // A token alone names no session: the newest of the account's whose pairing holds its hash.
            store.newestSessions(SESSIONS_SEARCHED) { found ->
                if (number == generation) checked(found, hash, onlyOne = false)
            }
        }
        return true
    }

    private fun checked(found: Result<List<Document>>, hash: String, onlyOne: Boolean) {
        val step = if (onlyOne) "check" else "session"
        val documents = found.getOrElse { return refuse(step, "The code could not be checked: ${it.message}") }
        fun refusal(document: Document) = Pairing.refusal(Pairing.of(document.fields), hash, scheduler.wallMs())
        val session = documents.firstOrNull { refusal(it) == null }
        if (session == null) {
            val only = if (onlyOne) documents.firstOrNull() else null
            return refuse(step, (only?.let(::refusal) ?: Pairing.Refusal.NO_SESSION).text)
        }
        joined = Joined(session.id, hash, scheduler.nowMs() + Pairing.TTL_MS)
        clips.join(session.id)
        show(State.JOINING, null)
        dial(again = false)
    }

    /** Leaves the session: the host is told, and the connection closed once the word is out. */
    fun leave(reason: String = "the user left") {
        if (state == State.IDLE || state == State.LEFT) return
        end(reason, LEAVE_GRACE_MS)
        show(State.LEFT, null)
    }

    /** The camera, or the phone's name, changed: the host gets the new description. */
    fun describe() {
        if (state == State.CONNECTED) call?.describe()
    }

    // ---- The calls ----

    private fun dial(again: Boolean) {
        val joined = joined ?: return
        val uid = phone.uid ?: return refuse("session", "Signed out: the pairing is the account's.")
        val made = Call(again)
        call = made
        made.timeout = scheduler.later(CONNECT_TIMEOUT_MS) { made.failed("connect", "the connection did not open within 30 s") }
        val connection =
            connector.connect({ events ->
                PeerSignaling(
                    store,
                    scheduler,
                    uid,
                    joined.sessionId,
                    UUID.randomUUID().toString(),
                    joined.tokenHash,
                    events,
                )
            }, made)
        if (call === made) made.connection = connection else connection.close()
    }

    private fun greet(made: Call, hello: Control) {
        made.timeout?.cancel()
        val version = hello.long("v")
        val role = hello.text("role")
        if (version != Protocol.VERSION.toLong() || role != "host") {
            val reason =
                if (role != "host") {
                    "the peer is a $role, not a host"
                } else {
                    "the host runs protocol version $version, this phone ${Protocol.VERSION}: update the app on both"
                }
            made.send(leaving(reason))
            failed("version", reason)
            end(made, reason, LEAVE_GRACE_MS)
            generation += 1
            joined = null
            return show(State.REFUSED, "The host could not be joined: $reason.")
        }
        made.greeted = true
        val device = hello.map("device")
        val app = hello.map("app")
        val now = scheduler.nowMs()
        connectedMs = now
        host = device["label"] as String
        listener.onHost(device["label"] as String)
        show(State.CONNECTED, null)
        // The camera may have come, or gone, since the first hello; and what the parts say follows it.
        made.describe()
        val channel = made.connection!!.channel
        for (part in parts) part.attach(channel)
        report()
        // Last, for it sends files; the host has this camera's facts by then.
        clips.attach(channel)
        val facts =
            mapOf(
                "host" to device["label"],
                "platform" to device["platform"],
                "session" to joined?.sessionId,
                "ms" to (now - made.startedMs).toLong(),
            )
        if (!made.again) {
            listener.onEvent("rtc.paired", facts + mapOf("version" to app["version"], "commit" to app["commit"]))
        }
        listener.onEvent("rtc.connected", facts + ("reconnection" to made.again))
    }

    private fun heard(message: Control) {
        when (message.type) {
            "leave" -> return hostLeft(message.text("reason"))
            "clock" ->
                listener.onClock(
                    HostClock(message.flag("converged"), message.number("offsetMs"), message.number("rttMs")),
                )
            // A cut names the camera too, from a host that sends no label.
            "label", "cut" -> listener.onLabel(message.text("camera"))
        }
        for (part in parts) part.onMessage(message)
        clips.onMessage(message)
    }

    private fun report() {
        reporting?.cancel()
        call?.send(phone.state(clips.pending))
        reporting = scheduler.later(REPORT_INTERVAL_MS, ::report)
    }

    /** The host let the phone go: Remove, or its session ended. */
    private fun hostLeft(reason: String) {
        sayDisconnected("host left: $reason")
        call?.let { end(it, "the host left") }
        generation += 1
        joined = null
        show(State.LEFT, "The host let this camera go: $reason")
    }

    /** The connection ended without a word: the phone calls again. */
    private fun disconnected(reason: String) {
        sayDisconnected(reason)
        call?.let { end(it, reason) }
        show(State.RECONNECTING, null)
        dial(again = true)
    }

    /**
     * A call failed: made again in a moment, a first one for as long as the pairing's ten minutes last, since
     * the host answers its token until then, a later one for five minutes.
     */
    private fun retry(again: Boolean, reason: String) {
        val now = scheduler.nowMs()
        val joined = joined ?: return
        if (!again) {
            if (now + RETRY_DELAY_MS >= joined.untilMs) {
                this.joined = null
                return show(State.REFUSED, "The host could not be reached: $reason.")
            }
            listener.onState(state, "The host did not answer yet ($reason): calling again.")
        } else if (now - sinceMs >= RECONNECT_WINDOW_MS) {
            sayDisconnected("gave up: no answer in five minutes")
            this.joined = null
            val gone = "The host is gone: it did not answer for five minutes. Ask it to show a new QR code."
            return show(State.HOST_GONE, gone)
        }
        retry = scheduler.later(RETRY_DELAY_MS) { dial(again) }
    }

    private fun refuse(step: String, message: String) {
        failed(step, message)
        joined = null
        show(State.REFUSED, message)
    }

    private fun failed(step: String, reason: String) {
        listener.onNote("rig: $step failed: $reason")
        listener.onEvent("rtc.failed", mapOf("step" to step, "reason" to reason))
    }

    private fun sayDisconnected(reason: String) {
        listener.onNote("rig: disconnected: $reason")
        val ms = (scheduler.nowMs() - if (state == State.RECONNECTING) sinceMs else connectedMs).toLong()
        listener.onEvent("rtc.disconnected", mapOf("host" to host, "reason" to reason, "durationMs" to ms))
    }

    /** Ends everything on this phone's initiative. */
    private fun end(reason: String, graceMs: Long) {
        generation += 1
        retry?.cancel()
        joined = null
        val made = call ?: return
        if (made.greeted) {
            made.send(leaving(reason))
            sayDisconnected(reason)
        }
        end(made, reason, if (made.greeted) graceMs else 0)
    }

    /** Lets a call go, its connection closed after [graceMs]: what it still holds is dropped when it closes. */
    private fun end(made: Call, reason: String, graceMs: Long = 0) {
        call = null
        made.timeout?.cancel()
        reporting?.cancel()
        if (made.greeted) {
            for (part in parts) part.detach(reason)
            clips.detach(reason)
        }
        val connection = made.connection ?: return
        if (graceMs > 0) scheduler.later(graceMs) { connection.close() } else connection.close()
    }

    private fun leaving(reason: String) = Protocol.control("leave", "reason" to reason)

    private fun show(state: State, problem: String?) {
        this.state = state
        sinceMs = scheduler.nowMs()
        listener.onState(state, problem)
    }

    companion object {
        /** The web companion's waits (`camera-device-service.ts`, `webrtc.ts`). */
        const val CONNECT_TIMEOUT_MS = 30_000L
        const val HELLO_TIMEOUT_MS = 15_000L
        const val REPORT_INTERVAL_MS = 2_000L
        const val RETRY_DELAY_MS = 3_000L
        const val RECONNECT_WINDOW_MS = 300_000L
        const val LEAVE_GRACE_MS = 250L
        private const val SESSIONS_SEARCHED = 20
    }
}
