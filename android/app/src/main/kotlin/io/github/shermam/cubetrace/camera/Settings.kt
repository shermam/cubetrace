package io.github.shermam.cubetrace.camera

import android.content.Context
import io.github.shermam.cubetrace.camera.core.CaptureMode
import io.github.shermam.cubetrace.camera.core.EncoderChoice

/** The encoder's settings, kept in the app's preferences. */
class Settings(context: Context) {
    private val store = context.getSharedPreferences("settings", Context.MODE_PRIVATE)

    fun encoder(mode: CaptureMode): EncoderChoice {
        val default = EncoderChoice.default(mode)
        return EncoderChoice(store.getBoolean(HEVC, default.hevc), store.getInt(mbps(mode), default.mbps))
    }

    fun setEncoder(mode: CaptureMode, choice: EncoderChoice) {
        store.edit().putBoolean(HEVC, choice.hevc).putInt(mbps(mode), choice.mbps).apply()
    }

    private fun mbps(mode: CaptureMode) = "mbps.${mode.height}p${mode.fps}"

    private companion object {
        const val HEVC = "hevc"
    }
}
