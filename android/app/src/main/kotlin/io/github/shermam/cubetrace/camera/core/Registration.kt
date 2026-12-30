package io.github.shermam.cubetrace.camera.core

/**
 * A listener registered once and removed once, however many paths lead to its end: the platform throws
 * at the removal of a listener it does not have (`PowerManager.removeThermalStatusListener`).
 */
class Registration(private val add: () -> Unit, private val remove: () -> Unit) {
    private var registered = false

    fun register() {
        if (registered) return
        add()
        registered = true
    }

    fun unregister() {
        if (!registered) return
        registered = false
        remove()
    }
}
