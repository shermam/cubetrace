package io.github.shermam.cubetrace.camera.core

import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.Locale

class SoakRowTest {
    private val none = Reading(null, null)
    private val row =
        SoakRow(
            second = 12,
            bootMs = 123456789.06,
            sensorFps = 119.987,
            sensorFrames = 120,
            sensorDropped = 0,
            encodedFrames = 118,
            dropped = 2,
            queueMax = 6,
            encoderMs = Reading(21.04, 33.36),
            sensorToOutputMs = Reading(61.0, 73.25),
            thermal = 1,
            thermalHeadroom = 0.625,
            batteryPercent = 87,
            batteryCelsius = 36.4,
            readBacks = 30,
            readBackMs = Reading(1.234, 2.5),
            picture = PictureMetrics(1.5, 0.0312, 240.04),
        )

    @Test
    fun aRowHasTheHeadersCells() {
        val before = Locale.getDefault()
        try {
            // A decimal comma would break the columns.
            Locale.setDefault(Locale.forLanguageTag("pt-BR"))
            assertEquals(
                "12,123456789.1,119.99,120,0,118,2,6,21,33.4,61,73.3,1,light,0.63,87,36.4,30,1.23,2.5,1.5,0.0312,240",
                row.csv(),
            )
        } finally {
            Locale.setDefault(before)
        }
        assertEquals(SoakRow.CSV_HEADER.split(",").size, row.csv().split(",").size)
    }

    @Test
    fun whatWasNotMeasuredIsAnEmptyCell() {
        val empty =
            row.copy(
                sensorFps = null,
                encoderMs = none,
                sensorToOutputMs = none,
                thermalHeadroom = null,
                batteryPercent = null,
                batteryCelsius = null,
                readBacks = 0,
                readBackMs = none,
                picture = null,
            )
        assertEquals("12,123456789.1,,120,0,118,2,6,,,,,1,light,,,,0,,,,,", empty.csv())
        assertEquals(SoakRow.CSV_HEADER.split(",").size, empty.csv().split(",").size)
    }

    @Test
    fun percentilesAreNearestRank() {
        val samples = Samples()
        assertEquals(none, samples.read())
        for (k in 1000 downTo 1) samples.add(k.toDouble())
        assertEquals(Reading(500.5, 950.0), samples.read())
        samples.clear()
        samples.add(3.0)
        assertEquals(Reading(3.0, 3.0), samples.read())
    }
}
