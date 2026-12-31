package io.github.shermam.cubetrace.camera

import android.os.SystemClock

/** The phone's two clocks: the boot clock, which this app's times are on, and the monotonic one. */
object PhoneClock {
    /**
     * `elapsedRealtimeNanos − nanoTime`, what the phone has slept since it booted, from the closest of some
     * readings of the two.
     */
    fun sleptNs(): Long {
        var best = Long.MAX_VALUE
        var difference = 0L
        repeat(10) {
            val before = System.nanoTime()
            val boot = SystemClock.elapsedRealtimeNanos()
            val after = System.nanoTime()
            if (after - before < best) {
                best = after - before
                difference = boot - (before + after) / 2
            }
        }
        return difference
    }
}
