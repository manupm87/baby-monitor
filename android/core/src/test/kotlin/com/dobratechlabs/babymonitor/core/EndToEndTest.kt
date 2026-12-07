package com.dobratechlabs.babymonitor.core

import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

// This core's camera and viewer, one against the other: the TCP channel is real (on this machine) and WebRTC
// is a fake wire that joins the two sides and records the candidates that cross it.
class EndToEndTest {
    private val house = HouseKey.random()
    private val clock = AtomicLong(1_000_000)
    private val cameraThread = Executors.newSingleThreadExecutor()
    private val viewerThread = Executors.newSingleThreadExecutor()

    private class Wire {
        private val count = AtomicInteger()
        val cameraSides = ConcurrentHashMap<String, CameraSide>()
        val answers = CopyOnWriteArrayList<String>()

        class CameraSide(val events: CameraRtcEvents) : CameraRtcPeer {
            val remoteCandidates = CopyOnWriteArrayList<Message.Candidate>()
            @Volatile var closed = false

            override fun acceptAnswer(sdp: String) {
                events.onCandidate(Message.Candidate("candidate:1 1 udp 2122260223 192.168.1.20 50000 typ host", "0", 0))
                events.onCandidate(Message.Candidate("candidate:2 1 udp 1686052607 83.44.12.9 50000 typ srflx raddr 192.168.1.20 rport 50000", "0", 0))
            }

            override fun addRemoteCandidate(candidate: Message.Candidate) { remoteCandidates.add(candidate) }
            override fun close() { closed = true }
        }

        class ViewerSide : RtcPeer {
            val remoteCandidates = CopyOnWriteArrayList<Message.Candidate>()

            override fun addRemoteCandidate(candidate: Message.Candidate) { remoteCandidates.add(candidate) }
            override fun close() {}
        }

        val viewerSides = CopyOnWriteArrayList<ViewerSide>()

        val forCamera = object : CameraRtcFactory {
            override fun offer(events: CameraRtcEvents): CameraRtcPeer {
                val mark = "side-${count.incrementAndGet()}"
                return CameraSide(events).also {
                    cameraSides[mark] = it
                    events.onOffer(
                        "v=0\r\na=x-test:$mark\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendrecv\r\n" +
                            "m=video 9 UDP/TLS/RTP/SAVPF 96\r\na=extmap:13 urn:3gpp:video-orientation\r\na=sendonly\r\n",
                    )
                }
            }
        }

        val forViewer = object : ViewerRtcFactory {
            override fun answer(offerSdp: String, events: ViewerRtcEvents): RtcPeer {
                answers.add(offerSdp)
                events.onAnswer("v=0\r\na=x-answer\r\n")
                events.onCandidate(Message.Candidate("candidate:3 1 udp 2122260223 192.168.1.30 50001 typ host", "0", 0))
                events.onCandidate(Message.Candidate("candidate:4 1 udp 2122260223 2001:db8::1 50001 typ host", "0", 0))
                return ViewerSide().also(viewerSides::add)
            }
        }
    }

    private val wire = Wire()

    private inner class CameraApp : CameraEngine.Listener {
        val states = CopyOnWriteArrayList<CameraState>()
        val lullabies = CopyOnWriteArrayList<Lullaby?>()
        val engine = CameraEngine(house, "camera-1", wire.forCamera, cameraThread, clock::get, this)
        @Volatile var status = CameraStatus()
        val state: CameraState get() = states.last()

        override fun onState(state: CameraState) { states.add(state) }

        override fun onNightRequested(on: Boolean) {
            status = status.copy(night = on)
            engine.update(status)
        }

        override fun onLullabyRequested(lullaby: Lullaby?) {
            lullabies.add(lullaby)
            status = status.copy(lullaby = lullaby)
            engine.update(status)
        }

        override fun onPhotoRequested(reply: (ByteArray) -> Unit) = reply(byteArrayOf(-1, -40, -1, -32))

        fun start(): Int {
            engine.start(status)
            await("the camera listens") { states.lastOrNull()?.port != null }
            return state.port!!
        }
    }

