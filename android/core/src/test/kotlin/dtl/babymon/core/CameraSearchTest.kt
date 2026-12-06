package dtl.babymon.core

import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

// La búsqueda del espectador contra cámaras de verdad (`LanListener`) en esta misma máquina.
class CameraSearchTest {
    private val house = Keys.houseKey(CODE)
    private val otherHouse = Keys.houseKey("23456789abcdefghjkmn")
    private val viewerHello = Hello(Role.VIEWER, "0123456789abcdef")
    private val executor = Executors.newSingleThreadExecutor()
    private val listeners = ArrayList<LanListener>()

    // Lo que le llega a la búsqueda, como texto.
    private val found = LinkedBlockingQueue<String>()
    private val searchEvents = object : CameraSearch.Events {
        override fun onOffer(camera: Hello, sdp: String, host: String, port: Int) { found.add("oferta de ${camera.id} en $host:$port: $sdp") }
        override fun onFull() { found.add("lleno") }
        override fun onOutdated() { found.add("otra versión") }
        override fun onEnded() { found.add("cortada") }
    }

    // Una cámara de pruebas: al completar el saludo hace lo que diga `onViewer`, y apunta lo que ve.
    private inner class Camera(key: ByteArray, id: String, private val onViewer: (LanConnection) -> Unit) : LanConnection.Events {
        val hello = Hello(Role.CAMERA, id, streaming = true)
        val seen = LinkedBlockingQueue<String>()
        val port: Int = LanListener(key, { hello }, this, executor).also(listeners::add).start(0)

        override fun onSecure(connection: LanConnection, peer: Hello) {
            seen.add("saludo")
            onViewer(connection)
        }
        override fun onMessage(connection: LanConnection, message: SignalMessage) { seen.add("mensaje $message") }
        override fun onClose(connection: LanConnection, error: ProtocolError?) { seen.add("cierre $error") }
    }

    private fun camera(key: ByteArray = house, id: String = "fedcba9876543210", onViewer: (LanConnection) -> Unit = { it.send(SignalMessage.Offer("sdp de $id")) }) =
        Camera(key, id, onViewer)

    private fun search(offerTimeoutMs: Long = ProtocolV1.OFFER_TIMEOUT_MS) = CameraSearch(house, viewerHello, searchEvents, executor, offerTimeoutMs)

    private fun LinkedBlockingQueue<String>.next(): String = poll(5, TimeUnit.SECONDS) ?: fail("no ha llegado nada en 5 s")
    private fun LinkedBlockingQueue<String>.nothingFor(ms: Long) = assertNull(poll(ms, TimeUnit.MILLISECONDS))

    @AfterTest
    fun cleanUp() {
        listeners.forEach { it.stop() }
        executor.shutdownNow()
    }

    @Test
    fun `encuentra su cámara, recibe la oferta y le manda la respuesta`() {
        val camera = camera()
        val search = search()
        search.tryAddress("127.0.0.1", camera.port)
        assertEquals("oferta de fedcba9876543210 en 127.0.0.1:${camera.port}: sdp de fedcba9876543210", found.next())
        assertEquals("saludo", camera.seen.next())
        search.answer("la respuesta")
        assertEquals("mensaje Answer(sdp=la respuesta)", camera.seen.next())
        // WebRTC conectado: quien llama cierra la conexión TCP, y no hay más avisos.
        search.close()
        assertEquals("cierre null", camera.seen.next())
        found.nothingFor(200)
    }

    @Test
    fun `entre varias cámaras solo completa el saludo la de su casa, y de las demás no dice nada`() {
        val neighbour = camera(key = otherHouse, id = "aaaaaaaaaaaaaaaa")
        val nobody = ServerSocket(0).use { it.localPort } // ahí ya no hay nadie
        val ours = camera()
        val search = search()
        search.tryAddress("127.0.0.1", neighbour.port)
        search.tryAddress("127.0.0.1", nobody)
        search.tryAddress("127.0.0.1", ours.port)
        assertEquals("oferta de fedcba9876543210 en 127.0.0.1:${ours.port}: sdp de fedcba9876543210", found.next())
        // La vecina nunca completa el saludo: o no descifra el `hola`, o ve que le cierran antes.
        assertTrue(neighbour.seen.next() in setOf("cierre NotAuthentic", "cierre null"))
        found.nothingFor(200)
        neighbour.seen.nothingFor(1)
    }

