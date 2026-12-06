package dtl.babymon.core

import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.test.fail

// La cámara y el espectador de este núcleo, uno contra otro: la conexión TCP es de verdad (en esta
// máquina) y WebRTC es un cable de mentira que une los dos lados.
class EndToEndTest {
    private val house = Keys.houseKey(CODE)
    private val clock = AtomicLong(0)
    private val cameraThread = Executors.newSingleThreadExecutor()
    private val viewerThread = Executors.newSingleThreadExecutor()
    private val capturing = ControlMessage.Beat(streaming = true, reason = null, night = false, lens = "trasera", audioOnly = false, hot = false)

    // WebRTC de mentira: la oferta lleva una marca para saber a qué lado de la cámara se une cada
    // espectador; al llegar la respuesta "conecta", y lo que se manda por `control` llega al otro.
    private class Wire {
        private val count = AtomicInteger()
        private val cameraSides = ConcurrentHashMap<String, CameraSide>()

        private class CameraSide(val events: CameraRtcEvents) : CameraRtcPeer {
            @Volatile var viewer: RtcEvents? = null

            override fun answer(sdp: String) {
                events.onConnected()
                events.onRoute("192.168.1.20", "192.168.1.30")
                viewer?.onConnected()
                viewer?.onRoute("192.168.1.30", "192.168.1.20")
            }
            override fun sendControl(message: ByteArray) { viewer?.onControl(message) }
            override fun close() { viewer?.onClosed() }
        }

        private class ViewerSide(val camera: CameraSide) : RtcPeer {
            override fun sendControl(message: ByteArray) { camera.events.onControl(message) }
            override fun close() { camera.events.onClosed() }
        }

        val forCamera = object : CameraRtcFactory {
            override fun offer(events: CameraRtcEvents): CameraRtcPeer {
                val mark = "lado-${count.incrementAndGet()}"
                val side = CameraSide(events)
                cameraSides[mark] = side
                events.onOffer("v=0\r\na=x-prueba:$mark\r\na=candidate:1 1 udp 2 192.168.1.20 9 typ host\r\n")
                return side
            }
        }

        val forViewer = object : RtcFactory {
            override fun answer(offerSdp: String, events: RtcEvents): RtcPeer {
                val mark = Regex("a=x-prueba:(\\S+)").find(offerSdp)!!.groupValues[1]
                val side = cameraSides.getValue(mark)
                side.viewer = events
                events.onAnswer("v=0\r\na=candidate:1 1 udp 2 192.168.1.30 9 typ host\r\n")
                return ViewerSide(side)
            }
        }
    }

    private val wire = Wire()

    // La app de la cámara: aplica el modo noche que le piden y lo dice en el latido.
    private inner class CameraApp : CameraEngine.Listener {
        val states = CopyOnWriteArrayList<CameraState>()
        val engine = CameraEngine(house, "00000000000000ca", wire.forCamera, cameraThread, clock::get, this)
        @Volatile var status = capturing
        val state: CameraState get() = states.last()

        override fun onState(state: CameraState) { states.add(state) }
        override fun onNightRequested(on: Boolean) {
            status = status.copy(night = on)
            engine.update(status)
        }

        fun goLive() {
            engine.start(status, 0)
            cameraThread.submit {}.get(5, TimeUnit.SECONDS)
            clock.addAndGet(CameraEngine.CHECK_MS)
            engine.tick()
            await("la cámara emite") { states.lastOrNull()?.phase == CameraPhase.LIVE }
        }
    }

    // La app de un espectador.
    private inner class ViewerApp(n: Int) : ViewerEngine.Listener {
        val states = CopyOnWriteArrayList<ViewerState>()
        val engine = ViewerEngine(house, Hello(Role.VIEWER, "%016x".format(n)), wire.forViewer, viewerThread, clock::get, this)
        val state: ViewerState get() = states.last()

        override fun onState(state: ViewerState) { states.add(state) }

        // Busca, conecta y oye el sonido.
        fun watch(port: Int) {
            engine.start(null)
            engine.addressFound("127.0.0.1", port)
            await("llega el primer latido") { states.lastOrNull()?.beat != null }
            engine.audible(true)
            await("en directo") { state.view.status == StatusText.LIVE }
        }
    }

