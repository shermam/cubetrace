package io.github.shermam.cubetrace.camera

import android.content.Context
import android.os.Build
import io.github.shermam.cubetrace.camera.core.AppBuild
import io.github.shermam.cubetrace.camera.core.CaptureMode
import io.github.shermam.cubetrace.camera.core.DayCount
import io.github.shermam.cubetrace.camera.core.EncoderChoice
import java.util.UUID

/** What the app keeps in its preferences: the encoder's settings, and who this phone is. */
class Settings(context: Context) {
    private val store = context.getSharedPreferences("settings", Context.MODE_PRIVATE)

    fun encoder(mode: CaptureMode): EncoderChoice {
        val default = EncoderChoice.default(mode)
        return EncoderChoice(store.getBoolean(HEVC, default.hevc), store.getInt(mbps(mode), default.mbps))
    }

    fun setEncoder(mode: CaptureMode, choice: EncoderChoice) {
        store.edit().putBoolean(HEVC, choice.hevc).putInt(mbps(mode), choice.mbps).apply()
    }

    /** A UUID made once per installation; whole, it goes to the host alone (`hello`), to be known by; the events have its first eight digits. */
    val installationId: String by lazy {
        store.getString(INSTALLATION, null)
            ?: UUID.randomUUID().toString().also { store.edit().putString(INSTALLATION, it).apply() }
    }

    /** The phone's name, its model unless one was kept. */
    val deviceName: String get() = store.getString(DEVICE_NAME, null) ?: Build.MODEL.orEmpty()

    /** The build that ran at the last start; null at the first. */
    var lastBuild: AppBuild?
        get() = store.getString(VERSION, null)?.let { AppBuild(it, store.getString(COMMIT, null).orEmpty()) }
        set(build) = store.edit().putString(VERSION, build?.version).putString(COMMIT, build?.commit).apply()

    /** The events written on the last day one was. */
    var dayCount: DayCount
        get() = DayCount(store.getString(EVENTS_DAY, null).orEmpty(), store.getInt(EVENTS, 0))
        set(count) = store.edit().putString(EVENTS_DAY, count.day).putInt(EVENTS, count.events).apply()

    private fun mbps(mode: CaptureMode) = "mbps.${mode.height}p${mode.fps}"

    private companion object {
        const val HEVC = "hevc"
        const val INSTALLATION = "installationId"
        const val DEVICE_NAME = "deviceName"
        const val VERSION = "lastVersion"
        const val COMMIT = "lastCommit"
        const val EVENTS_DAY = "eventsDay"
        const val EVENTS = "events"
    }
}
