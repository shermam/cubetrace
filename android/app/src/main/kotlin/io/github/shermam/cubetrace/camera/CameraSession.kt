package io.github.shermam.cubetrace.camera

import android.annotation.SuppressLint
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraAccessException
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraConstrainedHighSpeedCaptureSession
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CameraMetadata
import android.hardware.camera2.CaptureFailure
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.CaptureResult
import android.hardware.camera2.TotalCaptureResult
import android.hardware.camera2.params.OutputConfiguration
import android.hardware.camera2.params.SessionConfiguration
import android.os.Process
import android.os.SystemClock
import android.util.Range
import android.view.Surface
import io.github.shermam.cubetrace.camera.core.BurstResults
import io.github.shermam.cubetrace.camera.core.CaptureMode
import io.github.shermam.cubetrace.camera.core.FpsRange
import io.github.shermam.cubetrace.camera.core.LockControl
import io.github.shermam.cubetrace.camera.core.Readings3A
import io.github.shermam.cubetrace.camera.core.SizeListing
import io.github.shermam.cubetrace.camera.core.captureModes
import io.github.shermam.cubetrace.camera.core.decimal

/** The rear main camera, as its characteristics describe it. */
class RearCamera private constructor(
    val id: String,
    val modes: List<CaptureMode>,
    val sensorOrientation: Int,
    /** `SENSOR_TIMESTAMP` counts on the phone's clock (`elapsedRealtimeNanos`). */
    val realtimeTimestamps: Boolean,
    /** What the camera lists, the high-speed sizes with their ranges and the normal ranges, as one text. */
    val listing: String,
) {
    companion object {
        /** The first camera facing back, which is the main one ("0" on the Moto g60); null of none. */
        fun find(manager: CameraManager): RearCamera? {
            val id =
                manager.cameraIdList.firstOrNull {
                    manager.getCameraCharacteristics(it)[CameraCharacteristics.LENS_FACING] ==
                        CameraMetadata.LENS_FACING_BACK
                } ?: return null
            val traits = manager.getCameraCharacteristics(id)
            val capabilities = traits[CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES] ?: IntArray(0)
            val map = traits[CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP]
            val highSpeed =
                CameraMetadata.REQUEST_AVAILABLE_CAPABILITIES_CONSTRAINED_HIGH_SPEED_VIDEO in capabilities
            val sizes =
                if (map == null || !highSpeed) {
                    emptyList()
                } else {
                    map.highSpeedVideoSizes.map { size ->
                        val ranges = map.getHighSpeedVideoFpsRangesFor(size)
                        SizeListing(size.width, size.height, ranges.map { FpsRange(it.lower, it.upper) })
                    }
                }
            // A normal range counts only when 1080p frames can come as fast.
            val shortestNs =
                map?.getOutputSizes(SurfaceTexture::class.java)
                    ?.firstOrNull { it.width == 1920 && it.height == 1080 }
                    ?.let { map.getOutputMinFrameDuration(SurfaceTexture::class.java, it) }
            val normal =
                traits[CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES]
                    .orEmpty()
                    .filter { shortestNs != null && shortestNs <= 1_010_000_000L / it.upper }
                    .map { FpsRange(it.lower, it.upper) }
            return RearCamera(
                id,
                captureModes(sizes, normal),
                traits[CameraCharacteristics.SENSOR_ORIENTATION] ?: 90,
                traits[CameraCharacteristics.SENSOR_INFO_TIMESTAMP_SOURCE] ==
                    CameraMetadata.SENSOR_INFO_TIMESTAMP_SOURCE_REALTIME,
                (
                    sizes.map { "${it.width}×${it.height} ${ranges(it.highSpeed)}" } +
                        "normal 1920×1080 ${ranges(normal)}"
                ).joinToString("; "),
            )
        }

        private fun ranges(list: List<FpsRange>) = list.joinToString(" ") { "[${it.lower}, ${it.upper}]" }
    }
}