    @Test
    fun `gana el primer saludo completo y los demás intentos se cierran`() {
        // La misma cámara vista por dos caminos (el anuncio en la wifi y la última dirección conocida).
        val first = camera(id = "1111111111111111")
        val second = camera(id = "2222222222222222")
        val search = search()
        search.tryAddress("127.0.0.1", first.port)
        search.tryAddress("127.0.0.1", second.port)
        val offer = found.next()
        val (winner, loser) = if ("1111111111111111" in offer) first to second else second to first
        assertEquals("saludo", winner.seen.next())
        // La otra, haya llegado o no a completar el saludo, acaba cerrada y sin oferta entregada.
        val atLoser = generateSequence { loser.seen.poll(2, TimeUnit.SECONDS) }.takeWhile { !it.startsWith("cierre") }.toList()
        assertEquals(emptyList(), atLoser - "saludo")
        found.nothingFor(200)
        winner.seen.nothingFor(1)
    }

    @Test
    fun `una dirección que ya se está probando no se llama dos veces`() {
        val camera = camera(onViewer = {})
        val search = search()
        repeat(5) { search.tryAddress("127.0.0.1", camera.port) }
        assertEquals("saludo", camera.seen.next())
        camera.seen.nothingFor(300)
    }

    @Test
    fun `lleno, lo dice y termina`() {
        val camera = camera(onViewer = {
            it.send(SignalMessage.Full)
            it.close()
        })
        val search = search()
        search.tryAddress("127.0.0.1", camera.port)
        assertEquals("lleno", found.next())
        found.nothingFor(300)
        // Terminada: ya no prueba más direcciones.
        search.tryAddress("127.0.0.1", camera.port)
        assertEquals("saludo", camera.seen.next())
        assertEquals("cierre null", camera.seen.next())
        camera.seen.nothingFor(300)
    }

    @Test
    fun `sin oferta en el plazo, corta y lo dice para volver a buscar`() {
        val camera = camera(onViewer = {})
        search(offerTimeoutMs = 300).tryAddress("127.0.0.1", camera.port)
        assertEquals("cortada", found.next())
        assertEquals("saludo", camera.seen.next())
        assertEquals("cierre null", camera.seen.next())
        found.nothingFor(200)
    }

    @Test
    fun `si la cámara se va tras la oferta, lo dice para volver a buscar`() {
        var atCamera: LanConnection? = null
        val camera = camera(onViewer = {
            atCamera = it
            it.send(SignalMessage.Offer("sdp"))
        })
        val search = search()
        search.tryAddress("127.0.0.1", camera.port)
        found.next()
        atCamera!!.close()
        assertEquals("cortada", found.next())
        // Ya no hay a quién contestar: no hace nada.
        search.answer("tarde")
        found.nothingFor(200)
    }

    @Test
    fun `una cámara de otra versión, lo dice y deja de buscar`() {
        // Algo que contesta al saludo en claro con la versión 2.
        val server = ServerSocket(0)
        val v2 = Thread {
            server.accept().use { socket: Socket ->
                socket.getInputStream().readNBytes(4 + ProtocolV1.CLEAR_HELLO_LENGTH)
                socket.getOutputStream().write(Framing.frame("44544c4202".hexToBytes() + ByteArray(40)))
                socket.getInputStream().read()
            }
        }.apply { isDaemon = true; start() }
        try {
            val ours = camera(onViewer = {})
            val search = search()
            search.tryAddress("127.0.0.1", server.localPort)
            assertEquals("otra versión", found.next())
            search.tryAddress("127.0.0.1", ours.port)
            ours.seen.nothingFor(300)
            found.nothingFor(1)
        } finally {
            server.close()
            v2.join(2_000)
        }
    }

    @Test
    fun `lo que no es una IP de la red local ni se intenta`() {
        val search = search()
        for (host in listOf("8.8.8.8", "abc.local", "example.com", "")) search.tryAddress(host, 48612)
        search.tryAddress("127.0.0.1", 0)
        search.tryAddress("127.0.0.1", 70_000)
        found.nothingFor(300)
    }

    @Test
    fun `tras close no llega ningún aviso, ni la oferta que venía de camino`() {
        val camera = camera(onViewer = { connection ->
            Thread.sleep(200)
            connection.send(SignalMessage.Offer("tarde"))
        })
        val search = search()
        search.tryAddress("127.0.0.1", camera.port)
        assertEquals("saludo", camera.seen.next())
        search.close()
        found.nothingFor(600)
    }

    @Test
    fun `quien busca es un espectador`() {
        assertFailsWith<IllegalArgumentException> {
            CameraSearch(house, Hello(Role.CAMERA, "0123456789abcdef", streaming = false), searchEvents, executor)
        }
    }
}
