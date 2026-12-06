package dtl.babymon.core

import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

// La cámara entera contra espectadores de verdad (`LanConnection`) en esta misma máquina, con un
// WebRTC de mentira y el reloj en la mano.
class CameraEngineTest {
    private val house = Keys.houseKey(CODE)
    private val otherHouse = Keys.houseKey("23456789abcdefghjkmn")
    private val executor = Executors.newSingleThreadExecutor()
    private val clock = AtomicLong(0)
    private val cameras = ArrayList<Cam>()
    private val sockets = ArrayList<AutoCloseable>()
    private var clients = 0

    private fun cand(addr: String) = "a=candidate:1 1 udp 2 $addr 9 typ host\r\n"
    private val offerSdp = "v=0\r\n" + cand("192.168.1.20") + cand("83.40.1.2") + "a=mid:0\r\n"
    private val answerSdp = "v=0\r\n" + cand("192.168.1.30") + cand("2a02:1234::1") + "a=mid:0\r\n"
    private val capturing = ControlMessage.Beat(streaming = true, reason = null, night = false, lens = "trasera", audioOnly = false, hot = false)

    // Una conexión de WebRTC de mentira con un espectador: apunta lo que le piden.
    private class Peer(val events: CameraRtcEvents) : CameraRtcPeer {
        val answers = LinkedBlockingQueue<String>()
        val control = LinkedBlockingQueue<String>()
        @Volatile var closed = false

        override fun answer(sdp: String) { answers.add(sdp) }
        override fun sendControl(message: ByteArray) { control.add(String(message, Charsets.UTF_8)) }
        override fun close() { closed = true }
    }

    private class FakeRtc : CameraRtcFactory {
        val opened = LinkedBlockingQueue<Peer>()
        val all = CopyOnWriteArrayList<Peer>()

        override fun offer(events: CameraRtcEvents): CameraRtcPeer = Peer(events).also {
            all.add(it)
            opened.add(it)
        }
    }

    // Una cámara con todo lo de mentira alrededor.
    private inner class Cam(id: String, key: ByteArray = house, answerTimeoutMs: Long = ProtocolV1.OFFER_TIMEOUT_MS) : CameraEngine.Listener {
        val rtc = FakeRtc()
        val nights = LinkedBlockingQueue<Boolean>()
        val states = CopyOnWriteArrayList<CameraState>()
        val engine = CameraEngine(key, id, rtc, executor, clock::get, this, answerTimeoutMs)
        val state: CameraState? get() = states.lastOrNull()
        val port: Int get() = state?.port ?: fail("la cámara no escucha")

        init {
            cameras.add(this)
        }

        override fun onState(state: CameraState) { states.add(state) }
        override fun onNightRequested(on: Boolean) { nights.add(on) }

        fun tick() {
            engine.tick()
            settle()
        }

        // De parada a emitiendo: busca `CHECK_MS` y escucha.
        fun goLive(status: ControlMessage.Beat = capturing): Cam {
            engine.start(status, 0)
            settle()
            clock.addAndGet(CameraEngine.CHECK_MS)
            tick()
            assertEquals(CameraPhase.LIVE, state?.phase)
            return this
        }
    }

    // Un espectador (o lo que diga su `hola`) que llama a una cámara.
    private inner class Client(port: Int, hello: Hello = Hello(Role.VIEWER, "%016x".format(++clients)), key: ByteArray = house) : LanConnection.Events {
        val seen = LinkedBlockingQueue<String>()
        val connection = LanConnection.connect("127.0.0.1", port, key, hello, this, executor)

        override fun onSecure(connection: LanConnection, peer: Hello) { seen.add("saludo, emitiendo ${peer.streaming}") }
        override fun onMessage(connection: LanConnection, message: SignalMessage) { seen.add("mensaje $message") }
        override fun onClose(connection: LanConnection, error: ProtocolError?) { seen.add("cierre $error") }
    }

    @AfterTest
    fun cleanUp() {
        cameras.forEach { it.engine.stop() }
        settle()
        sockets.forEach { it.close() }
        executor.shutdownNow()
    }

    private fun <T> LinkedBlockingQueue<T>.next(): T = poll(5, TimeUnit.SECONDS) ?: fail("no ha llegado nada en 5 s")
    private fun <T> LinkedBlockingQueue<T>.nothingFor(ms: Long) = assertNull(poll(ms, TimeUnit.MILLISECONDS))

    // Espera a que todo lo que hay en cola esté hecho.
    private fun settle() {
        executor.submit {}.get(5, TimeUnit.SECONDS)
    }

    // Espera a que se cumpla algo (lo que llega de la red tarda un momento).
    private fun await(what: String, condition: () -> Boolean) {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
        while (System.nanoTime() < deadline) {
            if (condition()) return
            Thread.sleep(10)
        }
        fail("no se ha llegado a: $what")
    }

