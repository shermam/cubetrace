package io.github.shermam.cubetrace.camera.core

/** What the person chose for the encoder: the format for every mode, the bitrate for each. */
data class EncoderChoice(val hevc: Boolean, val mbps: Int) {
    companion object {
        /** The bitrates offered. */
        val MBPS = listOf(4, 6, 8, 12, 16, 20)

        fun default(mode: CaptureMode) = EncoderChoice(hevc = true, mbps = mode.bitRate / 1_000_000)
    }
}