    private inner class ViewerApp(id: String) : ViewerEngine.Listener {
        val states = CopyOnWriteArrayList<ViewerState>()
        val photos = CopyOnWriteArrayList<ByteArray>()
        val engine = ViewerEngine(house, id, wire.forViewer, viewerThread, clock::get, this)
        val state: ViewerState get() = states.last()
        val beat: Message.Heartbeat? get() = (states.lastOrNull()?.status as? SignalWatch.Status.Live)?.beat

        override fun onState(state: ViewerState) { states.add(state) }
        override fun onPhoto(jpeg: ByteArray) { photos.add(jpeg) }

        fun watch(port: Int) {
            engine.start()
            engine.serviceFound(house.serviceName, "127.0.0.1", port)
            await("live") { beat != null }
        }
    }

    private val camera = CameraApp()
    private val viewers = ArrayList<ViewerApp>()

    private fun viewer() = ViewerApp("viewer-${viewers.size + 1}").also(viewers::add)

    @AfterTest
    fun cleanUp() {
        viewers.forEach { it.engine.stop() }
        camera.engine.stop()
        viewerThread.submit {}.get(5, TimeUnit.SECONDS)
        cameraThread.submit {}.get(5, TimeUnit.SECONDS)
        viewerThread.shutdown()
        cameraThread.shutdown()
    }

    @Test
    fun `a viewer finds the camera, goes live, and asks for night mode, a lullaby and a photo`() {
        val viewer = viewer()
        viewer.watch(camera.start())
        assertEquals(1, camera.state.viewers)
        assertFalse(viewer.state.alarm)
        assertTrue(viewer.state.canTalk)

        viewer.engine.requestNight(true)
        await("night mode applied") { viewer.beat?.night == true }
        viewer.engine.playLullaby(Lullaby.MOONLIGHT)
        await("the lullaby plays") { viewer.beat?.lullaby == "moonlight" }
        viewer.engine.playLullaby(null)
        await("the lullaby stops") { viewer.beat?.lullaby == null && camera.lullabies.size == 2 }
        viewer.engine.requestPhoto()
        await("the photo arrives") { viewer.photos.isNotEmpty() }
        assertContentEquals(byteArrayOf(-1, -40, -1, -32), viewer.photos.single())
    }

    @Test
    fun `offers lose the orientation flag and only local candidates cross`() {
        val viewer = viewer()
        viewer.watch(camera.start())
        await("candidates both ways") {
            wire.viewerSides.singleOrNull()?.remoteCandidates?.isNotEmpty() == true &&
                wire.cameraSides.values.single().remoteCandidates.isNotEmpty()
        }
        assertFalse("video-orientation" in wire.answers.single())
        assertEquals(listOf("candidate:1 1 udp 2122260223 192.168.1.20 50000 typ host"), wire.viewerSides.single().remoteCandidates.map { it.sdp })
        assertEquals(listOf("candidate:3 1 udp 2122260223 192.168.1.30 50001 typ host"), wire.cameraSides.values.single().remoteCandidates.map { it.sdp })
    }

    @Test
    fun `another house's service is ignored`() {
        val viewer = viewer()
        val port = camera.start()
        viewer.engine.start()
        viewer.engine.serviceFound(HouseKey.random().serviceName, "127.0.0.1", port)
        viewerThread.submit {}.get(5, TimeUnit.SECONDS)
        Thread.sleep(200)
        assertEquals(SignalWatch.Status.Searching, viewer.state.status)
        assertEquals(0, camera.state.viewers)
    }

    @Test
    fun `the camera stops, the alarm sounds, and the viewer comes back on its own`() {
        val viewer = viewer()
        viewer.watch(camera.start())
        camera.engine.stop()
        await("lost") { viewer.state.status == SignalWatch.Status.Lost(SignalWatch.Loss.Disconnected) }
        assertTrue(viewer.state.alarm)
        assertTrue(wire.cameraSides.values.single().closed)

        val port = camera.start()
        viewer.engine.serviceFound(house.serviceName, "127.0.0.1", port)
        clock.addAndGet(ViewerEngine.RETRY_MS)
        viewer.engine.tick()
        await("live again") { viewer.beat != null && !viewer.state.alarm }
    }

    @Test
    fun `no microphone on the camera is a loss with its reason`() {
        val viewer = viewer()
        viewer.watch(camera.start())
        camera.engine.update(
            CameraStatus(streaming = false, video = false, cause = CameraIssue.MICROPHONE_INTERRUPTED, reason = "A call has the microphone"),
        )
        await("lost") {
            val loss = (viewer.state.status as? SignalWatch.Status.Lost)?.loss as? SignalWatch.Loss.CameraStopped
            loss?.cause == "microphone-interrupted" && loss.reason == "A call has the microphone"
        }
        assertTrue(viewer.state.alarm)
        viewer.engine.silenceAlarm()
        await("silenced") { !viewer.state.alarm }
        camera.engine.update(CameraStatus())
        await("live again") { viewer.beat?.streaming == true }
    }

