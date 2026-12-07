package com.dobratechlabs.babymonitor.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

// The same cases as the iOS kit's SignalWatchTests and AlarmTests.
class SignalWatchTest {
    private val t0 = 1_000_000L
    private val beat = Message.Heartbeat(streaming = true, viewers = 1, night = false)

    @Test
    fun `searching, live, no beat, camera stopped, disconnected`() {
        val watch = SignalWatch()
        assertEquals(SignalWatch.Status.Searching, watch.status(t0))
        watch.beat(beat, t0)
        assertEquals(SignalWatch.Status.Live(beat), watch.status(t0 + 8_000))
        assertEquals(SignalWatch.Status.Lost(SignalWatch.Loss.NoBeat), watch.status(t0 + 8_500))
        watch.beat(beat.copy(streaming = false, reason = "x"), t0)
        assertEquals(SignalWatch.Status.Lost(SignalWatch.Loss.CameraStopped(null, "x")), watch.status(t0))
        watch.disconnected()
        assertEquals(SignalWatch.Status.Lost(SignalWatch.Loss.Disconnected), watch.status(t0))
    }

    @Test
    fun `this device's audio cut is a loss after five seconds`() {
        val watch = SignalWatch()
        watch.beat(beat, t0)
        assertEquals(SignalWatch.Status.Live(beat), watch.status(t0 + 4_000, audioStoppedSince = t0))
        assertEquals(SignalWatch.Status.Lost(SignalWatch.Loss.AudioStopped), watch.status(t0 + 5_000, audioStoppedSince = t0))
        // Without heartbeats, the camera's reason takes precedence.
        assertEquals(SignalWatch.Status.Lost(SignalWatch.Loss.NoBeat), watch.status(t0 + 9_000, audioStoppedSince = t0))
        // Before seeing the camera there's nothing to lose.
        assertEquals(SignalWatch.Status.Searching, SignalWatch().status(t0, audioStoppedSince = t0 - 60_000))
    }

    @Test
    fun `the latch silences only the current reason`() {
        val latch = AlarmLatch()
        assertFalse(latch.update(null))
        assertTrue(latch.update(SignalWatch.Loss.NoBeat))
        latch.silence()
        assertFalse(latch.update(SignalWatch.Loss.NoBeat))
        assertTrue(latch.update(SignalWatch.Loss.Disconnected)) // another reason: sounds again
        latch.silence()
        assertFalse(latch.update(null))
        assertTrue(latch.update(SignalWatch.Loss.Disconnected)) // another episode
    }

    @Test
    fun `a camera stop is the same loss while its cause is`() {
        val mic = SignalWatch.Loss.CameraStopped("microphone-interrupted", "A call has the microphone")
        // Same cause, other text: the same loss, so a silenced alarm stays silenced.
        assertEquals<SignalWatch.Loss>(mic, SignalWatch.Loss.CameraStopped("microphone-interrupted", "Una llamada tiene el micrófono"))
        assertTrue(mic != SignalWatch.Loss.CameraStopped("camera-failed", "A call has the microphone"))
        // A cause against none: different. Without causes (older cameras), the text decides.
        assertTrue(mic != SignalWatch.Loss.CameraStopped(null, "A call has the microphone"))
        assertEquals(SignalWatch.Loss.CameraStopped(null, "x"), SignalWatch.Loss.CameraStopped(null, "x"))
        assertTrue(SignalWatch.Loss.CameraStopped(null, "x") != SignalWatch.Loss.CameraStopped(null, "y"))

        val latch = AlarmLatch()
        assertTrue(latch.update(mic))
        latch.silence()
        assertFalse(latch.update(SignalWatch.Loss.CameraStopped("microphone-interrupted", "other text")))
        assertTrue(latch.update(SignalWatch.Loss.CameraStopped("camera-failed", null)))
    }

    @Test
    fun `cause reads as an issue when known`() {
        assertEquals(CameraIssue.SPLIT_VIEW, beat.copy(cause = "split-view").issue)
        assertEquals(null, beat.copy(cause = "from-the-future").issue)
        assertEquals(null, beat.issue)
        assertEquals(
            listOf(
                "background", "camera-in-use", "split-view", "overheated", "camera-interrupted",
                "camera-denied", "no-camera", "camera-unavailable", "camera-failed", "microphone-interrupted",
            ),
            CameraIssue.entries.map { it.code },
        )
    }

    @Test
    fun `thermal reads as a state when known`() {
        assertEquals(ThermalState.SERIOUS, beat.copy(thermal = "serious").thermalState)
        assertEquals(null, beat.copy(thermal = "thermal-from-the-future").thermalState)
        assertEquals(null, beat.thermalState)
        assertEquals(listOf("nominal", "fair", "serious", "critical"), ThermalState.entries.map { it.code })
        assertEquals(listOf(ThermalState.SERIOUS, ThermalState.CRITICAL), ThermalState.entries.filter { it.isHot })
    }

    @Test
    fun `the camera needs attention when draining or hot`() {
        fun beat(battery: Int?, charging: Boolean?, thermal: String? = null) =
            beat.copy(battery = battery, charging = charging, thermal = thermal)
        // Unknown is never a warning.
        assertFalse(beat(null, null).needsAttention)
        assertFalse(beat(null, false, "thermal-from-the-future").needsAttention)
        // Low battery: 20 % or less, not plugged in (unknown charging counts as not plugged in).
        assertTrue(beat(20, false).batteryLow && !beat(20, false).batteryCritical)
        assertFalse(beat(21, false).batteryLow)
        assertTrue(beat(15, null).batteryLow)
        assertFalse(beat(5, true).batteryLow || beat(5, true).needsAttention)
        assertTrue(beat(10, false).batteryCritical && beat(10, false).needsAttention)
        assertFalse(beat(11, false).batteryCritical)
        // Too hot: serious or critical, plugged in or not.
        assertFalse(beat(80, true, "fair").needsAttention)
        assertTrue(beat(80, true, "serious").overheating && beat(80, true, "serious").needsAttention)
        assertTrue(beat(null, null, "critical").needsAttention)
    }

    @Test
    fun `battery out of range is malformed`() {
        fun read(json: String) = Message.decode(json.toByteArray())
        val base = "{\"t\":\"heartbeat\",\"streaming\":true,\"viewers\":1,\"night\":false"
        assertEquals(beat.copy(battery = 0), read("$base,\"battery\":0}"))
        assertEquals(beat.copy(battery = 100), read("$base,\"battery\":100.0}"))
        for (bad in listOf("\"battery\":101", "\"battery\":-1", "\"battery\":true", "\"charging\":0", "\"thermal\":1")) {
            kotlin.test.assertFailsWith<MalformedMessageException> { read("$base,$bad}") }
        }
    }
}
