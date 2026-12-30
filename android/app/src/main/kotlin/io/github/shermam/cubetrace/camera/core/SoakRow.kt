package io.github.shermam.cubetrace.camera.core

/** A second of a recording: a row of its CSV, and what the screen shows. */
data class SoakRow(
    /** Seconds since the recording started. */
    val second: Int,
    /** The phone's clock (`elapsedRealtimeNanos`) at the row, ms. */
    val bootMs: Double,
    /** The frame rate the measured results' timestamps say. */
    val sensorFps: Double?,
    /** Frames the capture results stand for, and the frames missing between them. */
    val sensorFrames: Int,
    val sensorDropped: Int,
    /** Frames out of the encoder and into the files, and the frames missing between them. */
    val encodedFrames: Int,
    val dropped: Int,
    /** The most frames captured and not encoded yet, at any measured result; null before the match. */
    val queueMax: Int?,
    /** From a measured result reaching the app to its frame out of the encoder, ms. */
    val encoderMs: Reading,
    /** From the sensor's timestamp to the frame out of the encoder, ms: never less than the encoder's own. */
    val sensorToOutputMs: Reading,
    /** `PowerManager.THERMAL_STATUS_*`: 0 none, 1 light, 2 moderate, 3 severe and up. */
    val thermal: Int,
    /** `PowerManager.getThermalHeadroom`: 1 is severe throttling; null when not reported (or not asked). */
    val thermalHeadroom: Double?,
    val batteryPercent: Int?,
    val batteryCelsius: Double?,
    /** Pictures the GL pipeline read back in the second, and what each cost, ms. */
    val readBacks: Int,
    val readBackMs: Reading,
    /** Means over the second's pictures. */
    val picture: PictureMetrics?,
    /** The second's last measured result; null when none came. */
    val readings: Readings3A?,
    /** The longest of the second from a frame out of the encoder to its write into the file, ms. */
    val writeMaxMs: Double?,
) {
    fun csv(): String =
        listOf(
            second.toString(),
            decimal(bootMs, 1),
            cell(sensorFps, 2),
            sensorFrames.toString(),
            sensorDropped.toString(),
            encodedFrames.toString(),
            dropped.toString(),
            queueMax?.toString().orEmpty(),
            cell(encoderMs.median, 1),
            cell(encoderMs.p95, 1),
            cell(sensorToOutputMs.median, 1),
            cell(sensorToOutputMs.p95, 1),
            thermal.toString(),
            thermalName(thermal),
            cell(thermalHeadroom, 2),
            batteryPercent?.toString().orEmpty(),
            cell(batteryCelsius, 1),
            readBacks.toString(),
            cell(readBackMs.median, 2),
            cell(readBackMs.p95, 2),
            cell(picture?.motionMean, 3),
            cell(picture?.motionChanged, 4),
            cell(picture?.sharpness, 1),
            cell(readings?.focusDioptres, 2),
            cell(readings?.exposureMs, 2),
            readings?.iso?.toString().orEmpty(),
            readings?.afState?.toString().orEmpty(),
            when (readings?.aeLocked) {
                true -> "1"
                false -> "0"
                null -> ""
            },
            cell(writeMaxMs, 1),
        ).joinToString(",")

    companion object {
        /** The header; a cell is empty where nothing was measured. */
        const val CSV_HEADER =
            "second,bootMs,sensorFps,sensorFrames,sensorDropped,encodedFrames,dropped,queueMax," +
                "encoderMedianMs,encoderP95Ms,sensorToOutputMedianMs,sensorToOutputP95Ms," +
                "thermal,thermalName,thermalHeadroom,batteryPercent,batteryCelsius," +
                "readBacks,readBackMedianMs,readBackP95Ms," +
                "motionMean,motionChanged,sharpness," +
                "focusDioptres,exposureMs,iso,afState,aeLocked,writeMaxMs"

        private fun cell(value: Double?, digits: Int): String = value?.let { decimal(it, digits) }.orEmpty()
    }
}

fun thermalName(status: Int): String =
    when (status) {
        0 -> "none"
        1 -> "light"
        2 -> "moderate"
        3 -> "severe"
        4 -> "critical"
        5 -> "emergency"
        6 -> "shutdown"
        else -> "unknown"
    }
