package io.github.shermam.cubetrace.camera.core

/** Gathers a recording's seconds into the facts of `recording.minute` (docs/DIAGNOSTICS.md). */
class MinuteMeter(private val intervalNs: Long) {
    private val rows = ArrayList<SoakRow>()
    private var minute = 0
    private var files = 0
    private var lock = LockControl.Stage.UNLOCKED

    /** Adds a second; gives the minute's facts with its last one. */
    fun add(row: SoakRow, files: Int, lock: LockControl.Stage): Map<String, Any?>? {
        rows += row
        this.files = files
        this.lock = lock
        return if (rows.size == SECONDS) read() else null
    }

    /** The facts of the minute the recording ended in, or null when it had no second yet. */
    fun rest(): Map<String, Any?>? = if (rows.isEmpty()) null else read()

    private fun read(): Map<String, Any?> {
        minute += 1
        val encoded = rows.sumOf { it.encodedFrames }
        val dropped = rows.sumOf { it.dropped }
        val light = LightMeter(intervalNs)
        rows.forEach { light.add(it.readings?.exposureMs, it.readings?.iso) }
        // The surer of the two latencies: from the sensor's timestamp, never less than the encoder's own.
        val latencies = rows.map { it.sensorToOutputMs }.filter { it.p95 != null }.ifEmpty { rows.map { it.encoderMs } }
        val facts =
            mapOf(
                "minute" to minute,
                "seconds" to rows.size,
                "fps" to rows.mapNotNull { it.sensorFps }.let { if (it.isEmpty()) null else rounded(it.average(), 2) },
                "dropped" to dropped,
                "droppedShare" to if (encoded + dropped == 0) null else rounded(dropped.toDouble() / (encoded + dropped), 5),
                "queueMax" to rows.mapNotNull { it.queueMax }.maxOrNull(),
                "latencyP50Ms" to middle(latencies.mapNotNull { it.median }, 1),
                "latencyP95Ms" to middle(latencies.mapNotNull { it.p95 }, 1),
                "thermal" to thermalName(rows.maxOf { it.thermal }),
                "batteryPercent" to rows.last().batteryPercent,
                "batteryCelsius" to rows.mapNotNull { it.batteryCelsius }.maxOrNull(),
                "light" to light.read()?.let { if (it.short) "short" else "ok" },
                "exposureMs" to middle(rows.mapNotNull { it.readings?.exposureMs }, 2),
                "iso" to middle(rows.mapNotNull { it.readings?.iso?.toDouble() }, 0),
                "focusDioptres" to middle(rows.mapNotNull { it.readings?.focusDioptres }, 2),
                "readBackMs" to middle(rows.mapNotNull { it.readBackMs.median }, 2),
                "segments" to files,
                "lock" to lock.fact,
            )
        rows.clear()
        return facts
    }

    private fun middle(values: List<Double>, digits: Int): Double? =
        medianOfSorted(values.sorted().toDoubleArray())?.let { rounded(it, digits) }

    private companion object {
        const val SECONDS = 60
    }
}

/** The facts of `recording.stopped`; [why] is `person`, `background` or `error`. */
fun stoppedFacts(report: SoakReport, why: String, folder: String, files: Int, bytes: Long): Map<String, Any?> =
    mapOf(
        "why" to if (report.error != null) "error" else why,
        "seconds" to report.seconds,
        "frames" to report.encodedFrames,
        "dropped" to report.droppedFrames,
        "verdict" to report.verdict.name,
        "checks" to report.checks,
        "files" to files,
        "bytes" to bytes,
        "folder" to folder,
    )

/** A lock's stage as an event says it: `manual`, `held`, `not-held`. */
val LockControl.Stage.fact: String get() = name.lowercase().replace('_', '-')

/** [value] with [digits] decimals, as a number. */
private fun rounded(value: Double, digits: Int): Double = decimal(value, digits).toDouble()
