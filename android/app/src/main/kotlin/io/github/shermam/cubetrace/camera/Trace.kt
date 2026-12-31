package io.github.shermam.cubetrace.camera

import android.content.Context
import android.os.Process
import android.util.Log
import io.github.shermam.cubetrace.camera.core.LogFile
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * The app's milestones and errors, in logcat (`adb logcat -s cubetrace`) and in a file of this start,
 * which goes to the account's diagnostics. Never the account's email here, nor anything that identifies.
 */
object Trace {
    private const val TAG = "cubetrace"

    // Its own thread: the camera's and the encoder's must not wait for the storage.
    private val worker by lazy { Worker("trace", Process.THREAD_PRIORITY_BACKGROUND) }

    @Volatile private var log: LogFile? = null

    /** Where the logs of the last starts are. */
    fun dir(context: Context) = File(context.getExternalFilesDir(null) ?: context.filesDir, "logs")

    /** Once, as the process starts: the file is `log-<start>.txt` in [dir]. */
    fun open(context: Context, start: String) {
        worker.post { log = LogFile(dir(context), start) }
    }

    fun i(line: String) {
        Log.i(TAG, line)
        val now = Date()
        worker.post { log?.line("${SimpleDateFormat("HH:mm:ss.SSS", Locale.ROOT).format(now)} $line") }
    }

    /** Copies the log so far into [folder]. */
    fun copyTo(folder: File) {
        worker.call {
            log?.file?.takeIf { it.exists() }?.let { it.copyTo(File(folder, it.name), overwrite = true) }
        }
    }
}