    // Un espectador llama y completa el saludo: la cámara le abre WebRTC.
    private fun knock(camera: Cam): Pair<Client, Peer> {
        val client = Client(camera.port)
        assertEquals("saludo, emitiendo true", client.seen.next())
        return client to camera.rtc.opened.next()
    }

    // Un espectador entra del todo: oferta, respuesta y WebRTC conectado.
    private fun join(camera: Cam): Pair<Client, Peer> {
        val before = camera.state!!.viewers
        val (client, peer) = knock(camera)
        peer.events.onOffer(offerSdp)
        assertTrue(client.seen.next().startsWith("mensaje Offer"))
        client.connection.send(SignalMessage.Answer(answerSdp))
        peer.answers.next()
        peer.events.onConnected()
        await("un espectador más") { camera.state!!.viewers == before + 1 }
        return client to peer
    }

    @Test
    fun `recién puesta a emitir busca dos segundos y luego escucha`() {
        val camera = Cam("00000000000000aa")
        camera.engine.start(capturing, 0)
        settle()
        assertEquals(CameraState(CameraPhase.CHECKING, port = null, viewers = 0, outdated = false), camera.state)
        clock.set(CameraEngine.CHECK_MS - 1)
        camera.tick()
        assertEquals(CameraPhase.CHECKING, camera.state!!.phase)
        clock.set(CameraEngine.CHECK_MS)
        camera.tick()
        assertEquals(CameraPhase.LIVE, camera.state!!.phase)
        assertNotNull(camera.state!!.port)
        assertEquals("saludo, emitiendo true", Client(camera.port).seen.next())
    }

    @Test
    fun `el hola dice si está capturando`() {
        val interrupted = capturing.copy(streaming = false, reason = "sin-camara")
        val camera = Cam("00000000000000aa").goLive(interrupted)
        assertEquals("saludo, emitiendo false", Client(camera.port).seen.next())
        camera.engine.update(capturing)
        settle()
        assertEquals("saludo, emitiendo true", Client(camera.port).seen.next())
    }

    @Test
    fun `la oferta sale filtrada, la respuesta llega filtrada a WebRTC y al conectar se cierra la conexión TCP`() {
        val camera = Cam("00000000000000aa").goLive()
        val (client, peer) = knock(camera)
        client.seen.nothingFor(200) // sin oferta de WebRTC todavía no se manda nada
        peer.events.onOffer(offerSdp)
        assertEquals("mensaje Offer(sdp=v=0\r\n" + cand("192.168.1.20") + "a=mid:0\r\n)", client.seen.next())
        client.connection.send(SignalMessage.Answer(answerSdp))
        assertEquals("v=0\r\n" + cand("192.168.1.30") + "a=mid:0\r\n", peer.answers.next())
        client.seen.nothingFor(200) // la conexión TCP sigue abierta hasta que WebRTC conecta
        assertEquals(0, camera.state!!.viewers)

        peer.events.onConnected()
        assertEquals("cierre null", client.seen.next())
        // El primer latido sale en cuanto conecta.
        assertEquals("""{"t":"latido","emite":true,"motivo":null,"noche":false,"lente":"trasera","soloSonido":false,"calor":false}""", peer.control.next())
        await("un espectador") { camera.state!!.viewers == 1 }
        assertFalse(peer.closed)
    }

