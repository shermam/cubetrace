package io.github.shermam.cubetrace.camera

import android.app.Application
import java.io.File

/** The process: its log and its diagnostics outlive the screen, which only shows them. */
class CameraApp : Application() {
    lateinit var diagnostics: Diagnostics
        private set

    override fun onCreate() {
        super.onCreate()
        val start = CaptureEngine.stamp()
        Trace.open(File(getExternalFilesDir(null) ?: filesDir, "logs"), start)
        Trace.i("cubetrace camera ${CaptureEngine.BUILD.version} (${CaptureEngine.BUILD.commit})")
        diagnostics = Diagnostics(this, start)
    }
}
