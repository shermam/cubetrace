package io.github.shermam.cubetrace.camera.core.rig

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/** The account's documents in memory, its watchers told as Firestore's are: soon, and at each change. */
private class FakeStore(private val scheduler: FakeScheduler) : SignalingStore {
    val sessions = LinkedHashMap<String, Map<String, Any?>>()
    val peers = LinkedHashMap<String, Map<String, Any?>>()
    val candidates = ArrayList<Map<String, Any?>>()
    val hostCandidates = ArrayList<Document>()
    val writes = ArrayList<String>()
    var refusal: Throwable? = null
    private val peerWatchers = ArrayList<Pair<String, (Document?) -> Unit>>()
    private val candidateWatchers = ArrayList<(List<Document>) -> Unit>()

    override fun session(sessionId: String, done: (Result<Document?>) -> Unit) =
        scheduler.post { done(answer(sessions[sessionId]?.let { Document(sessionId, it) })) }

    override fun newestSessions(limit: Int, done: (Result<List<Document>>) -> Unit) =
        scheduler.post { done(answer(sessions.map { (id, fields) -> Document(id, fields) }.take(limit))) }

    private fun <T> answer(value: T): Result<T> = refusal?.let { Result.failure(it) } ?: Result.success(value)

    override fun createPeer(sessionId: String, peerId: String, fields: Map<String, Any?>, done: (Throwable?) -> Unit) {
        writes += "create"
        if (refusal == null) peers[peerId] = fields
        scheduler.post { done(refusal) }
    }

    override fun updatePeer(sessionId: String, peerId: String, fields: Map<String, Any?>, done: (Throwable?) -> Unit) {
        writes += "update ${fields.keys.sorted()}"
        change(peerId, fields)
        scheduler.post { done(refusal) }
    }

    /** What a device writes into the peer's document; null deletes it. */
    fun change(peerId: String, fields: Map<String, Any?>?) {
        if (fields == null) peers -= peerId else peers[peerId] = peers.getValue(peerId) + fields
        for ((id, next) in peerWatchers.toList()) if (id == peerId) tell(id, next)
    }

    private fun tell(id: String, next: (Document?) -> Unit) = scheduler.post { next(peers[id]?.let { Document(id, it) }) }

    override fun watchPeer(sessionId: String, peerId: String, next: (Document?) -> Unit): Cancel {
        val entry = peerId to next
        peerWatchers += entry
        tell(peerId, next)
        return Cancel { peerWatchers -= entry }
    }

    override fun addCandidate(sessionId: String, peerId: String, fields: Map<String, Any?>, done: (Throwable?) -> Unit) {
        check(peerId in peers) { "The rules want the peer first." }
        writes += "candidate"
        candidates += fields
        scheduler.post { done(null) }
    }

    override fun watchCandidates(sessionId: String, peerId: String, next: (List<Document>) -> Unit): Cancel {
        candidateWatchers += next
        scheduler.post { next(hostCandidates.toList()) }
        return Cancel { candidateWatchers -= next }
    }
}

class RigSessionTest {
    @get:Rule val folder = TemporaryFolder()

    private val scheduler = FakeScheduler()
    private val store = FakeStore(scheduler)

    /** One call as the connection's maker sees it. */
    private inner class Dialled(val signaling: PeerSignaling, val listener: Connection.Listener) : Connection {
        override val channel = FakeChannel().apply { open = false }
        var closed = false

        override fun close() {
            if (closed) return
            closed = true
            channel.open = false
            signaling.close()
        }

        fun open() {
            channel.open = true
            listener.onOpen()
        }

        fun hears(message: Control) = listener.onMessage(message)
    }

    private val calls = ArrayList<Dialled>()
    private val states = ArrayList<RigSession.State>()
    private val events = ArrayList<Pair<String, Map<String, Any?>>>()
    private var problem: String? = null
    private var label: String? = null
    private var clock: HostClock? = null
    private var account: String? = "ada"
    private val attached = ArrayList<String>()
    private var camera: Map<String, Any?>? = null

