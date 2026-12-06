package dtl.babymon.core

import java.net.ServerSocket
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

// El espectador entero contra una cámara de verdad (`LanListener`) en esta misma máquina, con un
// WebRTC de mentira y el reloj en la mano.
class ViewerEngineTest {
    private val house = Keys.houseKey(CODE)
    private val viewerHello = Hello(Role.VIEWER, "0123456789abcdef")
    private val cameraHello = Hello(Role.CAMERA, "fedcba9876543210", streaming = true)
    private val executor = Executors.newSingleThreadExecutor()
    private val clock = AtomicLong(0)
    private val listeners = ArrayList<LanListener>()

    private fun cand(addr: String) = "a=candidate:1 1 udp 2 $addr 9 typ host\r\n"
    private val offerSdp = "v=0\r\n" + cand("192.168.1.20") + cand("83.40.1.2") + "a=mid:0\r\n"
    private val answerSdp = "v=0\r\n" + cand("192.168.1.30") + cand("2a02:1234::1") + "a=mid:0\r\n"

    // WebRTC de mentira: apunta lo que le piden y deja a la prueba dar los avisos.
    private inner class FakeRtc : RtcFactory {
        val offers = LinkedBlockingQueue<String>()
        val control = LinkedBlockingQueue<String>()
        val peers = CopyOnWriteArrayList<RtcEvents>()
        val closed = LinkedBlockingQueue<Int>()

        override fun answer(offerSdp: String, events: RtcEvents): RtcPeer {
            val index = peers.size
            peers.add(events)
            offers.add(offerSdp)
            return object : RtcPeer {
                override fun sendControl(message: ByteArray) { control.add(String(message, Charsets.UTF_8)) }
                override fun close() { closed.add(index) }
            }
        }
    }

    // Una cámara de pruebas: al completar el saludo manda `reply` (y cierra si es `lleno`).
    private inner class Camera(var reply: SignalMessage = SignalMessage.Offer(offerSdp), onPort: Int = 0) : LanConnection.Events {
        val seen = LinkedBlockingQueue<String>()
        val port: Int = LanListener(house, { cameraHello }, this, executor).also(listeners::add).start(onPort)

        override fun onSecure(connection: LanConnection, peer: Hello) {
            seen.add("saludo")
            connection.send(reply)
            if (reply == SignalMessage.Full) connection.close()
        }
        override fun onMessage(connection: LanConnection, message: SignalMessage) { seen.add("mensaje $message") }
        override fun onClose(connection: LanConnection, error: ProtocolError?) { seen.add("cierre $error") }
    }

    private val rtc = FakeRtc()
    private val states = LinkedBlockingQueue<ViewerState>()
    private val worked = LinkedBlockingQueue<String>()
    @Volatile private var state: ViewerState? = null
    private val engine = ViewerEngine(house, viewerHello, rtc, executor, clock::get, object : ViewerEngine.Listener {
        override fun onState(state: ViewerState) {
            this@ViewerEngineTest.state = state
            states.add(state)
        }
        override fun onAddressWorked(host: String, port: Int) { worked.add("$host:$port") }
    })

    @AfterTest
    fun cleanUp() {
        engine.stop()
        listeners.forEach { it.stop() }
        executor.shutdownNow()
    }

    private fun <T> LinkedBlockingQueue<T>.next(): T = poll(5, TimeUnit.SECONDS) ?: fail("no ha llegado nada en 5 s")
    private fun <T> LinkedBlockingQueue<T>.nothingFor(ms: Long) = assertNull(poll(ms, TimeUnit.MILLISECONDS))

    // Espera a que el motor haya hecho todo lo que tiene en cola.
    private fun settle() = executor.submit {}.get(5, TimeUnit.SECONDS)

    // Espera a que el estado cumpla algo (lo que llega de la red tarda un momento).
    private fun awaitState(what: String, condition: (ViewerState) -> Boolean): ViewerState {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
        while (System.nanoTime() < deadline) {
            state?.takeIf(condition)?.let { return it }
            Thread.sleep(10)
        }
        fail("no se ha llegado a: $what (estado: $state)")
    }

    private fun at(ms: Long) {
        clock.set(ms)
        engine.tick()
        settle()
    }

    private fun beat(streaming: Boolean = true, night: Boolean = false) =
        ControlMessage.Beat(streaming, if (streaming) null else "sin-camara", night, "trasera", audioOnly = false, hot = false)