    private val camera = CameraApp()
    private val viewers = ArrayList<ViewerApp>()
    private fun viewer() = ViewerApp(viewers.size + 1).also(viewers::add)

    @AfterTest
    fun cleanUp() {
        viewers.forEach { it.engine.stop() }
        camera.engine.stop()
        viewerThread.submit {}.get(5, TimeUnit.SECONDS)
        cameraThread.submit {}.get(5, TimeUnit.SECONDS)
        viewerThread.shutdownNow()
        cameraThread.shutdownNow()
    }

    private fun await(what: String, condition: () -> Boolean) {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
        while (System.nanoTime() < deadline) {
            if (condition()) return
            Thread.sleep(10)
        }
        fail("no se ha llegado a: $what")
    }

    @Test
    fun `un espectador encuentra la cámara, la ve en directo y le cambia el modo noche`() {
        camera.goLive()
        val viewer = viewer()
        viewer.watch(camera.state.port!!)
        assertEquals(1, camera.state.viewers)
        assertFalse(viewer.state.alarm)
        assertEquals("trasera", viewer.state.beat?.lens)

        viewer.engine.requestNight(true)
        await("modo noche aplicado") { viewer.state.beat?.night == true }
        viewer.engine.requestNight(false)
        await("modo noche quitado") { viewer.state.beat?.night == false }
    }

    @Test
    fun `entran tres espectadores y al cuarto le dice que está completa`() {
        camera.goLive()
        repeat(3) { viewer().watch(camera.state.port!!) }
        assertEquals(3, camera.state.viewers)
        val fourth = viewer()
        fourth.engine.start(null)
        fourth.engine.addressFound("127.0.0.1", camera.state.port!!)
        await("completa") { fourth.states.lastOrNull()?.full == true }

        // Uno deja de mirar: pasado el plazo, el cuarto entra.
        viewers[0].engine.stop()
        await("queda hueco") { camera.state.viewers == 2 }
        clock.addAndGet(ViewerEngine.FULL_RETRY_MS)
        fourth.engine.tick()
        await("el cuarto conecta") { fourth.state.beat != null }
        assertFalse(fourth.state.full)
        assertEquals(3, camera.state.viewers)
    }

    @Test
    fun `la cámara deja de emitir, salta la alarma, y al volver se recupera sola`() {
        camera.goLive()
        val viewer = viewer()
        viewer.watch(camera.state.port!!)
        camera.engine.stop()
        await("aviso rojo") { viewer.state.view.lost }
        assertEquals(LostReason.CAMERA_LEFT, viewer.state.view.reason)
        assertTrue(viewer.state.alarm)

        camera.goLive()
        viewer.engine.addressFound("127.0.0.1", camera.state.port!!)
        clock.addAndGet(ViewerEngine.RETRY_MS)
        viewer.engine.tick()
        await("vuelve el latido") { viewer.state.beat != null }
        viewer.engine.audible(true)
        await("en directo otra vez") { viewer.state.view.status == StatusText.LIVE && !viewer.state.alarm }
    }

    @Test
    fun `la cámara avisa de que no captura y el espectador da la alarma`() {
        camera.goLive()
        val viewer = viewer()
        viewer.watch(camera.state.port!!)
        camera.engine.update(capturing.copy(streaming = false, reason = "sin-camara"))
        await("aviso rojo") { viewer.state.view.lost }
        assertEquals(LostReason.CAMERA_STOPPED, viewer.state.view.reason)
        assertEquals("sin-camara", viewer.state.beat?.reason)
        camera.engine.update(capturing)
        await("en directo otra vez") { viewer.state.view.status == StatusText.LIVE }
    }
}
