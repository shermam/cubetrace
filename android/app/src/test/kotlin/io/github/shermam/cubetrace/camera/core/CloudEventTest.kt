package io.github.shermam.cubetrace.camera.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class CloudEventTest {
    private val app = AppBuild("0.5.0", "abc1234")
    private val device = EventDevice.of("moto g60", "0a1b2c3d-1111-4222-8333-444455556666", "motorola", "moto g60")

    private fun event(kind: String = "app.start", data: Map<String, Any?> = emptyMap()) =
        cloudEvent(1_798_675_200_123, kind, app, device, data, suffix = 0x00c0ffee)

    private fun data(vararg facts: Pair<String, Any?>) = event(data = mapOf(*facts)).document["data"]

    @Test
    fun theDocumentHasTheRulesFieldsAndNoOther() {
        val event = event(data = mapOf("sdk" to 33))
        assertEquals("1798675200123-00c0ffee", event.id)
        assertEquals(
            mapOf(
                "schema" to 1,
                "tsMs" to 1_798_675_200_123,
                "kind" to "app.start",
                "app" to mapOf("version" to "0.5.0", "commit" to "abc1234"),
                "device" to
                    mapOf(
                        "label" to "moto g60",
                        "platform" to "Android",
                        "installed" to true,
                        "installation" to "0a1b2c3d",
                        "model" to "motorola moto g60",
                    ),
                "data" to mapOf("sdk" to 33),
            ),
            event.document,
        )
    }

    @Test
    fun anIdIs13DigitsADashAnd8HexDigits() {
        val shape = Regex("[0-9]{13}-[0-9a-f]{8}")
        for (tsMs in listOf(-5L, 0L, 1_798_675_200_123, Long.MAX_VALUE)) {
            for (suffix in listOf(0, 1, -1, Int.MIN_VALUE)) assertTrue(shape.matches(eventId(tsMs, suffix)))
        }
        assertEquals("0000000000000-ffffffff", eventId(-5, -1))
    }

    @Test
    fun aKindIsDottedLowercaseOfAtMost64() {
        event("a.${"b".repeat(62)}")
        for (bad in listOf("start", "App.start", "app.", "app start.now", "app.2x", "a.${"b".repeat(63)}")) {
            assertThrows(IllegalArgumentException::class.java) { event(bad) }
        }
    }

    @Test
    fun atMost32FactsOneLevelDeep() {
        val many = event(data = (1..40).associate { "f$it" to it }).document["data"] as Map<*, *>
        assertEquals((1..32).map { "f$it" }, many.keys.toList())
        assertEquals(
            mapOf("in" to mapOf("a" to 1, "b" to null)),
            data("in" to mapOf("a" to 1, "b" to Double.NaN, "deeper" to mapOf("c" to 1)), "list" to listOf(1)),
        )
        assertEquals(mapOf("x" to null, "y" to null, "z" to 1.5), data("x" to Double.NaN, "y" to null, "z" to 1.5f))
    }

    @Test
    fun aTextIsScrubbedThenCut() {
        assertEquals(
            mapOf("m" to "the cube [mac] and [mac] of [email] failed"),
            data("m" to "the cube AB:12:cd:34:EF:56 and ab-12-cd-34-ef-56 of some.one+x@mail.example.com failed"),
        )
        val long = (data("m" to "x".repeat(900)) as Map<*, *>)["m"] as String
        assertEquals(500, long.length)
        assertEquals("x".repeat(499) + "…", long)
        assertEquals("x".repeat(500), scrubbed("x".repeat(500)))
    }

    @Test
    fun theDeviceIsWithinTheRulesBounds() {
        val long = EventDevice.of("  ", "0A1B2C3D-1111-4222-8333-444455556666", "maker", "m".repeat(200))
        assertEquals("0a1b2c3d", long.installation)
        assertEquals(100, long.model.length)
        // The rules refuse an empty label.
        assertEquals(long.model, long.label)
        assertEquals("unknown", EventDevice.of("", "0a1b2c3d", "", "").label)
        assertThrows(IllegalArgumentException::class.java) { EventDevice.of("g60", "not-hex-", "a", "b") }
    }
}
