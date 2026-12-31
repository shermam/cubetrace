package io.github.shermam.cubetrace.camera.core

import kotlin.math.abs

/** What a measured capture result says of the 3A; the states are Camera2's numbers. */
data class Readings3A(
    val exposureMs: Double?,
    val iso: Int?,
    val focusDioptres: Double?,
    val afMode: Int?,
    val afState: Int?,
    val aeState: Int?,
    val awbState: Int?,
) {
    /** The device says that its exposure is locked, whatever was asked. */
    val aeLocked: Boolean? get() = aeState?.let { it == AE_STATE_LOCKED }

    companion object {
        const val AF_MODE_OFF = 0
        const val AF_STATE_PASSIVE_FOCUSED = 2
        const val AF_STATE_FOCUSED_LOCKED = 4
        const val AF_STATE_NOT_FOCUSED_LOCKED = 5
        const val AE_STATE_LOCKED = 3
    }
}

/**
 * Locks the focus, the exposure and the white balance, and finds out how far the camera obeys.
 *
 * The focus goes in steps, each judged by the capture results: wait for the continuous autofocus to
 * settle; trigger it, which holds it; then ask for the autofocus off at the distance it settled at. A
 * high-speed session does not promise that last one, so a camera that refuses it, or whose results go on
 * saying another mode, gets the trigger again. The exposure and the white balance are locked from the
 * trigger on, in every request.
 *
 * Holds no camera: each call gives what to send, if anything.
 */
class LockControl {
    enum class Stage {
        UNLOCKED,
        SETTLING,
        TRIGGERED,
        TRYING_MANUAL,
        TRIGGERED_AGAIN,

        /** The autofocus is off, at a fixed distance. */
        MANUAL,

        /** The autofocus holds after its trigger. */
        HELD,

        /** The camera obeyed neither: only the exposure and the white balance may be locked. */
        NOT_HELD,
        ;

        val locked: Boolean get() = this != UNLOCKED
        val settled: Boolean get() = this == MANUAL || this == HELD || this == NOT_HELD
    }

    sealed interface Send {
        /** The 3A in auto again, the autofocus's hold cancelled. */
        data object Auto : Send

        /** The trigger once, then continuous autofocus with the exposure and the white balance locked. */
        data object Trigger : Send

        /** The autofocus off at a distance, the exposure and the white balance locked. */
        data class Manual(val dioptres: Double) : Send
    }

    /** What to send, if anything, and what to say, if anything. */
    data class Step(val send: Send? = null, val say: String? = null)

    var stage = Stage.UNLOCKED
        private set
    private var sinceNs = 0L
    private var distance: Double? = null
    private var movedSaid = false

    fun lock(nowNs: Long): Step {
        if (stage.locked) return Step()
        distance = null
        movedSaid = false
        enter(Stage.SETTLING, nowNs)
        return Step(say = "lock: waiting for the autofocus to settle")
    }

    fun unlock(nowNs: Long): Step {
        if (!stage.locked) return Step()
        enter(Stage.UNLOCKED, nowNs)
        return Step(Send.Auto, "unlock: focus, exposure and white balance in auto")
    }

    /** The camera threw at [Send.Manual]. */
    fun refused(why: String?, nowNs: Long): Step = again("the camera refuses the autofocus off ($why)", nowNs)

    fun onResult(readings: Readings3A, nowNs: Long): Step {
        val late = nowNs - sinceNs > LIMIT_NS
        val focus = readings.focusDioptres
        return when (stage) {
            Stage.UNLOCKED -> Step()
            Stage.SETTLING -> {
                val settled = readings.afState == Readings3A.AF_STATE_PASSIVE_FOCUSED
                if (!settled && !late) return Step()
                enter(Stage.TRIGGERED, nowNs)
                Step(Send.Trigger, "lock: autofocus ${if (settled) "settled" else "not settled in time"}, triggered")
            }
            Stage.TRIGGERED -> {
                if (!holds(readings) && !late) return Step()
                if (focus == null) return settle(holds(readings), null, nowNs)
                distance = focus
                enter(Stage.TRYING_MANUAL, nowNs)
                Step(
                    Send.Manual(focus),
                    "lock: ${if (holds(readings)) "the autofocus holds" else "the trigger was not answered"}; " +
                        "trying the autofocus off at ${decimal(focus, 2)} dioptres",
                )
            }
            Stage.TRYING_MANUAL ->
                when {
                    readings.afMode == Readings3A.AF_MODE_OFF -> {
                        enter(Stage.MANUAL, nowNs)
                        Step(say = "locked: manual focus, the results say autofocus OFF")
                    }
                    late -> again("the results still say autofocus mode ${readings.afMode}", nowNs)
                    else -> Step()
                }
            Stage.TRIGGERED_AGAIN ->
                if (holds(readings) || late) settle(holds(readings), focus, nowNs) else Step()
            Stage.MANUAL, Stage.HELD -> watch(focus)
            Stage.NOT_HELD -> Step()
        }
    }

    private fun again(why: String, nowNs: Long): Step {
        if (stage != Stage.TRYING_MANUAL) return Step()
        enter(Stage.TRIGGERED_AGAIN, nowNs)
        return Step(Send.Trigger, "lock: $why; back to the trigger")
    }

    private fun settle(held: Boolean, focus: Double?, nowNs: Long): Step {
        distance = focus
        enter(if (held) Stage.HELD else Stage.NOT_HELD, nowNs)
        return Step(
            say =
                if (held) {
                    "locked: the autofocus holds after its trigger"
                } else {
                    "NOT locked: the autofocus answers neither OFF nor its trigger"
                },
        )
    }

    /** Whether the lens stays where it was locked: said once when it does not. */
    private fun watch(focus: Double?): Step {
        val locked = distance
        if (movedSaid || focus == null || locked == null || abs(focus - locked) <= MOVED_DIOPTRES) return Step()
        movedSaid = true
        return Step(
            say = "the focus MOVED while locked: from ${decimal(locked, 2)} to ${decimal(focus, 2)} dioptres",
        )
    }

    private fun holds(readings: Readings3A) =
        readings.afState == Readings3A.AF_STATE_FOCUSED_LOCKED ||
            readings.afState == Readings3A.AF_STATE_NOT_FOCUSED_LOCKED

    private fun enter(next: Stage, nowNs: Long) {
        stage = next
        sinceNs = nowNs
    }

    private companion object {
        /** How long each step may take to show in the results. */
        const val LIMIT_NS = 3_000_000_000L
        const val MOVED_DIOPTRES = 0.25
    }
}
