package io.github.shermam.cubetrace.camera.core

/**
 * A battery this warm, °C, is a hot phone whatever Android's thermal status says: the Moto g60's battery went
 * to 54.8 °C on its charger with the status at `none` all along (docs/DEVICES.md).
 */
const val HOT_BATTERY_CELSIUS = 45.0

/** From this thermal status on (`THERMAL_STATUS_MODERATE`) the phone holds itself back. */
const val THERMAL_MODERATE = 2

fun hotBattery(celsius: Double?): Boolean = celsius != null && celsius >= HOT_BATTERY_CELSIUS

/** `state`'s `thermal`: the phone's own status, or a battery over the limit. */
fun thermalHint(status: Int, batteryCelsius: Double?): String =
    if (status >= THERMAL_MODERATE || hotBattery(batteryCelsius)) "throttled" else "ok"
