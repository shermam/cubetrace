package io.github.shermam.cubetrace.camera.core

import org.junit.Assert.assertEquals
import org.junit.Test

class CaptureModeTest {
    private val normal =
        listOf(7 to 7, 8 to 30, 30 to 30, 60 to 60, 24 to 30).map { FpsRange(it.first, it.second) }
    private val full = SizeListing(1920, 1080, listOf(FpsRange(30, 120), FpsRange(120, 120)))
    private val hd =
        SizeListing(
            1280,
            720,
            listOf(FpsRange(30, 120), FpsRange(120, 120), FpsRange(30, 240), FpsRange(240, 240)),
        )

    @Test
    fun theG60sTwoModes() {
        val modes = captureModes(listOf(full, hd, SizeListing(640, 480, listOf(FpsRange(240, 240)))), normal)
        assertEquals(listOf("1080p120", "720p240"), modes.map { it.label })
        assertEquals(modes.map { it.label }, modes.map { it.id })
        assertEquals(listOf(true, true), modes.map { it.highSpeed })
        assertEquals(12_000_000, modes[0].bitRate)
        assertEquals(listOf(4, 8), modes.map { it.burst })
        assertEquals(List(2) { EncoderChoice(hevc = true, mbps = 12) }, modes.map(EncoderChoice::default))
    }

    @Test
    fun withoutHighSpeedTheHighestNormalRange() {
        val modes = captureModes(listOf(full.copy(highSpeed = emptyList())), normal)
        assertEquals(listOf(CaptureMode(1920, 1080, FpsRange(60, 60), highSpeed = false)), modes)
        assertEquals("1080p60", modes.single().id)
        assertEquals("1080p60 (normal session)", modes.single().label)
        // Of two ranges reaching the same rate, the one that holds it.
        assertEquals(FpsRange(30, 30), captureModes(emptyList(), normal - FpsRange(60, 60))[0].range)
        assertEquals(emptyList<CaptureMode>(), captureModes(emptyList(), emptyList()))
    }

    @Test
    fun hevcOnlyInHardwareAtTheRate() {
        val avc = EncoderListing("avc.hw", hevc = false, hardware = true, listsRate = true)
        val soft = EncoderListing("avc.sw", hevc = false, hardware = false, listsRate = true)
        val slow = EncoderListing("avc.slow", hevc = false, hardware = true, listsRate = false)
        val hevc = EncoderListing("hevc.hw", hevc = true, hardware = true, listsRate = true)
        assertEquals(listOf(hevc, avc, slow), encoderOrder(listOf(soft, slow, avc, hevc)))
        // H.264 chosen: it goes first, and HEVC is only what is left.
        assertEquals(listOf(avc, slow, hevc), encoderOrder(listOf(soft, slow, avc, hevc), preferHevc = false))
        assertEquals(listOf(avc), encoderOrder(listOf(hevc.copy(listsRate = false), avc)))
        assertEquals(emptyList<EncoderListing>(), encoderOrder(listOf(soft)))
        assertEquals(listOf(avc), encoderOrder(listOf(hevc.copy(hardware = false), avc)))
    }
}
