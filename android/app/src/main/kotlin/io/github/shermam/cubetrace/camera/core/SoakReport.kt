package io.github.shermam.cubetrace.camera.core

/** A whole recording, against what the soak asks of it (docs/PLAN.md, N1). */
data class SoakReport(
    val seconds: Int,
    val encodedFrames: Long,
    val droppedFrames: Long,
    val droppedShare: Double,
    val worstThermal: Int,
    val encoderMs: Reading,
    val sensorToOutputMs: Reading,
    /** Encoded frames whose capture result never came: timed by the buffer's timestamp instead. */
    val unmatched: Long,
) {
    enum class Verdict { PASS, FAIL, CHECK }

    val thermal: Verdict get() = if (worstThermal <= MODERATE) Verdict.PASS else Verdict.FAIL

    val drops: Verdict
        get() = if (encodedFrames > 0 && droppedShare < MAX_DROPPED_SHARE) Verdict.PASS else Verdict.FAIL

    /**
     * The encoder's own input time cannot be seen (the camera writes into its surface), so two
     * times stand around it: from the sensor's timestamp, never less than the encoder's latency, and
     * from the capture result, which comes about when the buffer does. The first under the limit
     * passes for certain; only the second under it is for a person to judge.
     */
    val latency: Verdict
        get() {
            val sure = sensorToOutputMs.p95
            val about = encoderMs.p95
            return when {
                sure != null && sure < MAX_LATENCY_MS -> Verdict.PASS
                about != null && about < MAX_LATENCY_MS -> Verdict.CHECK
                else -> Verdict.FAIL
            }
        }

    val duration: Verdict get() = if (seconds >= SOAK_SECONDS) Verdict.PASS else Verdict.CHECK

    fun lines(): List<String> =
        listOf(
            "$duration duration: ${seconds / 60} min ${seconds % 60} s (a soak is 30 min)",
            "$thermal thermal: worst status ${thermalName(worstThermal)} (at most moderate)",
            "$drops dropped: $droppedFrames of ${encodedFrames + droppedFrames} frames, " +
                "${decimal(droppedShare * 100, 3)} % (under 0.1 %)",
            "$latency encoder p95 (under 100 ms): ${ms(sensorToOutputMs.p95)} from the sensor's timestamp, " +
                "${ms(encoderMs.p95)} from the capture result",
            "frames without a capture result: $unmatched",
        )

    private fun ms(value: Double?) = value?.let { "${decimal(it, 1)} ms" } ?: "not measured"

    companion object {
        const val MODERATE = 2
        const val MAX_DROPPED_SHARE = 0.001
        const val MAX_LATENCY_MS = 100.0
        const val SOAK_SECONDS = 30 * 60
    }
}
