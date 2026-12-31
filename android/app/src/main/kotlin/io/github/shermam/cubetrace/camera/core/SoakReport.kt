package io.github.shermam.cubetrace.camera.core

/** A whole recording, against what the soak asks of it (docs/PLAN.md, N1). */
data class SoakReport(
    /** From the first encoded frame to the last. */
    val seconds: Int,
    /** What stopped the recording, when it stopped by itself. */
    val error: String?,
    val encodedFrames: Long,
    val droppedFrames: Long,
    val droppedShare: Double,
    /** Of the dropped, those after the last frame, when the stream ended before the recording did. */
    val silentFrames: Long,
    /** Whole bursts (or frames, in a normal session) missing from the capture results. */
    val sensorDropped: Long,
    val worstThermal: Int,
    /** The most of `getThermalHeadroom`; null when the phone never reported one. */
    val worstHeadroom: Double?,
    val worstBatteryCelsius: Double?,
    val encoderMs: Reading,
    val sensorToOutputMs: Reading,
    /** Null when no result said the exposure. */
    val light: Light?,
    /** Encoded frames whose time was checked against a measured result, and the worst difference. */
    val checkedFrames: Long,
    val worstDifferenceMs: Double,
) {
    enum class Verdict { PASS, FAIL, CHECK }

    val completion: Verdict get() = if (error == null) Verdict.PASS else Verdict.FAIL

    /**
     * The status is NONE both on a cool phone and on one that reports no temperature: NONE passes only
     * when a headroom was read, which takes a skin sensor with a severe threshold. A hot battery is for a
     * person to judge, whatever the status said.
     */
    val thermal: Verdict
        get() =
            when {
                worstThermal > MODERATE -> Verdict.FAIL
                hotBattery(worstBatteryCelsius) -> Verdict.CHECK
                worstThermal > 0 || worstHeadroom != null -> Verdict.PASS
                else -> Verdict.CHECK
            }

    val drops: Verdict
        get() = if (encodedFrames > 0 && droppedShare < MAX_DROPPED_SHARE) Verdict.PASS else Verdict.FAIL

    /**
     * The encoder's own input time cannot be seen (the camera writes into its surface), so two
     * times stand for it: from the sensor's timestamp, never less than the encoder's latency, and
     * from the capture result, which reaches the app about when the encoder gets the buffer. The first under the limit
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

    val lightVerdict: Verdict
        get() = if (light != null && !light.short) Verdict.PASS else Verdict.CHECK

    val times: Verdict get() = if (checkedFrames > 0) Verdict.PASS else Verdict.CHECK

    val duration: Verdict get() = if (seconds >= SOAK_SECONDS) Verdict.PASS else Verdict.CHECK

    private val verdicts: List<Pair<String, Verdict>>
        get() =
            listOf(
                "recording" to completion,
                "duration" to duration,
                "thermal" to thermal,
                "dropped" to drops,
                "latency" to latency,
                "light" to lightVerdict,
                "times" to times,
            )

    /** The worst of the checks: FAIL, then CHECK, then PASS. */
    val verdict: Verdict
        get() =
            verdicts.map { it.second }.let {
                when {
                    Verdict.FAIL in it -> Verdict.FAIL
                    Verdict.CHECK in it -> Verdict.CHECK
                    else -> Verdict.PASS
                }
            }

    /** Every check with its verdict, in one line. */
    val checks: String get() = verdicts.joinToString(", ") { (name, verdict) -> "$name $verdict" }

    fun lines(): List<String> =
        listOf(
            "$completion recording: ${error ?: "stopped by the person"}",
            "$duration duration: ${seconds / 60} min ${seconds % 60} s of frames (a soak is 30 min)",
            "$thermal thermal: worst status ${thermalName(worstThermal)} (at most moderate), " +
                "headroom ${worstHeadroom?.let { decimal(it, 2) } ?: "not reported"} (1 is severe), " +
                "battery at most ${worstBatteryCelsius?.let { "${decimal(it, 1)} °C" } ?: "not measured"}" +
                when {
                    hotBattery(worstBatteryCelsius) ->
                        "; HOT: ${decimal(HOT_BATTERY_CELSIUS, 0)} °C or more, give it air or take it off its charger"
                    thermal == Verdict.CHECK -> "; does this phone report heat? (dumpsys thermalservice)"
                    else -> ""
                },
            "$drops dropped: $droppedFrames of ${encodedFrames + droppedFrames} frames, " +
                "${decimal(droppedShare * 100, 3)} % (under 0.1 %); " +
                "$silentFrames of them after the last frame",
            "missing from the capture results: $sensorDropped frames",
            "$latency encoder p95 (under 100 ms): ${ms(sensorToOutputMs.p95)} from the sensor's timestamp, " +
                "${ms(encoderMs.p95)} from the capture result",
            "$lightVerdict light: " +
                when {
                    light == null -> "the exposure was not reported"
                    light.short ->
                        "the auto-exposure was at its limit (${decimal(light.exposureMs, 2)} ms, ISO ${light.iso}): " +
                            "more light, or expect noise"
                    else ->
                        "the auto-exposure was at its limit in ${decimal(light.limitedShare * 100, 0)} % of the recording"
                },
            "$times frame times: checked against $checkedFrames measured results, " +
                "at most ${decimal(worstDifferenceMs, 3)} ms apart",
        )

    private fun ms(value: Double?) = value?.let { "${decimal(it, 1)} ms" } ?: "not measured"

    companion object {
        const val MODERATE = THERMAL_MODERATE
        const val MAX_DROPPED_SHARE = 0.001
        const val MAX_LATENCY_MS = 100.0
        const val SOAK_SECONDS = 30 * 60
    }
}
