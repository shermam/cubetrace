package io.github.shermam.cubetrace.camera.core.rig

/** A clock that a test moves by hand, with the tasks that wait for it, all on the test's thread. */
class FakeScheduler(private var ms: Double = 5_000_000.0) : Scheduler {
    private class Waiting(val at: Double, val order: Int, val task: () -> Unit)

    private val waiting = ArrayList<Waiting>()
    private var made = 0

    override fun nowMs() = ms

    override fun wallMs() = WALL_MS + ms.toLong()

    override fun post(task: () -> Unit) {
        synchronized(waiting) { waiting += Waiting(ms, made++, task) }
    }

    override fun later(delayMs: Long, task: () -> Unit): Cancel {
        val entry = Waiting(ms + delayMs, made++, task)
        synchronized(waiting) { waiting += entry }
        return Cancel { synchronized(waiting) { waiting -= entry } }
    }

    /** Moves the clock on by [byMs], running what comes due in its order; 0 runs what was posted. */
    fun advance(byMs: Long = 0) {
        val until = ms + byMs
        while (true) {
            val next =
                synchronized(waiting) {
                    waiting.filter { it.at <= until }.minWithOrNull(compareBy({ it.at }, { it.order }))?.also { waiting -= it }
                } ?: break
            ms = maxOf(ms, next.at)
            next.task()
        }
        ms = until
    }

    companion object {
        const val WALL_MS = 1_790_000_000_000L
    }
}

/** A channel that keeps what is sent, and answers with [onSend]. */
class FakeChannel(override val maxMessageSize: Long? = 262_144) : Channel {
    val sent = ArrayList<Message>()

    @Volatile override var open = true

    @Volatile override var bufferedAmount = 0L
    var onSend: (Message) -> Unit = {}

    override fun send(message: Message): Boolean {
        if (!open) return false
        // As it crosses the wire: what cannot be decoded must not have been sent.
        val crossed = Protocol.decode(Protocol.encode(message))
        synchronized(sent) { sent += crossed }
        onSend(crossed)
        return true
    }

    fun of(type: String): List<Control> = synchronized(sent) { sent.filterIsInstance<Control>().filter { it.type == type } }

    val chunks: List<FileChunk> get() = synchronized(sent) { sent.filterIsInstance<FileChunk>() }
}

/** A frame a message of these fields would be, decoded as the phone decodes the host's. */
fun host(type: String, vararg fields: Pair<String, Any?>): Control = Protocol.control(type, *fields)