    @Test
    fun `latidos cada dos segundos a todos, y en seguida si cambia el estado`() {
        val camera = Cam("00000000000000aa").goLive()
        val first = join(camera).second
        val second = join(camera).second
        first.control.next()
        second.control.next()
        val t = clock.get()
        clock.set(t + ProtocolV1.BEAT_INTERVAL_MS - 1)
        camera.tick()
        first.control.nothingFor(100)
        clock.set(t + ProtocolV1.BEAT_INTERVAL_MS)
        camera.tick()
        assertTrue(first.control.next().contains(""""noche":false"""))
        second.control.next()

        camera.engine.update(capturing.copy(night = true))
        assertTrue(first.control.next().contains(""""noche":true"""))
        assertTrue(second.control.next().contains(""""noche":true"""))
        camera.engine.update(capturing.copy(night = true)) // sin cambios no sale nada
        settle()
        first.control.nothingFor(100)

        camera.engine.update(capturing.copy(streaming = false, reason = "sin-camara"))
        assertTrue(first.control.next().contains(""""emite":false,"motivo":"sin-camara""""))
    }

    @Test
    fun `el cuarto recibe lleno, contando desde el hola, y cuando uno se va queda hueco`() {
        val camera = Cam("00000000000000aa").goLive()
        val gone = join(camera).second
        join(camera)
        knock(camera) // solo ha saludado: ya cuenta

        val fourth = Client(camera.port)
        assertEquals("saludo, emitiendo true", fourth.seen.next())
        assertEquals("mensaje Full", fourth.seen.next())
        assertEquals("cierre null", fourth.seen.next())
        assertEquals(3, camera.rtc.all.size) // para el cuarto no se abre WebRTC

        gone.events.onClosed()
        await("un espectador menos") { camera.state!!.viewers == 1 }
        assertTrue(gone.closed)
        knock(camera)
    }

    @Test
    fun `sin respuesta en el plazo, la cámara cierra y el hueco queda libre`() {
        val camera = Cam("00000000000000aa", answerTimeoutMs = 300).goLive()
        val waiting = (1..3).map { knock(camera) }
        // El plazo cuenta desde que sale la oferta.
        Thread.sleep(400)
        val (client, peer) = waiting[0]
        peer.events.onOffer(offerSdp)
        assertTrue(client.seen.next().startsWith("mensaje Offer"))
        assertEquals("cierre null", client.seen.next())
        await("su WebRTC cerrado") { peer.closed }
        knock(camera)
    }

    @Test
    fun `si el espectador corta antes de responder, se cierra su WebRTC`() {
        val camera = Cam("00000000000000aa").goLive()
        val (client, peer) = knock(camera)
        peer.events.onOffer(offerSdp)
        client.seen.next()
        client.connection.close()
        await("su WebRTC cerrado") { peer.closed }
        // Los avisos de esa conexión ya no cuentan.
        peer.events.onConnected()
        settle()
        assertEquals(0, camera.state!!.viewers)
    }

    @Test
    fun `quien responde y no conecta pierde el hueco a los veinte segundos`() {
        val camera = Cam("00000000000000aa").goLive()
        val (client, peer) = knock(camera)
        peer.events.onOffer(offerSdp)
        client.seen.next()
        client.connection.send(SignalMessage.Answer(answerSdp))
        peer.answers.next()
        client.connection.close() // cerrar la conexión TCP tras responder no libera el hueco
        Thread.sleep(200)
        val t = clock.get()
        clock.set(t + CameraEngine.CONNECT_TIMEOUT_MS - 1)
        camera.tick()
        assertFalse(peer.closed)
        clock.set(t + CameraEngine.CONNECT_TIMEOUT_MS)
        camera.tick()
        assertTrue(peer.closed)
    }

    @Test
    fun `una segunda respuesta, o un mensaje que no toca, echa al espectador`() {
        val camera = Cam("00000000000000aa").goLive()
        val (client, peer) = knock(camera)
        client.connection.send(SignalMessage.Answer(answerSdp)) // antes de la oferta
        await("su WebRTC cerrado") { peer.closed }
        assertEquals("cierre null", client.seen.next())
        peer.answers.nothingFor(1)
    }

    @Test
    fun `el modo noche que pide un espectador, y un mensaje de control mal formado lo echa`() {
        val camera = Cam("00000000000000aa").goLive()
        val peer = join(camera).second
        peer.events.onControl(ControlMessage.Night(true).encode())
        assertEquals(true, camera.nights.next())
        peer.events.onControl(ControlMessage.Night(false).encode())
        assertEquals(false, camera.nights.next())
        peer.events.onControl("""{"t":"del-futuro","x":1}""".utf8())
        peer.events.onControl(capturing.encode()) // un latido de un espectador no pinta nada
        settle()
        assertFalse(peer.closed)
        camera.nights.nothingFor(1)

        peer.events.onControl("""{"t":"noche","on":"sí"}""".utf8())
        await("fuera") { peer.closed }
        assertEquals(0, camera.state!!.viewers)
    }

    @Test
    fun `una ruta que no es de la red local se cierra`() {
        val camera = Cam("00000000000000aa").goLive()
        val peer = join(camera).second
        peer.events.onRoute("192.168.1.20", "192.168.1.30")
        peer.events.onRoute("192.168.1.20", null)
        settle()
        assertFalse(peer.closed)
        peer.events.onRoute("192.168.1.20", "83.40.1.2")
        await("fuera") { peer.closed }
        assertEquals(0, camera.state!!.viewers)
    }

    @Test
    fun `una cámara recién puesta cede ante la que ya emite, aunque tenga el id menor`() {
        val old = Cam("ffffffffffffffff").goLive()
        val newcomer = Cam("0000000000000001")
        newcomer.engine.start(capturing, 0)
        newcomer.engine.cameraFound("127.0.0.1", old.port)
        await("cede") { newcomer.state?.phase == CameraPhase.YIELDED }
        assertNull(newcomer.state!!.port)
        // No vuelve sola.
        clock.addAndGet(60_000)
        newcomer.tick()
        assertEquals(CameraPhase.YIELDED, newcomer.state!!.phase)
        old.tick()
        assertEquals(CameraPhase.LIVE, old.state!!.phase)
        // Hasta que la persona la pone otra vez a emitir.
        old.engine.stop()
        newcomer.engine.start(capturing, 0)
        settle()
        clock.addAndGet(CameraEngine.CHECK_MS)
        newcomer.tick()
        assertEquals(CameraPhase.LIVE, newcomer.state!!.phase)
    }

    @Test
    fun `de dos cámaras que emiten cede la de id mayor cuando es ella la que llama`() {
        val small = Cam("0000000000000001").goLive()
        val big = Cam("0000000000000002").goLive()
        val (client, peer) = join(big)
        big.engine.cameraFound("127.0.0.1", small.port)
        await("cede") { big.state!!.phase == CameraPhase.YIELDED }
        // Deja de escuchar y cierra todo lo que tenía.
        assertEquals(CameraState(CameraPhase.YIELDED, port = null, viewers = 0, outdated = false), big.state)
        assertTrue(peer.closed)
        assertEquals("cierre null", client.seen.next())
        Thread.sleep(200)
        assertEquals(CameraPhase.LIVE, small.state!!.phase)
    }

    @Test
    fun `de dos cámaras que emiten cede la de id mayor cuando es ella la que escucha`() {
        val small = Cam("0000000000000001").goLive()
        val big = Cam("0000000000000002").goLive()
        val peer = join(big).second
        val oldPort = big.port
        small.engine.cameraFound("127.0.0.1", oldPort)
        await("cede") { big.state!!.phase == CameraPhase.YIELDED }
        assertNull(big.state!!.port)
        assertTrue(peer.closed)
        Thread.sleep(200)
        assertEquals(CameraPhase.LIVE, small.state!!.phase)
        // En ese puerto ya no contesta nadie.
        assertEquals("cierre null", Client(oldPort).seen.next())
    }

    @Test
    fun `verse a sí misma o ver una cámara de otra casa no cambia nada`() {
        val camera = Cam("0000000000000002").goLive()
        val neighbour = Cam("0000000000000001", key = otherHouse).goLive()
        val peer = join(camera).second
        camera.engine.cameraFound("127.0.0.1", camera.port)
        camera.engine.cameraFound("127.0.0.1", neighbour.port)
        camera.engine.cameraFound("8.8.8.8", 48612) // no es de la red local: ni se llama
        Thread.sleep(500)
        settle()
        assertEquals(CameraState(CameraPhase.LIVE, camera.port, viewers = 1, outdated = false), camera.state)
        assertEquals(CameraPhase.LIVE, neighbour.state!!.phase)
        assertFalse(peer.closed)
    }

    @Test
    fun `una app de otra versión que llama, lo dice`() {
        val camera = Cam("00000000000000aa").goLive()
        val socket = Socket("127.0.0.1", camera.port).also { sockets.add(it) }
        socket.getOutputStream().write(Framing.frame(byteArrayOf(0x44, 0x54, 0x4C, 0x42, 2) + ByteArray(40)))
        await("otra versión") { camera.state!!.outdated }
        assertEquals(CameraPhase.LIVE, camera.state!!.phase)
    }

    @Test
    fun `una cámara de otra versión en la wifi, lo dice`() {
        val server = ServerSocket(0).also { sockets.add(it) }
        val camera = Cam("00000000000000aa").goLive()
        camera.engine.cameraFound("127.0.0.1", server.localPort)
        val socket = server.accept().also { sockets.add(it) }
        socket.getOutputStream().write(Framing.frame(byteArrayOf(0x44, 0x54, 0x4C, 0x42, 2) + ByteArray(40)))
        await("otra versión") { camera.state!!.outdated }
        assertEquals(CameraPhase.LIVE, camera.state!!.phase)
    }

    @Test
    fun `al parar cierra el puerto y todas las conexiones, y no manda nada más`() {
        val camera = Cam("00000000000000aa").goLive()
        val connected = join(camera).second
        val (waiting, pending) = knock(camera)
        val port = camera.port
        connected.control.clear()
        camera.engine.stop()
        settle()
        assertEquals(CameraState(CameraPhase.STOPPED, port = null, viewers = 0, outdated = false), camera.state)
        assertTrue(connected.closed && pending.closed)
        assertEquals("cierre null", waiting.seen.next())
        assertEquals("cierre null", Client(port).seen.next())

        clock.addAndGet(60_000)
        camera.tick()
        camera.engine.update(capturing.copy(night = true))
        camera.engine.cameraFound("127.0.0.1", port)
        connected.events.onControl(ControlMessage.Night(true).encode())
        settle()
        connected.control.nothingFor(100)
        camera.nights.nothingFor(1)
        assertEquals(CameraPhase.STOPPED, camera.state!!.phase)
    }
}
