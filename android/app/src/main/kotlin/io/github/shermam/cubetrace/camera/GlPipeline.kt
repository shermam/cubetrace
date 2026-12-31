package io.github.shermam.cubetrace.camera

import android.graphics.SurfaceTexture
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLExt
import android.opengl.EGLSurface
import android.opengl.GLES11Ext
import android.opengl.GLES30
import android.os.Process
import android.os.SystemClock
import android.view.Surface
import io.github.shermam.cubetrace.camera.core.PictureMeter
import io.github.shermam.cubetrace.camera.core.PictureMetrics
import io.github.shermam.cubetrace.camera.core.rig.RigPreview
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * The preview's own pipeline: the camera writes into a `SurfaceTexture`, and every frame that comes is
 * drawn on the screen; while [measuring], it is first drawn scaled down to 64 × 36 and read back for its
 * motion and sharpness.
 *
 * Which frames come is the camera's business: every one in a normal session, and one of each burst (30
 * a second) in a high-speed one (CameraSession).
 */
class GlPipeline(
    private val width: Int,
    private val height: Int,
    /** A picture was read back: its metrics, its frame's times, and what the drawing and the reading cost, ms. */
    private val onPicture: (PictureMetrics, FrameTimes, Double) -> Unit,
    /** The preview has taken a frame of the camera's. */
    private val onFrameTaken: () -> Unit,
    private val onError: (String) -> Unit,
) {
    private val worker = Worker("gl", Process.THREAD_PRIORITY_DISPLAY)
    /** The timestamp of a preview frame's buffer, and when it was taken from it (`elapsedRealtimeNanos`). */
    class FrameTimes(val timestampNs: Long, val takenNs: Long)

    /** A picture read back at [width] × [height], RGBA from the top, upright for the phone's natural orientation. */
    class Picture(val width: Int, val height: Int, val pixels: ByteBuffer, val costMs: Double)

    private var meter: PictureMeter? = null
    private val pixels = ByteBuffer.allocateDirect(METRIC_WIDTH * METRIC_HEIGHT * 4).order(ByteOrder.nativeOrder())
    private val luma = ByteArray(METRIC_WIDTH * METRIC_HEIGHT)
    private val matrix = FloatArray(16)

    private var display: EGLDisplay = EGL14.EGL_NO_DISPLAY
    private var context: EGLContext = EGL14.EGL_NO_CONTEXT
    private lateinit var config: EGLConfig
    private var offscreen: EGLSurface = EGL14.EGL_NO_SURFACE
    private var window: EGLSurface = EGL14.EGL_NO_SURFACE
    private var windowWidth = 0
    private var windowHeight = 0
    private var lastDrawnNs = 0L
    private var failed = false
    private var released = false

    private var texture = 0
    private var framebuffer = 0
    private var pictureFramebuffer = 0
    private var pictureWanted: ((Picture?) -> Unit)? = null
    private var screenProgram = 0
    private var metricProgram = 0
    private lateinit var surfaceTexture: SurfaceTexture

    /**
     * Whether the frames are read back: only while recording, when their metrics are kept.
     */
    @Volatile var measuring = false

    /** Where the camera writes its preview. */
    val cameraSurface: Surface =
        try {
            worker.call { setUp() }
        } catch (e: RuntimeException) {
            worker.quit()
            throw e
        }

    /** The screen's surface, or null when it goes: on return nothing draws into the old one. */
    fun setWindow(surface: Surface?, width: Int, height: Int) {
        worker.call {
            if (released) return@call
            if (window != EGL14.EGL_NO_SURFACE) {
                makeCurrent(offscreen)
                EGL14.eglDestroySurface(display, window)
                window = EGL14.EGL_NO_SURFACE
            }
            if (surface != null) {
                val created =
                    EGL14.eglCreateWindowSurface(display, config, surface, intArrayOf(EGL14.EGL_NONE), 0)
                if (created == null || created == EGL14.EGL_NO_SURFACE) {
                    onError("The preview has no EGL surface: ${eglError()}.")
                } else {
                    window = created
                    windowWidth = width
                    windowHeight = height
                    makeCurrent(window)
                    // Never wait for the screen: the camera's frames come faster than it refreshes.
                    EGL14.eglSwapInterval(display, 0)
                    makeCurrent(offscreen)
                }
            }
        }
    }

    /**
     * Reads the next frame back with its longer side at [PICTURE_SIZE], and gives it on the pipeline's own
     * thread; null when none will come.
     */
    fun picture(done: (Picture?) -> Unit) {
        val asked =
            worker.handler.post {
                pictureWanted?.invoke(null)
                pictureWanted = done
                if (released || failed) givePicture(null)
            }
        // The thread has ended.
        if (!asked) done(null)
    }

    private fun givePicture(picture: Picture?) {
        val wanted = pictureWanted
        pictureWanted = null
        wanted?.invoke(picture)
    }

    /**
     * Frees everything, and returns when it has: the screen's surface can then have another pipeline. The
     * camera must no longer write into [cameraSurface].
     */
    fun release() {
        worker.call {
            released = true
            givePicture(null)
            surfaceTexture.setOnFrameAvailableListener(null)
            cameraSurface.release()
            surfaceTexture.release()
            EGL14.eglMakeCurrent(
                display,
                EGL14.EGL_NO_SURFACE,
                EGL14.EGL_NO_SURFACE,
                EGL14.EGL_NO_CONTEXT,
            )
            if (window != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(display, window)
            window = EGL14.EGL_NO_SURFACE
            EGL14.eglDestroySurface(display, offscreen)
            EGL14.eglDestroyContext(display, context)
            EGL14.eglReleaseThread()
        }
        worker.quit()
    }

    private fun setUp(): Surface {
        display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
        val version = IntArray(2)
        check(EGL14.eglInitialize(display, version, 0, version, 1)) { "No EGL: ${eglError()}." }
        val attributes =
            intArrayOf(
                EGL14.EGL_RED_SIZE, 8,
                EGL14.EGL_GREEN_SIZE, 8,
                EGL14.EGL_BLUE_SIZE, 8,
                EGL14.EGL_ALPHA_SIZE, 8,
                EGL14.EGL_RENDERABLE_TYPE, EGLExt.EGL_OPENGL_ES3_BIT_KHR,
                EGL14.EGL_SURFACE_TYPE, EGL14.EGL_WINDOW_BIT or EGL14.EGL_PBUFFER_BIT,
                EGL14.EGL_NONE,
            )
        val configs = arrayOfNulls<EGLConfig>(1)
        val count = IntArray(1)
        check(
            EGL14.eglChooseConfig(display, attributes, 0, configs, 0, 1, count, 0) && count[0] > 0,
        ) { "No EGL configuration for OpenGL ES 3: ${eglError()}." }
        config = configs[0]!!
        context =
            EGL14.eglCreateContext(
                display,
                config,
                EGL14.EGL_NO_CONTEXT,
                intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 3, EGL14.EGL_NONE),
                0,
            )
        check(context != EGL14.EGL_NO_CONTEXT) { "No OpenGL ES 3 context: ${eglError()}." }
        offscreen =
            EGL14.eglCreatePbufferSurface(
                display,
                config,
                intArrayOf(EGL14.EGL_WIDTH, 1, EGL14.EGL_HEIGHT, 1, EGL14.EGL_NONE),
                0,
            )
        makeCurrent(offscreen)

        screenProgram = program(SCREEN_SHADER)
        metricProgram = program(METRIC_SHADER)
        val names = IntArray(1)
        GLES30.glGenTextures(1, names, 0)
        texture = names[0]
        val target = GLES11Ext.GL_TEXTURE_EXTERNAL_OES
        GLES30.glBindTexture(target, texture)
        GLES30.glTexParameteri(target, GLES30.GL_TEXTURE_MIN_FILTER, GLES30.GL_LINEAR)
        GLES30.glTexParameteri(target, GLES30.GL_TEXTURE_MAG_FILTER, GLES30.GL_LINEAR)
        GLES30.glTexParameteri(target, GLES30.GL_TEXTURE_WRAP_S, GLES30.GL_CLAMP_TO_EDGE)
        GLES30.glTexParameteri(target, GLES30.GL_TEXTURE_WRAP_T, GLES30.GL_CLAMP_TO_EDGE)

        framebuffer = framebuffer(METRIC_WIDTH, METRIC_HEIGHT)

        surfaceTexture = SurfaceTexture(texture)
        surfaceTexture.setDefaultBufferSize(width, height)
        surfaceTexture.setOnFrameAvailableListener({ onFrame() }, worker.handler)
        return Surface(surfaceTexture)
    }

    /** A framebuffer to draw into and read back, with a picture of its own. */
    private fun framebuffer(width: Int, height: Int): Int {
        val names = IntArray(1)
        GLES30.glGenRenderbuffers(1, names, 0)
        GLES30.glBindRenderbuffer(GLES30.GL_RENDERBUFFER, names[0])
        GLES30.glRenderbufferStorage(GLES30.GL_RENDERBUFFER, GLES30.GL_RGBA8, width, height)
        val renderbuffer = names[0]
        GLES30.glGenFramebuffers(1, names, 0)
        GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, names[0])
        GLES30.glFramebufferRenderbuffer(
            GLES30.GL_FRAMEBUFFER,
            GLES30.GL_COLOR_ATTACHMENT0,
            GLES30.GL_RENDERBUFFER,
            renderbuffer,
        )
        check(GLES30.glCheckFramebufferStatus(GLES30.GL_FRAMEBUFFER) == GLES30.GL_FRAMEBUFFER_COMPLETE) {
            "A framebuffer of $width × $height is not complete."
        }
        return names[0]
    }

    private fun onFrame() {
        if (failed) return
        try {
            // Every frame, whatever is done with it: the camera needs its buffer back.
            surfaceTexture.updateTexImage()
            val takenNs = SystemClock.elapsedRealtimeNanos()
            onFrameTaken()
            if (measuring) measure(takenNs) else meter = null
            if (pictureWanted != null) givePicture(readPicture())
            // At most the screen's own rate.
            val now = surfaceTexture.timestamp
            if (window != EGL14.EGL_NO_SURFACE && (now - lastDrawnNs >= SCREEN_INTERVAL_NS || now < lastDrawnNs)) {
                lastDrawnNs = now
                draw()
            }
        } catch (e: RuntimeException) {
            failed = true
            givePicture(null)
            onError("The preview stopped: ${e.message}.")
        }
    }

    /** The frame small and upright, for a thumbnail. */
    private fun readPicture(): Picture {
        val start = System.nanoTime()
        surfaceTexture.getTransformMatrix(matrix)
        val turned = turned()
        val scale = PICTURE_SIZE.toFloat() / maxOf(width, height)
        val w = ((if (turned) height else width) * scale).toInt()
        val h = ((if (turned) width else height) * scale).toInt()
        if (pictureFramebuffer == 0) pictureFramebuffer = framebuffer(PICTURE_SIZE, PICTURE_SIZE)
        GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, pictureFramebuffer)
        GLES30.glViewport(0, 0, w, h)
        // OpenGL reads from the bottom row up: drawn upside down, the rows come from the top.
        android.opengl.Matrix.translateM(matrix, 0, 0f, 1f, 0f)
        android.opengl.Matrix.scaleM(matrix, 0, 1f, -1f, 1f)
        drawTexture(screenProgram)
        val pixels = ByteBuffer.allocateDirect(w * h * 4).order(ByteOrder.nativeOrder())
        GLES30.glReadPixels(0, 0, w, h, GLES30.GL_RGBA, GLES30.GL_UNSIGNED_BYTE, pixels)
        pixels.rewind()
        return Picture(w, h, pixels, (System.nanoTime() - start) / 1e6)
    }

    /** The camera's transform turns the picture by a quarter, which exchanges its sides. */
    private fun turned() = kotlin.math.abs(matrix[0]) < kotlin.math.abs(matrix[1])

    private fun measure(takenNs: Long) {
        val start = System.nanoTime()
        GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, framebuffer)
        GLES30.glViewport(0, 0, METRIC_WIDTH, METRIC_HEIGHT)
        // The buffer as the sensor gives it, 16:9: the metrics do not care which way is up.
        android.opengl.Matrix.setIdentityM(matrix, 0)
        drawTexture(metricProgram)
        pixels.rewind()
        GLES30.glReadPixels(
            0,
            0,
            METRIC_WIDTH,
            METRIC_HEIGHT,
            GLES30.GL_RGBA,
            GLES30.GL_UNSIGNED_BYTE,
            pixels,
        )
        val costMs = (System.nanoTime() - start) / 1e6
        val error = GLES30.glGetError()
        check(error == GLES30.GL_NO_ERROR) { "OpenGL error $error" }
        for (i in luma.indices) luma[i] = pixels.get(i * 4)
        // A recording's first picture has none before it to have moved from.
        val meter = meter ?: PictureMeter(METRIC_WIDTH, METRIC_HEIGHT).also { meter = it }
        onPicture(meter.measure(luma), FrameTimes(surfaceTexture.timestamp, takenNs), costMs)
    }

    private fun draw() {
        makeCurrent(window)
        GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, 0)
        GLES30.glViewport(0, 0, windowWidth, windowHeight)
        GLES30.glClearColor(0f, 0f, 0f, 1f)
        GLES30.glClear(GLES30.GL_COLOR_BUFFER_BIT)
        surfaceTexture.getTransformMatrix(matrix)
        // Upright for the phone's natural orientation.
        val turned = turned()
        val pictureWidth = if (turned) height else width
        val pictureHeight = if (turned) width else height
        val scale = minOf(windowWidth.toFloat() / pictureWidth, windowHeight.toFloat() / pictureHeight)
        val w = (pictureWidth * scale).toInt()
        val h = (pictureHeight * scale).toInt()
        GLES30.glViewport((windowWidth - w) / 2, (windowHeight - h) / 2, w, h)
        drawTexture(screenProgram)
        EGL14.eglSwapBuffers(display, window)
        makeCurrent(offscreen)
    }

    private fun drawTexture(program: Int) {
        GLES30.glUseProgram(program)
        GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
        GLES30.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, texture)
        GLES30.glUniformMatrix4fv(GLES30.glGetUniformLocation(program, "transform"), 1, false, matrix, 0)
        GLES30.glDrawArrays(GLES30.GL_TRIANGLE_STRIP, 0, 4)
    }

    private fun makeCurrent(surface: EGLSurface) {
        check(EGL14.eglMakeCurrent(display, surface, surface, context)) {
            "EGL cannot use its surface: ${eglError()}"
        }
    }

    private fun program(fragment: String): Int {
        val program = GLES30.glCreateProgram()
        for ((type, source) in listOf(
            GLES30.GL_VERTEX_SHADER to VERTEX_SHADER,
            GLES30.GL_FRAGMENT_SHADER to fragment,
        )) {
            val shader = GLES30.glCreateShader(type)
            GLES30.glShaderSource(shader, source)
            GLES30.glCompileShader(shader)
            val ok = IntArray(1)
            GLES30.glGetShaderiv(shader, GLES30.GL_COMPILE_STATUS, ok, 0)
            check(ok[0] != 0) { "A shader does not compile: ${GLES30.glGetShaderInfoLog(shader)}" }
            GLES30.glAttachShader(program, shader)
        }
        GLES30.glLinkProgram(program)
        val ok = IntArray(1)
        GLES30.glGetProgramiv(program, GLES30.GL_LINK_STATUS, ok, 0)
        check(ok[0] != 0) { "A program does not link: ${GLES30.glGetProgramInfoLog(program)}" }
        return program
    }

    private fun eglError() = "EGL error 0x${EGL14.eglGetError().toString(16)}"

    private companion object {
        const val METRIC_WIDTH = PictureMeter.WIDTH
        const val METRIC_HEIGHT = PictureMeter.HEIGHT
        const val PICTURE_SIZE = RigPreview.SIZE
        const val SCREEN_INTERVAL_NS = 15_000_000L

        // A quad of four corners made from the vertex's number: no buffers to bind.
        const val VERTEX_SHADER = """#version 300 es
uniform mat4 transform;
out vec2 at;
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  at = (transform * vec4(corner, 0.0, 1.0)).xy;
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}
"""

        const val SCREEN_SHADER = """#version 300 es
#extension GL_OES_EGL_image_external_essl3 : require
precision mediump float;
uniform samplerExternalOES picture;
in highp vec2 at;
out vec4 color;
void main() {
  color = texture(picture, at);
}
"""

        // The BT.601 luma of 4 × 4 points spread over the output pixel's block (30 × 30 at 1080p): a
        // single point would make noise and aliasing look like motion.
        const val METRIC_SHADER = """#version 300 es
#extension GL_OES_EGL_image_external_essl3 : require
precision highp float;
uniform samplerExternalOES picture;
in vec2 at;
out vec4 color;
void main() {
  vec2 cell = vec2(1.0 / 64.0, 1.0 / 36.0);
  float sum = 0.0;
  for (int y = 0; y < 4; y++) {
    for (int x = 0; x < 4; x++) {
      vec2 offset = (vec2(float(x), float(y)) - 1.5) / 4.0;
      sum += dot(texture(picture, at + offset * cell).rgb, vec3(0.299, 0.587, 0.114));
    }
  }
  color = vec4(sum / 16.0, 0.0, 0.0, 1.0);
}
"""
    }
}
