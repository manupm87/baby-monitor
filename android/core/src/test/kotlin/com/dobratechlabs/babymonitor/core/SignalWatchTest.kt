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
}
