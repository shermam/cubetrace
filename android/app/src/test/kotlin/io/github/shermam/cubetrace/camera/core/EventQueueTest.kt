package io.github.shermam.cubetrace.camera.core

import io.github.shermam.cubetrace.camera.core.EventQueue.Due
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class EventQueueTest {
    private val device = EventDevice("moto g60", "0a1b2c3d", "motorola moto g60")
    private var saved = DayCount("", 0)
    private var made = 0

    private fun queue(cap: Int = EventQueue.DAY_CAP) = EventQueue(saved, { saved = it }, cap)

    private fun event(kind: String = "camera.on") =
        cloudEvent(1_798_675_200_000L + made, kind, AppBuild("0.5.0", "abc1234"), device, emptyMap(), suffix = made++)

    @Test
    fun aBatchGoesSoonAfterItsFirstEventAndAtOnceAt20() {
        val queue = queue().apply { signedIn = true }
        assertEquals(Due.SOON, queue.add(event()))
        repeat(18) { assertEquals(Due.WAIT, queue.add(event())) }
        assertEquals(Due.NOW, queue.add(event()))
        assertEquals(listOf(20), queue.take("2026-12-31").map { it.size })
        assertEquals(DayCount("2026-12-31", 20), saved)
        assertEquals(0, queue.size)
        assertEquals(Due.SOON, queue.add(event()))
    }

    @Test
    fun inTheBackgroundNothingWaits() {
        val queue = queue().apply { signedIn = true }
        queue.background = true
        assertEquals(Due.NOW, queue.add(event()))
    }

    @Test
    fun signedOutTheLast500WaitForASignIn() {
        val queue = queue()
        val events = List(530) { event() }
        events.forEach { assertEquals(Due.WAIT, queue.add(it)) }
        assertTrue(queue.take("2026-12-31").isEmpty())
        assertEquals(500, queue.size)
        queue.signedIn = true
        val batches = queue.take("2026-12-31")
        assertEquals(events.drop(30).map { it.id }, batches.flatten().map { it.id })
        assertTrue(batches.all { it.size <= 20 })
    }

    @Test
    fun pastTheDaysCapOnlyTheErrorsGoAcrossStartsUntilTheNextDay() {
        val first = queue(cap = 3).apply { signedIn = true }
        repeat(4) { first.add(event()) }
        first.add(event("error.app"))
        assertEquals(listOf("camera.on", "camera.on", "camera.on", "error.app"), first.kinds("2026-12-31"))

        val next = queue(cap = 3).apply { signedIn = true }
        next.add(event())
        next.add(event("error.app"))
        assertEquals(listOf("error.app"), next.kinds("2026-12-31"))
        next.add(event())
        assertEquals(listOf("camera.on"), next.kinds("2027-01-01"))
        assertEquals(DayCount("2027-01-01", 1), saved)
    }

    private fun EventQueue.kinds(day: String) = take(day).flatten().map { it.kind }
}