/**
 * The camera's capture session in one mode, into two surfaces: the preview's texture and the encoder's
 * input. **Every request list targets both, from the session's start**, recording or not: what is not
 * recorded is encoded and dropped.
 *
 * A high-speed session takes only the request lists that `createHighSpeedRequestList` makes. For the two
 * surfaces it puts the encoder in every request of a burst and the preview in the first alone. For the
 * preview alone it would put it in all of them, and that stalls the Moto g60 for good: its pipeline fills
 * the preview once a burst and holds the other requests' buffers, so that after 8 of them the stream has
 * none left, nor has a later request for both (android/README.md).
 *
 * So the encoder gets the full rate and the preview 30 frames a second; there is no public way to have both
 * at the full rate. Such a burst has one real result, which the platform turns into one a request with
 * timestamps made up at the nominal interval (BurstResults): only the real one is passed on, and a
 * frame's own time is its buffer's timestamp, which the encoder hands back.
 */
class CameraSession(
    private val manager: CameraManager,
    private val camera: RearCamera,
    private val mode: CaptureMode,
    private val preview: Surface,
    private val encoder: Surface,
    private val listener: Listener,
) {
    /** Called on the camera's own thread. */
    interface Listener {
        /** The session streams, its preview on. */
        fun onStreaming()

        /**
         * A measured result: its `SENSOR_TIMESTAMP`, when it came, both ns, how many frames it stands
         * for, itself the last, and what it says of the 3A.
         */
        fun onResult(timestampNs: Long, arrivalNs: Long, frames: Int, readings: Readings3A)

        /** The lock went a step further, or back. */
        fun onLock(stage: LockControl.Stage)

        /** The camera lost a frame, or a part of one. */
        fun onLostFrame(what: String)

        /** What the 3A do, now and then, and what the lock does. */
        fun onExposure(description: String)

        /** The camera is of no more use. */
        fun onCameraError(message: String)

        /** The camera is closed, and its surfaces free: they can be released here, on this thread. */
        fun onClosed()
    }

    private val worker = Worker("camera", Process.THREAD_PRIORITY_URGENT_DISPLAY)
    private var device: CameraDevice? = null
    private var session: CameraCaptureSession? = null
    private val lock = LockControl()
    private var exposureSaidNs: Long? = null
    private var closing = false

    @SuppressLint("MissingPermission") // MainActivity has the permission before it makes an engine.
    fun open() {
        worker.post {
            try {
                manager.openCamera(camera.id, worker.executor, DeviceCallback())
            } catch (e: Exception) {
                fail("The camera does not open: ${e.message}")
                closed()
            }
        }
    }

    /** Locks the focus, the exposure and the white balance, or puts them back in auto. */
    fun setLocked(locked: Boolean) {
        worker.post {
            if (closing || session == null) return@post
            val nowNs = SystemClock.elapsedRealtimeNanos()
            follow(if (locked) lock.lock(nowNs) else lock.unlock(nowNs))
            // What an unlock does shows in the results of a second later, past those on their way.
            if (!locked) exposureSaidNs = nowNs - EXPOSURE_EVERY_NS + 1_000_000_000L
        }
    }

    /** Closes the camera; `onClosed` follows. */
    fun close() {
        worker.post {
            if (closing) return@post
            closing = true
            // Without a device, either it is still opening (its callback closes it) or never will.
            device?.close()
        }
    }

    private inner class DeviceCallback : CameraDevice.StateCallback() {
        override fun onOpened(camera: CameraDevice) {
            device = camera
            if (closing) camera.close() else configure(camera)
        }

        override fun onDisconnected(camera: CameraDevice) {
            fail("Another app took the camera, or the phone closed it.")
            shut(camera)
        }

        override fun onError(camera: CameraDevice, error: Int) {
            fail("The camera failed (error $error).")
            shut(camera)
        }

        override fun onClosed(camera: CameraDevice) = closed()

        private fun shut(camera: CameraDevice) {
            closing = true
            // A device that failed while opening has not come through onOpened.
            camera.close()
        }
    }

    private var closedSaid = false

    private fun closed() {
        if (closedSaid) return
        closedSaid = true
        closing = true
        listener.onClosed()
        worker.quit()
    }

    private fun fail(message: String) {
        if (!closing) listener.onCameraError(message)
    }

    private fun configure(device: CameraDevice) {
        val type =
            if (mode.highSpeed) SessionConfiguration.SESSION_HIGH_SPEED else SessionConfiguration.SESSION_REGULAR
        val callback =
            object : CameraCaptureSession.StateCallback() {
                override fun onConfigured(session: CameraCaptureSession) {
                    if (closing) return
                    this@CameraSession.session = session
                    if (send(LockControl.Send.Auto, first = true)) listener.onStreaming()
                }

                override fun onConfigureFailed(session: CameraCaptureSession) {
                    fail("The camera refuses a session of ${mode.label} into a preview and an encoder.")
                }
            }
        try {
            val configuration =
                SessionConfiguration(
                    type,
                    listOf(OutputConfiguration(preview), OutputConfiguration(encoder)),
                    worker.executor,
                    callback,
                )
            // The rate from the start: on the g60 it is a session key, whose change reconfigures.
            configuration.sessionParameters = builder(device).build()
            device.createCaptureSession(configuration)
        } catch (e: Exception) {
            fail("The camera refuses ${mode.label}: ${e.message}")
        }
    }

    private fun builder(device: CameraDevice): CaptureRequest.Builder =
        device.createCaptureRequest(CameraDevice.TEMPLATE_RECORD).apply {
            // The 3A in auto, all that a high-speed session promises; the lock changes some (request).
            set(CaptureRequest.CONTROL_MODE, CameraMetadata.CONTROL_MODE_AUTO)
            set(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_ON)
            set(CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_CONTINUOUS_VIDEO)
            set(CaptureRequest.CONTROL_AWB_MODE, CameraMetadata.CONTROL_AWB_MODE_AUTO)
            set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, Range(mode.range.lower, mode.range.upper))
            // The phone stands on a tripod: stabilization would only crop, delay and warp.
            set(
                CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE,
                CameraMetadata.CONTROL_VIDEO_STABILIZATION_MODE_OFF,
            )
        }

    /** Does what the lock's control says. */
    private fun follow(step: LockControl.Step) {
        if (step == LockControl.Step()) return
        step.say?.let(listener::onExposure)
        step.send?.let { send(it) }
        listener.onLock(lock.stage)
    }

    /**
     * Sends the frames' requests, into both surfaces, until others or the camera's closing: a repeating
     * burst, after one burst with the autofocus's trigger where [what] has one. False when refused.
     */
    private fun send(what: LockControl.Send, first: Boolean = false): Boolean {
        val device = device ?: return false
        val session = session ?: return false
        try {
            val trigger =
                when (what) {
                    LockControl.Send.Auto -> CameraMetadata.CONTROL_AF_TRIGGER_CANCEL.takeUnless { first }
                    LockControl.Send.Trigger -> CameraMetadata.CONTROL_AF_TRIGGER_START
                    is LockControl.Send.Manual -> null
                }
            if (trigger != null) {
                val once = request(device, what).apply { set(CaptureRequest.CONTROL_AF_TRIGGER, trigger) }.build()
                if (session is CameraConstrainedHighSpeedCaptureSession) {
                    session.captureBurstRequests(
                        session.createHighSpeedRequestList(once),
                        worker.executor,
                        FrameCallback(),
                    )
                } else {
                    session.captureSingleRequest(once, worker.executor, FrameCallback())
                }
            }
            val repeating = request(device, what).build()
            if (session is CameraConstrainedHighSpeedCaptureSession) {
                session.setRepeatingBurstRequests(
                    session.createHighSpeedRequestList(repeating),
                    worker.executor,
                    FrameCallback(),
                )
            } else {
                session.setSingleRepeatingRequest(repeating, worker.executor, FrameCallback())
            }
            return true
        } catch (e: IllegalArgumentException) {
            if (what is LockControl.Send.Manual) {
                follow(lock.refused(e.message, SystemClock.elapsedRealtimeNanos()))
            } else {
                fail("The camera refuses the frames of ${mode.label}: ${e.message}")
            }
        } catch (e: CameraAccessException) {
            fail("The camera refuses the frames of ${mode.label}: ${e.message}")
        } catch (e: IllegalStateException) {
            fail("The camera's session is gone: ${e.message}")
        }
        return false
    }

    private fun request(device: CameraDevice, what: LockControl.Send): CaptureRequest.Builder =
        builder(device).apply {
            addTarget(preview)
            addTarget(encoder)
            if (what != LockControl.Send.Auto) {
                set(CaptureRequest.CONTROL_AE_LOCK, true)
                set(CaptureRequest.CONTROL_AWB_LOCK, true)
            }
            if (what is LockControl.Send.Manual) {
                set(CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_OFF)
                set(CaptureRequest.LENS_FOCUS_DISTANCE, what.dioptres.toFloat())
            }
        }

    /** One per request list: the results of a list come in their own order. */
    private inner class FrameCallback : CameraCaptureSession.CaptureCallback() {
        private val bursts = BurstResults(mode.burst)

        override fun onCaptureCompleted(
            session: CameraCaptureSession,
            request: CaptureRequest,
            result: TotalCaptureResult,
        ) {
            val arrivalNs = SystemClock.elapsedRealtimeNanos()
            val frames = bursts.next(result.frameNumber)
            if (frames == 0) return
            val timestampNs = result[CaptureResult.SENSOR_TIMESTAMP] ?: return
            val readings = read(result)
            listener.onResult(timestampNs, arrivalNs, frames, readings)
            if (closing) return
            val before = lock.stage
            follow(lock.onResult(readings, arrivalNs))
            val settled = lock.stage != before && lock.stage.settled
            val said = exposureSaidNs
            if (settled || said == null || arrivalNs - said >= EXPOSURE_EVERY_NS) {
                exposureSaidNs = arrivalNs
                listener.onExposure(describe(result))
            }
        }

        override fun onCaptureFailed(
            session: CameraCaptureSession,
            request: CaptureRequest,
            failure: CaptureFailure,
        ) {
            listener.onLostFrame("a capture failed (reason ${failure.reason})")
        }

        override fun onCaptureBufferLost(
            session: CameraCaptureSession,
            request: CaptureRequest,
            target: Surface,
            frameNumber: Long,
        ) {
            listener.onLostFrame("a buffer of the ${if (target == encoder) "encoder" else "preview"} was lost")
        }
    }

    private fun read(result: CaptureResult) =
        Readings3A(
            exposureMs = result[CaptureResult.SENSOR_EXPOSURE_TIME]?.let { it / 1e6 },
            iso = result[CaptureResult.SENSOR_SENSITIVITY],
            focusDioptres = result[CaptureResult.LENS_FOCUS_DISTANCE]?.toDouble(),
            afMode = result[CaptureResult.CONTROL_AF_MODE],
            afState = result[CaptureResult.CONTROL_AF_STATE],
            aeState = result[CaptureResult.CONTROL_AE_STATE],
            awbState = result[CaptureResult.CONTROL_AWB_STATE],
        )

    private fun describe(result: CaptureResult): String {
        val exposure = result[CaptureResult.SENSOR_EXPOSURE_TIME]?.let { "${decimal(it / 1e6, 2)} ms" }
        val focus = result[CaptureResult.LENS_FOCUS_DISTANCE]?.let { "${decimal(it.toDouble(), 2)} dioptres" }
        return "exposure $exposure, ISO ${result[CaptureResult.SENSOR_SENSITIVITY]}, focus $focus, " +
            "AE mode ${result[CaptureResult.CONTROL_AE_MODE]} state ${result[CaptureResult.CONTROL_AE_STATE]}, " +
            "AF mode ${result[CaptureResult.CONTROL_AF_MODE]} state ${result[CaptureResult.CONTROL_AF_STATE]}, " +
            "AWB mode ${result[CaptureResult.CONTROL_AWB_MODE]} state ${result[CaptureResult.CONTROL_AWB_STATE]}, " +
            "fps range ${result[CaptureResult.CONTROL_AE_TARGET_FPS_RANGE]}"
    }

    private companion object {
        const val EXPOSURE_EVERY_NS = 20_000_000_000L
    }
}