    private val clips by lazy {
        RigClips(
            scheduler,
            ClipStaging(File(folder.root, "camera-clips")),
            object : Cutter {
                override fun reaches(toMs: Double) = true

                override fun cut(request: CutRequest, folder: File, done: (Result<Map<String, Any?>>) -> Unit) =
                    scheduler.post { done(Result.failure(CutRefused("the phone was not recording"))) }
            },
            {},
            object : RigClips.Listener {
                override fun onPending(clips: Int) = Unit

                override fun onCutFailed(request: CutRequest, reason: String, delayMs: Long) = Unit

                override fun onNote(line: String) = Unit
            },
        )
    }

    private val session by lazy {
        RigSession(
            scheduler,
            store,
            { signaling, listener ->
                val quiet =
                    object : PeerSignaling.Listener {
                        override fun onAnswer(sdp: String) = Unit

                        override fun onCandidate(candidate: IceCandidate) = Unit

                        override fun onClosed(reason: String) = listener.onEnded("the signaling closed: $reason")

                        override fun onError(message: String) = listener.onEnded(message)
                    }
                Dialled(signaling(quiet), listener).also { calls += it }
            },
            clips,
            listOf(
                object : LinkPart {
                    override fun attach(channel: Channel) {
                        attached += "attach"
                    }

                    override fun onMessage(message: Control) {
                        attached += message.type
                    }

                    override fun detach(reason: String) {
                        attached += "detach"
                    }
                },
            ),
            object : RigSession.Phone {
                override val uid get() = account

                override fun hello() =
                    Protocol.control(
                        "hello",
                        "v" to 1,
                        "role" to "camera",
                        "device" to mapOf("label" to "moto g(60)", "platform" to "android-native"),
                        "app" to mapOf("version" to "0.5.0", "commit" to "abc1234"),
                        "camera" to camera,
                    )

                override fun state(pendingClips: Int) =
                    Protocol.control(
                        "state",
                        "remoteMs" to scheduler.nowMs(),
                        "recording" to true,
                        "pendingClips" to pendingClips,
                    )
            },
            object : RigSession.Listener {
                override fun onState(state: RigSession.State, problem: String?) {
                    states += state
                    this@RigSessionTest.problem = problem
                }

                override fun onHost(label: String) = Unit

                override fun onLabel(label: String) {
                    this@RigSessionTest.label = label
                }

                override fun onClock(clock: HostClock) {
                    this@RigSessionTest.clock = clock
                }

                override fun onEvent(kind: String, facts: Map<String, Any?>) {
                    events += kind to facts
                }

                override fun onNote(line: String) = Unit
            },
        )
    }

    private fun show(token: String = TOKEN, id: String = "newest", forMs: Long = 600_000) {
        val pairing = mapOf("tokenHash" to Pairing.hash(token), "expiresMs" to scheduler.wallMs() + forMs)
        store.sessions[id] = mapOf("schema" to 2, "pairing" to pairing)
    }

    private fun hostHello(v: Int = 1, role: String = "host") =
        host(
            "hello",
            "v" to v,
            "role" to role,
            "device" to mapOf("label" to "office-mbp", "platform" to "macOS"),
            "app" to mapOf("version" to "0.5.0", "commit" to "def5678"),
        )

    private fun connect() {
        show()
        assertTrue(session.join(TOKEN))
        scheduler.advance()
        calls.last().open()
        calls.last().hears(hostHello())
    }

