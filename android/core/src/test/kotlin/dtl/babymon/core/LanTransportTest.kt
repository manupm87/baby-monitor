package dtl.babymon.core

import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

// Conexiones TCP de verdad, en esta misma máquina (127.0.0.1) y en el puerto que dé el sistema.
class LanTransportTest {
    private sealed interface Event {
        data class Secure(val connection: LanConnection, val peer: Hello) : Event
        data class Message(val connection: LanConnection, val message: SignalMessage) : Event
        data class Close(val connection: LanConnection, val error: ProtocolError?) : Event
    }

    private class Recorder : LanConnection.Events {
        private val events = LinkedBlockingQueue<Event>()

        override fun onSecure(connection: LanConnection, peer: Hello) { events.add(Event.Secure(connection, peer)) }
        override fun onMessage(connection: LanConnection, message: SignalMessage) { events.add(Event.Message(connection, message)) }
        override fun onClose(connection: LanConnection, error: ProtocolError?) { events.add(Event.Close(connection, error)) }

        fun next(): Event = events.poll(5, TimeUnit.SECONDS) ?: fail("no ha llegado ningún aviso en 5 s")
        fun secure(): Event.Secure = next() as? Event.Secure ?: fail("se esperaba el saludo completo")
        fun message(): SignalMessage = (next() as? Event.Message ?: fail("se esperaba un mensaje")).message
        fun close(): ProtocolError? = (next().also { if (it !is Event.Close) fail("se esperaba el cierre y llegó $it") } as Event.Close).error
        fun nothingFor(ms: Long) = assertNull(events.poll(ms, TimeUnit.MILLISECONDS))
    }

    private val house = Keys.houseKey(CODE)
    private val otherHouse = Keys.houseKey("23456789abcdefghjkmn")
    private val viewerHello = Hello(Role.VIEWER, "0123456789abcdef")
    private val cameraHello = Hello(Role.CAMERA, "fedcba9876543210", streaming = true)
    private val executor = Executors.newSingleThreadExecutor()
    private val atCamera = Recorder()
    private val atViewer = Recorder()
    private val listeners = ArrayList<LanListener>()
    private val sockets = ArrayList<Socket>()

    @AfterTest
    fun cleanUp() {
        listeners.forEach { it.stop() }
        sockets.forEach { it.close() }
        executor.shutdownNow()
    }

    private fun listen(handshakeTimeoutMs: Long = ProtocolV1.HANDSHAKE_TIMEOUT_MS, hello: () -> Hello = { cameraHello }): Int {
        val listener = LanListener(house, hello, atCamera, executor, handshakeTimeoutMs)
        listeners.add(listener)
        return listener.start(0)
    }

    private fun call(port: Int, key: ByteArray = house, hello: Hello = viewerHello, handshakeTimeoutMs: Long = ProtocolV1.HANDSHAKE_TIMEOUT_MS) =
        LanConnection.connect("127.0.0.1", port, key, hello, atViewer, executor, handshakeTimeoutMs)

    // Un cliente TCP a pelo, para mandar lo que una app nunca mandaría.
    private fun raw(port: Int): Socket = Socket("127.0.0.1", port).also {
        it.soTimeout = 5_000
        sockets.add(it)
    }

    // Lo que manda el otro lado hasta que cierra.
    private fun Socket.readUntilClosed(): ByteArray = getInputStream().readBytes()

    @Test
    fun `con el mismo código los dos lados completan el saludo y se pasan oferta y respuesta`() {
        val viewer = call(listen())
        val seenByViewer = atViewer.secure()
        val seenByCamera = atCamera.secure()
        assertEquals(cameraHello, seenByViewer.peer)
        assertEquals(viewerHello, seenByCamera.peer)
        assertTrue(viewer.isSecure && seenByCamera.connection.isSecure)
        assertEquals(cameraHello, viewer.peerHello)
        assertEquals("127.0.0.1", viewer.remoteHost)
        assertEquals("127.0.0.1", seenByCamera.connection.remoteHost)

        // Una oferta de unos 20 000 bytes llega entera.
        val offer = SignalMessage.Offer("v=0\r\n" + "a=candidate:1 1 udp 2 192.168.1.20 9 typ host\r\n".repeat(400))
        seenByCamera.connection.send(offer)
        assertEquals<SignalMessage>(offer, atViewer.message())
        val answer = SignalMessage.Answer("v=0\r\ns=cámara\r\n")
        viewer.send(answer)
        assertEquals<SignalMessage>(answer, atCamera.message())

        // WebRTC conectado: quien llama cierra, y los dos lo ven como un cierre normal.
        viewer.close()
        assertNull(atViewer.close())
        assertNull(atCamera.close())
        assertTrue(viewer.isClosed)
        viewer.send(answer) // ya cerrada: no hace nada
        viewer.close()
        atViewer.nothingFor(200)
        atCamera.nothingFor(1)
    }

