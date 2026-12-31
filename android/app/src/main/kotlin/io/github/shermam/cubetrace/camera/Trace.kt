package io.github.shermam.cubetrace.camera

import android.util.Log

/** The capture's milestones in logcat: `adb logcat -s cubetrace`. */
object Trace {
    private const val TAG = "cubetrace"

    fun i(line: String) {
        Log.i(TAG, line)
    }
}