    @Test
    fun aTypedCodeFindsItsSessionAndTheHellosAreExchanged() {
        store.sessions["older"] = mapOf("schema" to 2, "pairing" to null)
        show()
        assertTrue(session.join("7r2k-q9wx"))
        scheduler.advance()
        assertEquals(listOf(RigSession.State.CHECKING, RigSession.State.JOINING), states)
        calls.single().open()
        assertEquals("the phone speaks first", listOf("hello"), calls.single().channel.sent.map { (it as Control).type })
        calls.single().hears(hostHello())
        assertEquals(RigSession.State.CONNECTED, session.state)
        assertEquals(listOf("rtc.paired", "rtc.connected"), events.map { it.first })
        assertEquals("newest", events[0].second["session"])
        assertEquals("office-mbp", events[0].second["host"])

        // A report at once and every two seconds.
        scheduler.advance(4_000)
        assertEquals(3, calls.single().channel.of("state").size)
        calls.single().hears(host("label", "camera" to "phone-rear-2"))
        calls.single().hears(host("clock", "converged" to true, "offsetMs" to -3.5, "rttMs" to 9.6))
        assertEquals("phone-rear-2", label)
        assertEquals(HostClock(true, -3.5, 9.6), clock)
        assertEquals(listOf("attach", "label", "clock"), attached)
        session.describe()
        assertEquals("nothing new to say", 1, calls.single().channel.of("hello").size)
        camera = CAMERA
        session.describe()
        assertEquals(2, calls.single().channel.of("hello").size)
    }

    @Test
    fun aCameraThatCameWhileTheHellosCrossedIsToldTheHost() {
        show()
        session.join(TOKEN)
        scheduler.advance()
        val channel = calls.single().channel
        calls.single().open()
        // The scanner's screen went, and the camera streams before the host has answered.
        camera = CAMERA
        session.describe()
        assertEquals(1, channel.of("hello").size)
        calls.single().hears(hostHello())
        val hellos = channel.of("hello")
        assertEquals(listOf(null, "phone-rear"), hellos.map { (it.fields["camera"] as Map<*, *>?)?.get("label") })
        assertEquals("before anything else of it", "hello", (channel.sent[1] as Control).type)
    }

    @Test
    fun aScannedCodeNamesItsSession() {
        show(id = "scanned")
        show(id = "other")
        session.join("https://shermam.github.io/cubetrace/camera?session=scanned&token=$TOKEN")
        scheduler.advance()
        assertEquals(1, calls.size)
        assertEquals(RigSession.State.JOINING, session.state)
    }

    @Test
    fun aCodeThatIsNotTakenSaysWhy() {
        assertFalse(session.join("hello"))
        session.join(TOKEN)
        scheduler.advance()
        assertEquals(Pairing.Refusal.NO_SESSION.text, problem)

        val url = "https://shermam.github.io/cubetrace/camera?session=newest&token="
        session.join(url + TOKEN)
        scheduler.advance()
        assertEquals(Pairing.Refusal.NO_SESSION.text, problem)
        show(forMs = -1)
        session.join(url + TOKEN)
        scheduler.advance()
        assertEquals(Pairing.Refusal.EXPIRED.text, problem)
        show()
        session.join(url + "00000000")
        scheduler.advance()
        assertEquals(Pairing.Refusal.WRONG_TOKEN.text, problem)
        store.refusal = IllegalStateException("offline")
        session.join(TOKEN)
        scheduler.advance()
        assertEquals("The code could not be checked: offline", problem)
        account = null
        session.join(TOKEN)
        assertEquals("Sign in first, to the account of the host.", problem)
        assertEquals(RigSession.State.REFUSED, session.state)
        assertTrue(calls.isEmpty())
    }

    @Test
    fun aFirstCallThatFailsIsMadeAgainForThePairingsTenMinutes() {
        show()
        session.join(TOKEN)
        scheduler.advance()
        // The host never answers: 30 s for the call, 3 s before the next.
        scheduler.advance(33_000)
        assertEquals(2, calls.size)
        assertTrue(calls[0].closed)
        assertEquals(RigSession.State.JOINING, session.state)
        assertTrue(problem!!, "calling again" in problem!!)
        // It opens, and the host says nothing for 15 s.
        calls[1].open()
        scheduler.advance(15_000)
        assertEquals("hello", events.last().second["step"])
        scheduler.advance(600_000)
        assertEquals(RigSession.State.REFUSED, session.state)
        val made = calls.size
        scheduler.advance(600_000)
        assertEquals(made, calls.size)
    }