    @Test
    fun `varios mensajes seguidos llegan en orden`() {
        call(listen())
        atViewer.secure()
        val camera = atCamera.secure().connection
        val offers = List(50) { SignalMessage.Offer("oferta $it") }
        offers.forEach(camera::send)
        assertEquals<List<SignalMessage>>(offers, List(50) { atViewer.message() })
    }

    @Test
    fun `con códigos distintos nadie completa el saludo`() {
        call(listen(), key = otherHouse)
        // La cámara no descifra el `hola` y cierra; el espectador solo ve que se ha cerrado.
        assertEquals(ProtocolError.NotAuthentic, atCamera.close())
        assertNull(atViewer.close())
    }

    @Test
    fun `un cliente que conecta y no manda nada se cierra al pasar el plazo del saludo`() {
        val socket = raw(listen(handshakeTimeoutMs = 300))
        val started = System.nanoTime()
        assertEquals(ProtocolError.Timeout, atCamera.close())
        val elapsedMs = (System.nanoTime() - started) / 1_000_000
        assertTrue(elapsedMs in 200..3_000, "cerró a los $elapsedMs ms")
        assertEquals(0, socket.readUntilClosed().size)
    }

    @Test
    fun `quien llama también cierra si la cámara no completa el saludo a tiempo`() {
        // Un servidor que acepta y se calla.
        val silent = ServerSocket(0)
        try {
            call(silent.localPort, handshakeTimeoutMs = 300)
            val accepted = silent.accept().also(sockets::add)
            assertEquals(ProtocolError.Timeout, atViewer.close())
            // Había mandado su saludo en claro, y nada más.
            accepted.soTimeout = 5_000
            assertEquals(4 + ProtocolV1.CLEAR_HELLO_LENGTH, accepted.readUntilClosed().size)
        } finally {
            silent.close()
        }
    }

    @Test
    fun `un marco de más de 65 536 bytes se cierra sin responder`() {
        val socket = raw(listen())
        socket.getOutputStream().write("ffffffff".hexToBytes())
        assertEquals(ProtocolError.FrameTooLarge, atCamera.close())
        assertEquals(0, socket.readUntilClosed().size)
    }

    @Test
    fun `algo que no es este protocolo se cierra sin responder`() {
        val socket = raw(listen())
        socket.getOutputStream().write(Framing.frame("GET / HTTP/1.1\r\n\r\n".utf8()))
        assertEquals(ProtocolError.BadHello, atCamera.close())
        assertEquals(0, socket.readUntilClosed().size)
    }

    @Test
    fun `a otra versión la cámara le responde con su saludo en claro antes de cerrar`() {
        val socket = raw(listen())
        socket.getOutputStream().write(Framing.frame("44544c4202".hexToBytes() + ByteArray(32)))
        assertEquals(ProtocolError.VersionMismatch(2), atCamera.close())
        val reply = socket.readUntilClosed()
        assertEquals(4 + ProtocolV1.CLEAR_HELLO_LENGTH, reply.size)
        assertEquals("0000002544544c4201", reply.copyOf(9).toHex())
    }

    @Test
    fun `sin oferta en el plazo, el espectador cierra`() {
        val viewer = call(listen())
        atViewer.secure()
        viewer.expectMessage(300)
        assertEquals(ProtocolError.Timeout, atViewer.close())
        atCamera.secure()
        assertNull(atCamera.close())
    }

    @Test
    fun `si la oferta llega a tiempo, el plazo no salta después`() {
        val viewer = call(listen())
        atViewer.secure()
        viewer.expectMessage(400)
        atCamera.secure().connection.send(SignalMessage.Offer("v=0\r\n"))
        assertEquals<SignalMessage>(SignalMessage.Offer("v=0\r\n"), atViewer.message())
        atViewer.nothingFor(800)
        assertFalse(viewer.isClosed)
    }

    @Test
    fun `lleno, la cámara lo dice y cierra, y el espectador lo recibe antes del cierre`() {
        call(listen())
        atViewer.secure()
        val camera = atCamera.secure().connection
        camera.send(SignalMessage.Full)
        camera.close()
        assertEquals<SignalMessage>(SignalMessage.Full, atViewer.message())
        assertNull(atViewer.close())
    }

