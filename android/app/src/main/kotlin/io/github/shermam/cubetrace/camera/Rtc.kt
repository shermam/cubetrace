package io.github.shermam.cubetrace.camera

import android.content.Context
import android.os.SystemClock
import io.github.shermam.cubetrace.camera.core.rig.Channel
import io.github.shermam.cubetrace.camera.core.rig.Connection
import io.github.shermam.cubetrace.camera.core.rig.Connector
import io.github.shermam.cubetrace.camera.core.rig.Control
import io.github.shermam.cubetrace.camera.core.rig.Frame
import io.github.shermam.cubetrace.camera.core.rig.IceCandidate
import io.github.shermam.cubetrace.camera.core.rig.Message
import io.github.shermam.cubetrace.camera.core.rig.PeerSignaling
import io.github.shermam.cubetrace.camera.core.rig.Protocol
import io.github.shermam.cubetrace.camera.core.rig.ProtocolError
import io.github.shermam.cubetrace.camera.core.rig.Scheduler
import io.github.shermam.cubetrace.camera.core.rig.pong
import org.webrtc.DataChannel
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import java.nio.ByteBuffer
import java.util.concurrent.locks.ReentrantReadWriteLock
import org.webrtc.IceCandidate as RtcCandidate

/** The connections with the host, over libwebrtc: one data channel each, and no media (docs/RTC.md §2, §12). */
class RtcConnector(private val context: Context, private val scheduler: Scheduler) : Connector {
    /** Made at the first connection: an app that never pairs loads no WebRTC. */
    private val factory: PeerConnectionFactory by lazy {
        PeerConnectionFactory.initialize(
            PeerConnectionFactory.InitializationOptions.builder(context).createInitializationOptions(),
        )
        PeerConnectionFactory.builder().createPeerConnectionFactory()
    }

    override fun connect(
        signaling: (PeerSignaling.Listener) -> PeerSignaling,
        listener: Connection.Listener,
    ): Connection = RtcConnection(factory, scheduler, signaling, listener)
}

/**
 * The caller's end, as `WebRtcTransport` of packages/rtc/src/webrtc.ts: it makes the channel and the offer,
 * takes the answer and the candidates as they come, and restarts ICE when the connection fails.
 *
 * It lives on the scheduler's thread; libwebrtc calls on threads of its own. A ping is answered there and
 * then, so that nothing the app does stands between a ping and its two times.
 */