    @Test
    fun aHostOfAnotherVersionIsLeft() {
        show()
        session.join(TOKEN)
        scheduler.advance()
        calls.single().open()
        calls.single().hears(hostHello(v = 2))
        assertEquals(1, calls.single().channel.of("leave").size)
        assertEquals(RigSession.State.REFUSED, session.state)
        assertFalse("the word goes out first", calls.single().closed)
        scheduler.advance(250)
        assertTrue(calls.single().closed)
        scheduler.advance(60_000)
        assertEquals(1, calls.size)
    }

    @Test
    fun aLostConnectionIsCalledAgainForFiveMinutes() {
        connect()
        calls[0].listener.onEnded("the data channel closed")
        assertEquals(RigSession.State.RECONNECTING, session.state)
        assertEquals("detach", attached.last())
        scheduler.advance(0)
        assertEquals(2, calls.size)
        calls[1].open()
        calls[1].hears(hostHello())
        assertEquals(RigSession.State.CONNECTED, session.state)
        assertEquals(1, events.count { it.first == "rtc.paired" })
        assertEquals(true, events.last().second["reconnection"])

        // Lost again, and this time for good.
        calls[1].listener.onEnded("the data channel closed")
        scheduler.advance(299_000)
        assertEquals(RigSession.State.RECONNECTING, session.state)
        scheduler.advance(40_000)
        assertEquals(RigSession.State.HOST_GONE, session.state)
        val made = calls.size
        scheduler.advance(60_000)
        assertEquals(made, calls.size)
        assertTrue(calls.all { it.closed })
    }

    @Test
    fun leavingSaysSoAndClosesOnceTheWordIsOut() {
        connect()
        session.leave()
        assertEquals("the user left", calls.single().channel.of("leave").single().text("reason"))
        assertFalse(calls.single().closed)
        scheduler.advance(250)
        assertTrue(calls.single().closed)
        assertEquals(RigSession.State.LEFT, session.state)
        assertEquals("rtc.disconnected", events.last().first)
        // Nothing of the old connection counts any more.
        calls.single().listener.onEnded("the data channel closed")
        scheduler.advance(60_000)
        assertEquals(1, calls.size)
        assertEquals(1, calls.single().channel.of("state").size)
    }

    @Test
    fun theHostLetsThePhoneGo() {
        connect()
        calls.single().hears(host("leave", "reason" to "the session ended"))
        assertEquals(RigSession.State.LEFT, session.state)
        assertTrue("the session ended" in problem!!)
        assertTrue(calls.single().closed)
        scheduler.advance(60_000)
        assertEquals(1, calls.size)
    }

    @Test
    fun aLeaveWhileTheCodeIsCheckedOrTheCallMadeEndsIt() {
        show()
        session.join(TOKEN)
        session.leave()
        scheduler.advance(10_000)
        assertTrue(calls.isEmpty())
        session.join(TOKEN)
        scheduler.advance()
        session.leave()
        assertTrue(calls.single().closed)
        scheduler.advance(60_000)
        assertEquals(1, calls.size)
        assertEquals(RigSession.State.LEFT, session.state)
    }

    // ---- The signaling's documents ----

    private val heard = ArrayList<String>()

    private fun signaling() =
        PeerSignaling(
            store,
            scheduler,
            "ada",
            "newest",
            "peer-1",
            Pairing.hash(TOKEN),
            object : PeerSignaling.Listener {
                override fun onAnswer(sdp: String) {
                    heard += "answer $sdp"
                }

                override fun onCandidate(candidate: IceCandidate) {
                    heard += "candidate ${candidate.candidate} ${candidate.sdpMid} ${candidate.sdpMLineIndex}"
                }

                override fun onClosed(reason: String) {
                    heard += "closed: $reason"
                }

                override fun onError(message: String) {
                    heard += "error: $message"
                }
            },
        )

