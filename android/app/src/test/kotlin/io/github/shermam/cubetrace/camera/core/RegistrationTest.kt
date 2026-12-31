package io.github.shermam.cubetrace.camera.core

import org.junit.Assert.assertEquals
import org.junit.Test

class RegistrationTest {
    /** Throws as `PowerManager` does: at a second add, and at the removal of what is not there. */
    private class Platform {
        private var listening = false
        val calls = mutableListOf<String>()

        fun add() {
            require(!listening) { "Listener already registered." }
            listening = true
            calls += "add"
        }

        fun remove() {
            require(listening) { "Listener was not added" }
            listening = false
            calls += "remove"
        }
    }

    private val platform = Platform()
    private val registration = Registration(platform::add, platform::remove)

    @Test
    fun closingAndThenBeingClosedRemovesOnce() {
        registration.register()
        registration.unregister()
        registration.unregister()
        assertEquals(listOf("add", "remove"), platform.calls)
    }

    @Test
    fun closedBeforeItWasAddedRemovesNothing() {
        registration.unregister()
        assertEquals(emptyList<String>(), platform.calls)
        registration.register()
        registration.register()
        assertEquals(listOf("add"), platform.calls)
    }
}
