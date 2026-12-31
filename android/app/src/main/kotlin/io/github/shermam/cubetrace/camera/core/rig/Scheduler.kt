package io.github.shermam.cubetrace.camera.core.rig

/** Stops what it was given for; more than once is no more than once. */
fun interface Cancel {
    fun cancel()
}

/**
 * The one thread the pairing and its connection live on, with its two clocks. Every callback of what the
 * rig's classes are given (the signaling, the connection, the cuts) comes back through [post].
 */
interface Scheduler {
    /** The phone's clock (docs/RTC.md §4): since its boot, sleep included, ms. */
    fun nowMs(): Double

    /** Ms since 1970, for the documents and the pairing's expiry alone. */
    fun wallMs(): Long

    fun post(task: () -> Unit)

    fun later(delayMs: Long, task: () -> Unit): Cancel
}