    // Hasta "En directo": encuentra la cámara, contesta, WebRTC conecta, llega un latido y se oye.
    private fun goLive(camera: Camera): RtcEvents {
        engine.start(AddressHint("127.0.0.1", camera.port))
        rtc.offers.next()
        val peer = rtc.peers.last()
        peer.onAnswer(answerSdp)
        peer.onConnected()
        peer.onControl(beat().encode())
        engine.audible(true)
        awaitState("en directo") { it.view.status == StatusText.LIVE }
        return peer
    }

    @Test
    fun `empieza buscando, sin aviso ni alarma`() {
        engine.start(null)
        val first = states.next()
        assertEquals(StatusText.SEARCHING, first.view.status)
        assertFalse(first.view.lost || first.alarm || first.full || first.outdated)
        assertNull(first.beat)
    }

    @Test
    fun `de la pista del QR a «En directo», y la conexión TCP se cierra al conectar WebRTC`() {
        val camera = Camera()
        engine.start(AddressHint("127.0.0.1", camera.port))
        // La oferta llega a WebRTC ya filtrada: sin el candidato de fuera de casa.
        assertEquals("v=0\r\n" + cand("192.168.1.20") + "a=mid:0\r\n", rtc.offers.next())
        assertEquals("127.0.0.1:${camera.port}", worked.next())
        assertEquals("saludo", camera.seen.next())

        val peer = rtc.peers.single()
        peer.onAnswer(answerSdp)
        // Y la respuesta sale filtrada también.
        assertEquals("mensaje Answer(sdp=v=0\r\n" + cand("192.168.1.30") + "a=mid:0\r\n)", camera.seen.next())
        camera.seen.nothingFor(200) // la conexión TCP sigue abierta hasta que WebRTC conecta

        peer.onConnected()
        assertEquals("cierre null", camera.seen.next())
        // Conectado pero sin latido ni sonido: todavía no es "En directo".
        settle()
        assertEquals(StatusText.SEARCHING, state!!.view.status)

        peer.onControl(beat(night = true).encode())
        engine.audible(true)
        val live = awaitState("en directo") { it.view.status == StatusText.LIVE }
        assertFalse(live.view.lost || live.alarm)
        assertEquals(true, live.beat?.night)
        assertEquals("trasera", live.beat?.lens)
    }

    @Test
    fun `ocho segundos sin latido, aviso rojo y alarma, y se recupera con el siguiente latido`() {
        val peer = goLive(Camera())
        at(7_999)
        assertFalse(state!!.view.lost)
        at(8_000)
        assertEquals(LostReason.NO_BEAT, state!!.view.reason)
        assertTrue(state!!.view.lost && state!!.alarm)

        // "Silenciar alarma" calla este motivo; el aviso rojo sigue.
        engine.silenceAlarm()
        settle()
        assertTrue(state!!.view.lost)
        assertFalse(state!!.alarm)

        clock.set(20_000)
        peer.onControl(beat().encode())
        awaitState("en directo otra vez") { it.view.status == StatusText.LIVE && !it.alarm }
    }

    @Test
    fun `la cámara dice que ha dejado de emitir`() {
        val peer = goLive(Camera())
        peer.onControl(beat(streaming = false).encode())
        val lost = awaitState("cámara parada") { it.view.lost }
        assertEquals(LostReason.CAMERA_STOPPED, lost.view.reason)
        assertTrue(lost.alarm)
        assertEquals("sin-camara", lost.beat?.reason)
    }

    @Test
    fun `el sonido de este móvil se para cinco segundos`() {
        goLive(Camera())
        engine.audible(false)
        settle() // que lo apunte con el reloj aún en 0
        at(4_999)
        assertEquals(StatusText.NO_SOUND, state!!.view.status)
        assertFalse(state!!.alarm)
        at(5_000)
        assertEquals(LostReason.SOUND_STOPPED, state!!.view.reason)
        assertTrue(state!!.alarm)
    }

    @Test
    fun `si WebRTC se cae, avisa de que la cámara se ha desconectado y vuelve a buscarla sola`() {
        val camera = Camera()
        val peer = goLive(camera)
        camera.seen.clear()
        peer.onClosed()
        val lost = awaitState("cámara desconectada") { it.view.lost }
        assertEquals(LostReason.CAMERA_LEFT, lost.view.reason)
        assertTrue(lost.alarm)
        assertEquals(0, rtc.closed.next())

        // Vuelve a llamar a la misma dirección sin que nadie se lo pida.
        assertEquals("saludo", camera.seen.next())
        rtc.offers.next()
        val again = rtc.peers.last()
        again.onAnswer(answerSdp)
        again.onConnected()
        again.onControl(beat().encode())
        engine.audible(true)
        awaitState("en directo otra vez") { it.view.status == StatusText.LIVE && !it.alarm }
        // Los avisos de la conexión vieja ya no cuentan.
        peer.onClosed()
        settle()
        assertEquals(StatusText.LIVE, state!!.view.status)
    }

