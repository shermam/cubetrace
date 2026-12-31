package io.github.shermam.cubetrace.camera

import android.app.Application

/** The process: its log, its diagnostics and its place in a rig outlive the screen, which only shows them. */
class CameraApp : Application() {
    lateinit var diagnostics: Diagnostics
        private set

    lateinit var rig: Rig
        private set

    override fun onCreate() {
        super.onCreate()
        val start = CaptureEngine.stamp()
        Trace.open(this, start)
        Trace.i("cubetrace camera ${CaptureEngine.BUILD.version} (${CaptureEngine.BUILD.commit})")
        diagnostics = Diagnostics(this, start)
        rig = Rig(this, diagnostics)
    }
}