    @Test
    fun `the camera's battery and heat reach the viewer, without an alarm`() {
        val viewer = viewer()
        viewer.watch(camera.start())
        camera.engine.update(CameraStatus(battery = 8, charging = false, thermal = ThermalState.SERIOUS))
        await("telemetry") { viewer.beat?.battery == 8 }
        val beat = viewer.beat!!
        assertEquals(false, beat.charging)
        assertEquals(ThermalState.SERIOUS, beat.thermalState)
        assertTrue(beat.batteryCritical && beat.overheating && beat.needsAttention)
        assertFalse(viewer.state.alarm) // A warning, not a lost signal.
        camera.engine.update(CameraStatus(battery = 9, charging = true, thermal = ThermalState.NOMINAL))
        await("plugged in") { viewer.beat?.charging == true }
        assertFalse(viewer.beat!!.needsAttention)
    }

    @Test
    fun `without heartbeats the viewer drops the channel and connects again`() {
        val viewer = viewer()
        viewer.watch(camera.start())
        clock.addAndGet(Protocol.BEAT_TIMEOUT_MS + 1)
        viewer.engine.tick()
        await("lost") { viewer.state.status == SignalWatch.Status.Lost(SignalWatch.Loss.NoBeat) || viewer.state.status == SignalWatch.Status.Lost(SignalWatch.Loss.Disconnected) }
        assertTrue(viewer.state.alarm)
        clock.addAndGet(ViewerEngine.RETRY_MS)
        viewer.engine.tick()
        await("live again") { viewer.beat != null }
        await("the camera counts one viewer") { camera.state.viewers == 1 }
    }

    @Test
    fun `heartbeats go out every two seconds with the viewer count`() {
        val first = viewer()
        first.watch(camera.start())
        val second = viewer()
        second.watch(camera.state.port!!)
        await("two viewers") { first.beat?.viewers == 2 }
        val count = first.states.size
        clock.addAndGet(Protocol.BEAT_INTERVAL_MS)
        camera.engine.tick()
        first.engine.tick()
        await("still live") { first.beat?.viewers == 2 && first.states.size >= count }
        second.engine.stop()
        await("one viewer") { first.beat?.viewers == 1 }
    }

    @Test
    fun `a camera of another version is reported and not retried at once`() {
        val viewer = viewer()
        val listener = CameraListener(house, cameraThread, { channel ->
            channel.start(object : ControlChannel.Events {})
            channel.send(Message.Hello(Role.CAMERA, "future-camera", version = 2))
        })
        val port = listener.start()
        try {
            viewer.engine.start()
            viewer.engine.serviceFound(house.serviceName, "127.0.0.1", port)
            await("version mismatch") { viewer.states.lastOrNull()?.versionMismatch == true }
            assertEquals(SignalWatch.Status.Searching, viewer.state.status)
        } finally {
            listener.stop()
        }
    }

    @Test
    fun `the camera turns away a viewer of another version with a bye`() {
        val port = camera.start()
        val messages = CopyOnWriteArrayList<Message>()
        val closes = CopyOnWriteArrayList<ChannelError?>()
        val channel = ControlChannel.connect("127.0.0.1", port, house, Role.VIEWER, viewerThread)
        channel.start(object : ControlChannel.Events {
            override fun onMessage(channel: ControlChannel, message: Message) { messages.add(message) }
            override fun onClose(channel: ControlChannel, error: ChannelError?) { closes.add(error) }
        })
        channel.send(Message.Hello(Role.VIEWER, "future-viewer", version = 2))
        await("closed") { closes.isNotEmpty() }
        assertEquals(listOf(Message.Hello(Role.CAMERA, "camera-1"), Message.Bye), messages.toList())
        assertEquals(0, camera.state.viewers)
    }

    @Test
    fun `a renamed service means another camera has the same QR code`() {
        camera.start()
        camera.engine.advertised(house.serviceName)
        camera.engine.advertised("${house.serviceName} (2)")
        await("duplicate") { camera.state.duplicate }
    }
}