    @Test
    fun theOfferMakesThePeerAsTheRulesTakeIt() {
        val signaling = signaling()
        // A candidate that comes first waits for the peer it belongs to.
        signaling.sendCandidate(IceCandidate("candidate:1", "0", 0))
        assertTrue(store.writes.isEmpty())
        signaling.sendOffer("v=0 one")
        assertEquals(listOf("create", "candidate"), store.writes)
        assertEquals(
            mapOf(
                "schema" to 1,
                "owner" to "ada",
                "role" to "camera",
                "createdMs" to scheduler.wallMs(),
                "tokenHash" to Pairing.hash(TOKEN),
                "offer" to mapOf("type" to "offer", "sdp" to "v=0 one"),
                "answer" to null,
                "state" to "offered",
            ),
            store.peers["peer-1"],
        )
        assertEquals(
            mapOf("candidate" to "candidate:1", "sdpMid" to "0", "sdpMLineIndex" to 0, "createdMs" to scheduler.wallMs()),
            store.candidates.single(),
        )
    }

    @Test
    fun theAnswerAndTheCandidatesComeOnceAndARestartAsksAgain() {
        store.hostCandidates +=
            Document("c1", mapOf("candidate" to "candidate:9", "sdpMid" to "0", "sdpMLineIndex" to 0L, "createdMs" to 1L))
        val signaling = signaling()
        signaling.sendOffer("one")
        scheduler.advance()
        val answer = mapOf("answer" to mapOf("type" to "answer", "sdp" to "A"), "state" to "answered")
        store.change("peer-1", answer)
        store.change("peer-1", answer)
        scheduler.advance()
        assertEquals(listOf("candidate candidate:9 0 0", "answer A"), heard)
        // The same offer again writes nothing: it would take the host's answer away.
        signaling.sendOffer("one")
        assertEquals(1, store.writes.size)
        signaling.sendOffer("two")
        assertEquals("update [answer, offer, state]", store.writes.last())
        assertNull(store.peers.getValue("peer-1")["answer"])
        store.change("peer-1", mapOf("answer" to mapOf("type" to "answer", "sdp" to "B"), "state" to "answered"))
        scheduler.advance()
        assertEquals("answer B", heard.last())
    }

    @Test
    fun theHostsEndIsHeardAndThePhonesIsWritten() {
        val signaling = signaling()
        signaling.sendOffer("one")
        scheduler.advance()
        signaling.close()
        assertEquals("closed", store.peers.getValue("peer-1")["state"])
        scheduler.advance()
        assertTrue(heard.isEmpty())

        val other = signaling()
        other.sendOffer("two")
        scheduler.advance()
        store.change("peer-1", null)
        scheduler.advance()
        assertEquals(listOf("closed: the documents are gone"), heard)
        val writes = store.writes.size
        other.close()
        assertEquals("there is nothing left to mark", writes, store.writes.size)
    }

    @Test
    fun aRefusedWriteIsAnError() {
        store.refusal = IllegalStateException("PERMISSION_DENIED")
        signaling().sendOffer("one")
        scheduler.advance()
        assertEquals(listOf("error: the offer could not be written: PERMISSION_DENIED"), heard)
    }

    private companion object {
        const val TOKEN = "7R2KQ9WX"
        val CAMERA =
            mapOf(
                "label" to "phone-rear",
                "local" to true,
                "facing" to "environment",
                "deviceLabel" to "camera2 0, facing back",
                "settings" to mapOf("frameRate" to 120),
                "capabilities" to emptyMap<String, Any?>(),
                "constraints" to emptyMap<String, Any?>(),
                "crop" to null,
                "mode" to "full",
            )
    }
}