private class RtcConnection(
    factory: PeerConnectionFactory,
    private val scheduler: Scheduler,
    makeSignaling: (PeerSignaling.Listener) -> PeerSignaling,
    private val listener: Connection.Listener,
) : Connection {
    private val signaling = makeSignaling(Signals())
    private val peer: PeerConnection
    private val data: DataChannel
    private val wire = Wire()
    private var ended = false
    private var answered = false
    private val held = ArrayList<IceCandidate>()

    override val channel: Channel get() = wire

    init {
        val stun = PeerConnection.IceServer.builder(STUN).createIceServer()
        val configuration = PeerConnection.RTCConfiguration(listOf(stun))
        configuration.sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
        peer = checkNotNull(factory.createPeerConnection(configuration, PeerEvents())) { "No peer connection." }
        // Reliable and ordered, which is what an Init says by default; making it asks for the offer.
        data = peer.createDataChannel(LABEL, DataChannel.Init())
        data.registerObserver(wire)
    }

    override fun close() {
        if (ended) return
        ended = true
        wire.shut()
        data.unregisterObserver()
        data.close()
        peer.close()
        data.dispose()
        peer.dispose()
        signaling.close()
    }

    private fun end(reason: String) {
        if (ended) return
        close()
        listener.onEnded(reason)
    }

    /** Runs [task] on the scheduler's thread, unless the connection ended meanwhile. */
    private fun live(task: () -> Unit) = scheduler.post { if (!ended) task() }

    private fun offer() {
        peer.createOffer(
            Described("the offer") { made ->
                peer.setLocalDescription(Described("the offer") { signaling.sendOffer(made!!.description) }, made)
            },
            MediaConstraints(),
        )
    }

    private inner class Signals : PeerSignaling.Listener {
        override fun onAnswer(sdp: String) {
            if (ended) return
            wire.maxMessageSize = MAX_MESSAGE_SIZE.find(sdp)?.groupValues?.get(1)?.toLongOrNull()?.takeIf { it > 0 }
            peer.setRemoteDescription(
                Described("the answer") {
                    answered = true
                    held.forEach(::add)
                    held.clear()
                },
                SessionDescription(SessionDescription.Type.ANSWER, sdp),
            )
        }

        override fun onCandidate(candidate: IceCandidate) {
            if (ended) return
            if (answered) add(candidate) else held += candidate
        }

        private fun add(candidate: IceCandidate) {
            // One of an older description, after an ICE restart, is refused, which does no harm.
            peer.addIceCandidate(RtcCandidate(candidate.sdpMid, candidate.sdpMLineIndex ?: 0, candidate.candidate))
        }

        override fun onClosed(reason: String) = end("the signaling closed: $reason")

        override fun onError(message: String) = end(message)
    }

    private inner class PeerEvents : PeerConnection.Observer {
        override fun onIceCandidate(candidate: RtcCandidate) =
            live { signaling.sendCandidate(IceCandidate(candidate.sdp, candidate.sdpMid, candidate.sdpMLineIndex)) }

        override fun onRenegotiationNeeded() = live(::offer)

        override fun onConnectionChange(state: PeerConnection.PeerConnectionState) =
            live {
                when (state) {
                    // A new offer through the same signaling, which the host answers.
                    PeerConnection.PeerConnectionState.FAILED -> peer.restartIce()
                    PeerConnection.PeerConnectionState.CLOSED -> end("the peer connection closed")
                    else -> Unit
                }
            }

        override fun onSignalingChange(state: PeerConnection.SignalingState) = Unit

        override fun onIceConnectionChange(state: PeerConnection.IceConnectionState) = Unit

        override fun onIceConnectionReceivingChange(receiving: Boolean) = Unit

        override fun onIceGatheringChange(state: PeerConnection.IceGatheringState) = Unit

        override fun onIceCandidatesRemoved(candidates: Array<out RtcCandidate>) = Unit

        override fun onAddStream(stream: MediaStream) = Unit

        override fun onRemoveStream(stream: MediaStream) = Unit

        override fun onDataChannel(channel: DataChannel) = Unit
    }

    /** A step of the descriptions: [then] on the scheduler's thread, or the connection's end. */
    private inner class Described(
        private val what: String,
        private val then: (SessionDescription?) -> Unit,
    ) : SdpObserver {
        override fun onCreateSuccess(description: SessionDescription) = live { then(description) }

        override fun onSetSuccess() = live { then(null) }

        override fun onCreateFailure(error: String?) = live { end("$what could not be made: $error") }

        override fun onSetFailure(error: String?) = live { end("$what could not be taken: $error") }
    }

    /**
     * The data channel, for any thread. Its native half must not be called once it is disposed of, nor may a
     * callback of libwebrtc ever wait for a thread that waits for libwebrtc: so a call is made under the read
     * lock, taken without waiting, and [shut] waits for the calls under way, not for the callbacks.
     */
    private inner class Wire : DataChannel.Observer, Channel {
        private val lock = ReentrantReadWriteLock()
        private var shut = false

        @Volatile private var state = DataChannel.State.CONNECTING

        @Volatile override var maxMessageSize: Long? = null

        override val open: Boolean get() = state == DataChannel.State.OPEN

        override val bufferedAmount: Long get() = use(0L) { data.bufferedAmount() }

        override fun send(message: Message): Boolean {
            if (!open) return false
            val buffer =
                when (val frame = Protocol.encode(message)) {
                    is Frame.Text -> DataChannel.Buffer(ByteBuffer.wrap(frame.text.toByteArray()), false)
                    is Frame.Binary -> DataChannel.Buffer(ByteBuffer.wrap(frame.bytes), true)
                }
            return use(false) { data.send(buffer) }
        }

        fun shut() {
            state = DataChannel.State.CLOSED
            lock.writeLock().lock()
            shut = true
            lock.writeLock().unlock()
        }

        private fun <T> use(otherwise: T, call: () -> T): T {
            if (!lock.readLock().tryLock()) return otherwise
            try {
                return if (shut) otherwise else call()
            } finally {
                lock.readLock().unlock()
            }
        }

        override fun onBufferedAmountChange(previousAmount: Long) = listener.onRoom()

        override fun onStateChange() {
            val now = use(DataChannel.State.CLOSED) { data.state() }
            state = now
            when (now) {
                DataChannel.State.OPEN -> live(listener::onOpen)
                DataChannel.State.CLOSED -> live { end("the data channel closed") }
                else -> Unit
            }
        }

        override fun onMessage(buffer: DataChannel.Buffer) {
            val receivedMs = SystemClock.elapsedRealtimeNanos() / 1e6
            // The buffer is libwebrtc's, and only for this call.
            val bytes = ByteArray(buffer.data.remaining()).also(buffer.data::get)
            val frame = if (buffer.binary) Frame.Binary(bytes) else Frame.Text(bytes.decodeToString())
            val message =
                try {
                    Protocol.decode(frame)
                } catch (e: ProtocolError) {
                    return Trace.i("rig: a frame was not a message: ${e.message}")
                }
            if (message is Control && message.type == "ping") {
                send(pong(message, receivedMs) { SystemClock.elapsedRealtimeNanos() / 1e6 })
            } else {
                live { listener.onMessage(message) }
            }
        }
    }

    private companion object {
        /** Google's, the one server; no relay: the two devices are on one network. */
        const val STUN = "stun:stun.l.google.com:19302"
        const val LABEL = "cubetrace"
        val MAX_MESSAGE_SIZE = Regex("a=max-message-size:(\\d+)")
    }
}
