package io.github.shermam.cubetrace.camera.core

import io.github.shermam.cubetrace.camera.core.LockControl.Send
import io.github.shermam.cubetrace.camera.core.LockControl.Stage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LockControlTest {
    private val second = 1_000_000_000L
    private val lock = LockControl()

    private fun result(afState: Int, focus: Double? = 5.0, afMode: Int = 3) =
        Readings3A(8.23, 1600, focus, afMode, afState, 2, 2)

    /** Through the trigger's hold at 5 dioptres, to the try of the manual focus. */
    private fun toManual() {
        assertNull(lock.lock(0).send)
        assertNull(lock.onResult(result(afState = 1), second).send)
        assertEquals(Send.Trigger, lock.onResult(result(afState = 2), 2 * second).send)
        // Results from before the trigger are still coming.
        assertNull(lock.onResult(result(afState = 2), 2 * second + 1).send)
        assertEquals(Send.Manual(5.0), lock.onResult(result(afState = 4), 3 * second).send)
        assertEquals(Stage.TRYING_MANUAL, lock.stage)
    }

    @Test
    fun aCameraThatTakesTheManualFocusKeepsIt() {
        toManual()
        assertEquals(LockControl.Step(), lock.onResult(result(afState = 4), 3 * second + 1))
        assertTrue(lock.onResult(result(afState = 0, afMode = 0), 4 * second).say!!.startsWith("locked: manual"))
        assertEquals(Stage.MANUAL, lock.stage)
        assertEquals(LockControl.Step(), lock.onResult(result(afState = 0, afMode = 0), 60 * second))
    }

    @Test
    fun aCameraThatIgnoresItGetsTheTriggerAgain() {
        toManual()
        assertEquals(LockControl.Step(), lock.onResult(result(afState = 4), 5 * second))
        assertEquals(Send.Trigger, lock.onResult(result(afState = 4), 7 * second).send)
        lock.onResult(result(afState = 4), 8 * second)
        assertEquals(Stage.HELD, lock.stage)
    }

    @Test
    fun aCameraThatRefusesItGetsTheTriggerAgain() {
        toManual()
        assertEquals(Send.Trigger, lock.refused("no such mode", 3 * second).send)
        lock.onResult(result(afState = 5), 4 * second)
        assertEquals(Stage.HELD, lock.stage)
    }

    @Test
    fun aCameraThatObeysNothingIsSaid() {
        lock.lock(0)
        assertEquals(Send.Trigger, lock.onResult(result(afState = 1), 4 * second).send)
        assertEquals(Send.Manual(5.0), lock.onResult(result(afState = 1), 8 * second).send)
        assertEquals(Send.Trigger, lock.onResult(result(afState = 1), 12 * second).send)
        assertTrue(lock.onResult(result(afState = 1), 16 * second).say!!.startsWith("NOT locked"))
        assertEquals(Stage.NOT_HELD, lock.stage)
    }

    @Test
    fun aLensThatMovesWhileLockedIsSaidOnce() {
        toManual()
        lock.onResult(result(afState = 0, afMode = 0), 4 * second)
        assertNull(lock.onResult(result(afState = 0, focus = 5.2, afMode = 0), 5 * second).say)
        assertEquals(
            "the focus MOVED while locked: from 5 to 14.29 dioptres",
            lock.onResult(result(afState = 0, focus = 14.29, afMode = 0), 6 * second).say,
        )
        assertNull(lock.onResult(result(afState = 0, focus = 2.0, afMode = 0), 7 * second).say)
    }

    @Test
    fun unlockingWorksFromAnyStageAndOnlyWhenLocked() {
        assertEquals(LockControl.Step(), lock.unlock(0))
        lock.lock(0)
        assertEquals(Send.Auto, lock.unlock(1).send)
        assertEquals(LockControl.Step(), lock.onResult(result(afState = 2), 2))
        toManual()
        assertEquals(LockControl.Step(), lock.lock(4 * second))
        assertEquals(Send.Auto, lock.unlock(5 * second).send)
        assertEquals(Stage.UNLOCKED, lock.stage)
    }
}
