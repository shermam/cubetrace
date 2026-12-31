package io.github.shermam.cubetrace.camera.core

/** How many events this device wrote on a local day, kept across starts. */
data class DayCount(val day: String, val events: Int)

/**
 * The events between their recording and their batch, as the web app's writer keeps them
 * (docs/DIAGNOSTICS.md): written 5 s after the first, at 20, and at once with the app in the background;
 * kept in memory, the last 500, while nobody is signed in; at most [dayCap] a local day, past which only
 * the errors go. Holds no clock and no thread: the caller schedules what [add] asks. Used from one thread.
 */
class EventQueue(
    private var count: DayCount,
    private val saveCount: (DayCount) -> Unit,
    private val dayCap: Int = DAY_CAP,
) {
    /** When the caller is to write what is queued. */
    enum class Due { NOW, SOON, WAIT }

    private val waiting = ArrayDeque<CloudEvent>()

    var signedIn = false
    var background = false

    val size: Int get() = waiting.size

    fun add(event: CloudEvent): Due {
        if (waiting.size == RING) waiting.removeFirst()
        waiting.addLast(event)
        return when {
            !signedIn -> Due.WAIT
            background || waiting.size >= BATCH -> Due.NOW
            waiting.size == 1 -> Due.SOON
            else -> Due.WAIT
        }
    }

    /** What to write on [today] (the local date), in batches; empties the queue, unless signed out. */
    fun take(today: String): List<List<CloudEvent>> {
        if (!signedIn || waiting.isEmpty()) return emptyList()
        var written = if (count.day == today) count.events else 0
        val going =
            waiting.filter { event ->
                val goes = written < dayCap || event.kind.startsWith("error.")
                if (goes) written += 1
                goes
            }
        waiting.clear()
        count = DayCount(today, written)
        saveCount(count)
        return going.chunked(BATCH)
    }

    companion object {
        const val DAY_CAP = 5_000
        const val BATCH = 20
        const val RING = 500
    }
}