    @Test
    fun `una ruta que no es de la red local se cierra`() {
        val peer = goLive(Camera())
        peer.onRoute("192.168.1.30", "192.168.1.20")
        peer.onRoute("2a02:1234:5678:9abc::1", "2a02:1234:5678:9abc::2") // la misma /64
        peer.onRoute("192.168.1.30", null) // no se ve: no se decide nada
        settle()
        assertEquals(StatusText.LIVE, state!!.view.status)
        rtc.closed.nothingFor(1)

        peer.onRoute("192.168.1.30", "83.40.1.2")
        assertEquals(0, rtc.closed.next())
        awaitState("cámara desconectada") { it.view.reason == LostReason.CAMERA_LEFT }
    }

    @Test
    fun `un mensaje de control mal formado cierra la conexión, y uno desconocido se ignora`() {
        val peer = goLive(Camera())
        peer.onControl("""{"t":"del-futuro","x":1}""".utf8())
        settle()
        assertEquals(StatusText.LIVE, state!!.view.status)
        peer.onControl("""{"t":"latido","emite":"sí"}""".utf8())
        assertEquals(0, rtc.closed.next())
    }

    @Test
    fun `el modo noche se pide por el canal de control, solo con WebRTC conectado`() {
        engine.requestNight(true) // aún no hay cámara: no hace nada
        goLive(Camera())
        engine.requestNight(true)
        assertEquals("""{"t":"noche","on":true}""", rtc.control.next())
        engine.requestNight(false)
        assertEquals("""{"t":"noche","on":false}""", rtc.control.next())
        rtc.control.nothingFor(1)
    }

    @Test
    fun `lleno, lo dice y no reintenta hasta pasado el plazo`() {
        val camera = Camera(reply = SignalMessage.Full)
        engine.start(AddressHint("127.0.0.1", camera.port))
        awaitState("lleno") { it.full }
        assertEquals("saludo", camera.seen.next())
        assertEquals("cierre null", camera.seen.next())
        at(ViewerEngine.FULL_RETRY_MS - 1)
        camera.seen.nothingFor(300)
        assertTrue(state!!.full)
        // Pasado el plazo vuelve a llamar; ahora hay sitio.
        camera.reply = SignalMessage.Offer(offerSdp)
        at(ViewerEngine.FULL_RETRY_MS)
        assertEquals("saludo", camera.seen.next())
        rtc.offers.next()
        assertFalse(state!!.full)
    }

    @Test
    fun `una cámara que aún no está se encuentra al reintentar, cada tres segundos`() {
        val port = ServerSocket(0).use { it.localPort }
        engine.start(null)
        engine.addressFound("127.0.0.1", port)
        engine.addressFound("8.8.8.8", port) // no es de la red local: ni se intenta
        settle()
        Thread.sleep(300) // el primer intento falla en el acto: ahí no hay nadie
        // Arranca la cámara en ese puerto.
        val camera = Camera(onPort = port)
        assertEquals(port, camera.port)
        at(ViewerEngine.RETRY_MS - 1)
        camera.seen.nothingFor(300)
        at(ViewerEngine.RETRY_MS)
        assertEquals("saludo", camera.seen.next())
        rtc.offers.next()
        assertEquals("127.0.0.1:$port", worked.next())
    }

    @Test
    fun `si la cámara corta antes de la respuesta, se empieza de nuevo`() {
        val camera = Camera()
        engine.start(AddressHint("127.0.0.1", camera.port))
        rtc.offers.next()
        listeners.single().stop() // la cámara deja de emitir y cierra todo
        assertEquals(0, rtc.closed.next())
        // No se estaba viendo: sigue buscando, sin alarma.
        settle()
        assertEquals(StatusText.SEARCHING, state!!.view.status)
        assertFalse(state!!.alarm)
    }

    @Test
    fun `tras stop no hay más avisos ni más llamadas`() {
        val camera = Camera()
        val peer = goLive(camera)
        engine.stop()
        assertEquals(0, rtc.closed.next())
        settle()
        states.clear()
        camera.seen.clear()
        peer.onClosed()
        peer.onControl(beat(streaming = false).encode())
        engine.tick()
        engine.addressFound("127.0.0.1", camera.port)
        at(60_000)
        states.nothingFor(300)
        camera.seen.nothingFor(1)
    }
}
