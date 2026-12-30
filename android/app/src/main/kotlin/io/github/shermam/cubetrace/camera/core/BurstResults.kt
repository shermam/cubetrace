package io.github.shermam.cubetrace.camera.core

/**
 * Tells a measured capture result from the made-up ones of a high-speed burst.
 *
 * When a burst's first request targets both the preview and the encoder, the platform delivers one real
 * result a burst and turns it into one callback a request: all with the real one's frame number, their
 * `SENSOR_TIMESTAMP`s counted back from it at the nominal interval (`CaptureCallbackHolder` and
 * `CameraDeviceImpl.onResultReceived`, API 31 and 36). The real one is taken to be the burst's last.
 */
class BurstResults(private val burst: Int) {
    private var frameNumber = -1L
    private var index = 0

    /** Each request turned out to have a result of its own. */
    private var single = burst == 1

    /**
     * Takes the next result, by its frame number: how many frames a measured one stands for (itself and
     * the made-up ones before it), or 0 for a made-up one.
     */
    fun next(frameNumber: Long): Int {
        if (frameNumber == this.frameNumber) {
            index += 1
        } else {
            if (this.frameNumber >= 0 && index == 0) single = true
            this.frameNumber = frameNumber
            index = 0
        }
        return when {
            single -> 1
            index == burst - 1 -> burst
            else -> 0
        }
    }
}