    @Test
    fun `una cámara que llama a otra recibe su hola, con si emite en ese momento`() {
        var streaming = false
        val port = listen(hello = { cameraHello.copy(streaming = streaming) })
        val calling = Hello(Role.CAMERA, "0000000000000001", streaming = true)
        call(port, hello = calling).also { assertEquals(false, atViewer.secure().peer.streaming) }.close()
        assertEquals(calling, atCamera.secure().peer)
        streaming = true
        atViewer.close()
        call(port, hello = calling)
        assertEquals(true, atViewer.secure().peer.streaming)
    }

    @Test
    fun `al dejar de escuchar se cierran las conexiones abiertas y no se aceptan más`() {
        val port = listen()
        call(port)
        atViewer.secure()
        atCamera.secure()
        val listener = listeners.single()
        assertEquals(port, listener.port)
        listener.stop()
        assertNull(listener.port)
        assertNull(atCamera.close())
        assertNull(atViewer.close())
        // Ya no hay nadie en ese puerto.
        call(port)
        assertNull(atViewer.close())
    }

    @Test
    fun `si no hay nadie escuchando, la llamada se cierra sin más`() {
        val free = ServerSocket(0).use { it.localPort }
        val viewer = call(free)
        assertNull(atViewer.close())
        assertFalse(viewer.isSecure)
        assertNull(viewer.peerHello)
    }

    @Test
    fun `si el puerto está ocupado se escucha en el que dé el sistema`() {
        val busy = ServerSocket(0)
        try {
            val listener = LanListener(house, { cameraHello }, atCamera, executor)
            listeners.add(listener)
            val port = listener.start(busy.localPort)
            assertNotEquals(busy.localPort, port)
            assertTrue(port in 1..65_535)
            call(port)
            assertEquals(cameraHello, atViewer.secure().peer)
            assertFailsWith<IllegalStateException> { listener.start(0) }
        } finally {
            busy.close()
        }
    }

    @Test
    fun `quien no tiene el código no puede ocupar más de ocho conexiones a medias`() {
        val port = listen()
        val idle = List(LanListener.MAX_PENDING) { raw(port) }
        // Que la cámara las haya aceptado todas: cada una recibe respuesta a su saludo en claro.
        for (socket in idle) {
            socket.getOutputStream().write(Framing.frame(Framing.clearHello(counting(0))))
            assertEquals(4 + ProtocolV1.CLEAR_HELLO_LENGTH, socket.getInputStream().readNBytes(4 + ProtocolV1.CLEAR_HELLO_LENGTH).size)
        }
        // La novena se cierra en el acto, sin saludo ni aviso.
        val extra = raw(port)
        assertEquals(0, extra.readUntilClosed().size)
        atCamera.nothingFor(100)
        // Las que ya estaban siguen esperando su `hola`.
        idle.first().soTimeout = 200
        assertFailsWith<SocketTimeoutException> { idle.first().getInputStream().read() }
        // Al irse una, cabe otra, y con el código entra.
        idle.last().close()
        assertNull(atCamera.close())
        call(port)
        assertEquals(cameraHello, atViewer.secure().peer)
    }

    @Test
    fun `después de cerrar no llega ningún aviso más`() {
        val viewer = call(listen())
        atViewer.secure()
        val camera = atCamera.secure().connection
        viewer.close()
        camera.send(SignalMessage.Offer("tarde"))
        assertNull(atViewer.close())
        atViewer.nothingFor(300)
    }

    @Test
    fun `solo se llama a direcciones IP de la red local, nunca a un nombre`() {
        for (host in listOf("192.168.1.20", "10.0.0.7", "127.0.0.1", " 192.168.1.20 ", "::1", "[::1]", "fd12:3456:789a::1")) {
            assertTrue(LanConnection.canDial(host), host)
        }
        for (host in listOf("8.8.8.8", "100.64.0.1", "2a02:1234::1", "abc.local", "ABC.LOCAL", "localhost", "example.com", "", "192.168.1", "0.0.0.0")) {
            assertFalse(LanConnection.canDial(host), host)
        }
        assertFailsWith<IllegalArgumentException> { LanConnection.connect("8.8.8.8", 48612, house, viewerHello, atViewer, executor) }
        assertFailsWith<IllegalArgumentException> { LanConnection.connect("abc.local", 48612, house, viewerHello, atViewer, executor) }
        assertFailsWith<IllegalArgumentException> { LanConnection.connect("192.168.1.20", 0, house, viewerHello, atViewer, executor) }
    }
}
