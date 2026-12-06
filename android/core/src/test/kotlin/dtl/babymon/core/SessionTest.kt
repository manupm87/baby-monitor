package dtl.babymon.core

import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SessionTest {
    private val house = Keys.houseKey(CODE)
    private val clientNonce = counting(0x00)
    private val serverNonce = counting(0x20)
    private val viewerHello = Hello(Role.VIEWER, "0123456789abcdef", Hello.OS_IOS)
    private val cameraHello = Hello(Role.CAMERA, "fedcba9876543210", Hello.OS_IOS, streaming = true)

    private fun client(hello: Hello = viewerHello, key: ByteArray = house) = Session(Session.Side.CLIENT, key, hello, clientNonce)
    private fun server(hello: Hello = cameraHello, key: ByteArray = house) = Session(Session.Side.SERVER, key, hello, serverNonce)

    private val clearHelloLength = 4 + ProtocolV1.CLEAR_HELLO_LENGTH

    // Las claves de la conexión de estas pruebas, para escribir a mano lo que mandaría el otro lado.
    private val keys = Keys.sessionKeys(house, clientNonce, serverNonce)
    private fun fromServer(vararg texts: String): ByteArray {
        val sealer = Sealer(keys.serverToClient)
        return texts.fold(ByteArray(0)) { all, text -> all + Framing.frame(sealer.seal(text.utf8())) }
    }
    private fun fromClient(vararg texts: String): ByteArray {
        val sealer = Sealer(keys.clientToServer)
        return texts.fold(ByteArray(0)) { all, text -> all + Framing.frame(sealer.seal(text.utf8())) }
    }
    private val serverClearHello = Framing.frame(Framing.clearHello(serverNonce))
    private val clientClearHello = Framing.frame(Framing.clearHello(clientNonce))

    // Lleva los bytes de un lado al otro hasta que ninguno tiene nada que decir, en trozos de
    // `chunk` bytes. Devuelve todo lo que mandó cada uno.
    private fun converse(client: Session, server: Session, chunk: Int = Int.MAX_VALUE): Pair<ByteArray, ByteArray> {
        var toServer = client.start()
        var toClient = server.start()
        var sentByClient = toServer
        var sentByServer = toClient
        while (toServer.isNotEmpty() || toClient.isNotEmpty()) {
            var nextToClient = ByteArray(0)
            for (piece in toServer.asList().chunked(chunk)) nextToClient += server.receive(piece.toByteArray()).reply
            var nextToServer = ByteArray(0)
            for (piece in toClient.asList().chunked(chunk)) nextToServer += client.receive(piece.toByteArray()).reply
            toServer = nextToServer
            toClient = nextToClient
            sentByClient += toServer
            sentByServer += toClient
        }
        return sentByClient to sentByServer
    }

    @Test
    fun `el saludo de los vectores, byte a byte en los dos sentidos`() {
        val v = Vectors.handshake
        assertEquals(CODE, v.text("code"))
        assertContentEquals(clientNonce, v.bytes("clientNonce"))
        assertContentEquals(serverNonce, v.bytes("serverNonce"))
        val client = client()
        val server = server()
        val (sentByClient, sentByServer) = converse(client, server)
        assertEquals(v.text("bytesClientToServer"), sentByClient.toHex())
        assertEquals(v.text("bytesServerToClient"), sentByServer.toHex())
        assertTrue(client.isSecure && server.isSecure)
        assertEquals(cameraHello, client.peerHello)
        assertEquals(viewerHello, server.peerHello)
    }

    @Test
    fun `quien escucha, al recibir entero lo de los vectores, saca el hola de quien llama`() {
        val v = Vectors.handshake
        val server = server()
        assertEquals(0, server.start().size)
        val step = server.receive(v.bytes("bytesClientToServer"))
        assertNull(step.failure)
        assertTrue(step.messages.isEmpty())
        assertEquals(v.text("bytesServerToClient"), step.reply.toHex())
        assertTrue(server.isSecure)
        assertEquals<SignalMessage?>(SignalMessage.decode(v.text("clientHello").utf8()), server.peerHello)
    }

    @Test
    fun `quien llama, al recibir entero lo de los vectores, saca el hola de quien escucha`() {
        val v = Vectors.handshake
        val client = client()
        val first = client.start()
        val step = client.receive(v.bytes("bytesServerToClient"))
        assertNull(step.failure)
        assertEquals(v.text("bytesClientToServer"), (first + step.reply).toHex())
        assertTrue(client.isSecure)
        assertEquals<SignalMessage?>(SignalMessage.decode(v.text("serverHello").utf8()), client.peerHello)
    }

    @Test
    fun `lo de los vectores entregado de byte en byte da lo mismo`() {
        val v = Vectors.handshake
        val server = server()
        var reply = ByteArray(0)
        for (b in v.bytes("bytesClientToServer")) reply += server.receive(byteArrayOf(b)).reply
        assertEquals(v.text("bytesServerToClient"), reply.toHex())
        assertTrue(server.isSecure)
    }

    @Test
    fun `dos sesiones con azar propio, pasándose los bytes de uno en uno`() {
        val client = Session(Session.Side.CLIENT, house, viewerHello)
        val server = Session(Session.Side.SERVER, house, cameraHello)
        val (sentByClient, sentByServer) = converse(client, server, chunk = 1)
        assertTrue(client.isSecure && server.isSecure)
        assertEquals(cameraHello, client.peerHello)
        assertEquals(viewerHello, server.peerHello)
        // El azar es nuevo en cada conexión: no salen los bytes de los vectores.
        assertFalse(sentByClient.toHex() == Vectors.handshake.text("bytesClientToServer"))
        assertFalse(sentByServer.toHex() == Vectors.handshake.text("bytesServerToClient"))
        assertEquals(clearHelloLength, sentByClient.size - (4 + viewerHello.encode().size + 16))
    }

    @Test
    fun `oferta y respuesta tras el saludo, cada una llega una vez`() {
        val client = client()
        val server = server()
        converse(client, server)
        val offer = SignalMessage.Offer("v=0\r\n" + "a=candidate:1 1 udp 2 192.168.1.20 9 typ host\r\n".repeat(400)) // unos 20 000 bytes
        val atClient = client.receive(server.send(offer))
        assertNull(atClient.failure)
        assertEquals(listOf<SignalMessage>(offer), atClient.messages)
        assertEquals(0, atClient.reply.size)
        val answer = SignalMessage.Answer("v=0\r\ns=cámara\r\n")
        assertEquals(listOf<SignalMessage>(answer), server.receive(client.send(answer)).messages)
        // Los contadores siguen: el `hola` usó el 0, estos el 1, el siguiente el 2.
        assertEquals(listOf<SignalMessage>(SignalMessage.Full), client.receive(server.send(SignalMessage.Full)).messages)
    }

    @Test
    fun `varios mensajes en una entrega salen todos, en orden, y los de t desconocido se ignoran`() {
        val client = client()
        client.start()
        val hello = String(cameraHello.encode(), Charsets.UTF_8)
        val step = client.receive(serverClearHello + fromServer("""{"t":"del-futuro"}""", hello, """{"t":"del-futuro","x":1}""", """{"t":"oferta","sdp":"a"}""", """{"t":"lleno"}"""))
        assertNull(step.failure)
        assertEquals(cameraHello, client.peerHello)
        assertEquals(listOf(SignalMessage.Offer("a"), SignalMessage.Full), step.messages)
    }

    @Test
    fun `con códigos distintos quien escucha no descifra el hola y no manda nada cifrado`() {
        val client = client(key = Keys.houseKey("23456789abcdefghjkmn"))
        val server = server()
        val (_, sentByServer) = converse(client, server)
        assertEquals(ProtocolError.NotAuthentic, server.failure)
        assertFalse(server.isSecure)
        assertNull(server.peerHello)
        // Solo su saludo en claro.
        assertEquals(serverClearHello.toHex(), sentByServer.toHex())
        assertFalse(client.isSecure)
    }

    @Test
    fun `saludo en claro de otra versión, quien escucha responde con el suyo y los dos lo dicen`() {
        val v2 = Framing.frame("44544c4202".hexToBytes() + ByteArray(32))
        val server = server()
        val atServer = server.receive(v2)
        assertEquals(ProtocolError.VersionMismatch(2), atServer.failure)
        assertEquals(serverClearHello.toHex(), atServer.reply.toHex())

        val client = client()
        client.start()
        val atClient = client.receive(v2)
        assertEquals(ProtocolError.VersionMismatch(2), atClient.failure)
        assertEquals(0, atClient.reply.size)
    }

    @Test
    fun `la versión se mira antes que la longitud, otra versión puede medir otra cosa`() {
        for (payload in listOf("44544c4202", "44544c42ff" + "00".repeat(100), "44544c4200")) {
            val expected = ProtocolError.VersionMismatch(payload.substring(8, 10).toInt(16))
            assertEquals(expected, server().receive(Framing.frame(payload.hexToBytes())).failure, payload)
            assertEquals(expected, client().also { it.start() }.receive(Framing.frame(payload.hexToBytes())).failure, payload)
        }
    }

    @Test
    fun `un primer marco que no es de este protocolo se cierra sin responder`() {
        val notOurs = listOf(
            "", // vacío
            "44544c42", // la marca sola, sin versión
            "44544c4301" + "00".repeat(32), // otra marca
            "474554202f20485454502f312e310d0a", // "GET / HTTP/1.1"
            "44544c4201" + "00".repeat(31), // versión 1 con 36 bytes
            "44544c4201" + "00".repeat(33), // versión 1 con 38 bytes
        )
        for (payload in notOurs) {
            val atServer = server().receive(Framing.frame(payload.hexToBytes()))
            assertEquals(ProtocolError.BadHello, atServer.failure, payload)
            assertEquals(0, atServer.reply.size, payload)
            val atClient = client().also { it.start() }.receive(Framing.frame(payload.hexToBytes()))
            assertEquals(ProtocolError.BadHello, atClient.failure, payload)
            assertEquals(0, atClient.reply.size, payload)
        }
    }

    @Test
    fun `un marco de más de 65 536 bytes se rechaza al ver la cabecera, antes que todo lo demás`() {
        val atServer = server().receive("00010001".hexToBytes())
        assertEquals(ProtocolError.FrameTooLarge, atServer.failure)
        assertEquals(0, atServer.reply.size)
        val client = client()
        val server = server()
        converse(client, server)
        assertEquals(ProtocolError.FrameTooLarge, client.receive("ffffffff".hexToBytes()).failure)
    }

    @Test
    fun `otra versión seguida de un marco enorme sigue siendo versión distinta, y se responde`() {
        val v2 = Framing.frame("44544c4202".hexToBytes() + ByteArray(32))
        val step = server().receive(v2 + "7fffffff".hexToBytes())
        assertEquals(ProtocolError.VersionMismatch(2), step.failure)
        assertEquals(serverClearHello.toHex(), step.reply.toHex())
    }

    @Test
    fun `un mensaje propio devuelto por el otro lado no se descifra`() {
        val client = client()
        client.start()
        val ownHello = client.receive(serverClearHello).reply
        assertTrue(ownHello.isNotEmpty())
        assertEquals(ProtocolError.NotAuthentic, client.receive(ownHello).failure)
    }

    @Test
    fun `un mensaje repetido no se descifra`() {
        val client = client()
        val server = server()
        converse(client, server)
        val offer = server.send(SignalMessage.Offer("v=0\r\n"))
        assertNull(client.receive(offer).failure)
        val again = client.receive(offer)
        assertEquals(ProtocolError.NotAuthentic, again.failure)
        assertTrue(again.messages.isEmpty())
    }

    @Test
    fun `un mensaje que se salta el contador no se descifra`() {
        val client = client()
        val server = server()
        converse(client, server)
        server.send(SignalMessage.Offer("perdido"))
        assertEquals(ProtocolError.NotAuthentic, client.receive(server.send(SignalMessage.Full)).failure)
    }

    @Test
    fun `tras un fallo la sesión no entrega ni manda nada más`() {
        val client = client()
        val server = server()
        converse(client, server)
        val offer = server.send(SignalMessage.Offer("v=0\r\n"))
        val tampered = offer.copyOf().also { it[10] = (it[10].toInt() xor 0x01).toByte() }
        assertEquals(ProtocolError.NotAuthentic, client.receive(tampered).failure)
        val after = client.receive(offer)
        assertEquals(ProtocolError.NotAuthentic, after.failure)
        assertTrue(after.messages.isEmpty())
        assertEquals(0, after.reply.size)
        assertFalse(client.isSecure)
        assertFailsWith<IllegalStateException> { client.send(SignalMessage.Answer("v=0\r\n")) }
    }

    @Test
    fun `los mensajes anteriores a un fallo se entregan, y el fallo se dice`() {
        val client = client()
        client.start()
        val hello = String(cameraHello.encode(), Charsets.UTF_8)
        val good = fromServer(hello, """{"t":"oferta","sdp":"a"}""")
        val step = client.receive(serverClearHello + good + Framing.frame(ByteArray(40)))
        assertEquals(listOf<SignalMessage>(SignalMessage.Offer("a")), step.messages)
        assertEquals(ProtocolError.NotAuthentic, step.failure)
    }

    @Test
    fun `un hola de otra versión, bien cifrado, es versión distinta`() {
        val client = client()
        client.start()
        val atClient = client.receive(serverClearHello + fromServer("""{"t":"hola","papel":"camara","id":"fedcba9876543210","v":2,"so":"ios","emitiendo":true}"""))
        assertEquals(ProtocolError.VersionMismatch(2), atClient.failure)
        assertFalse(client.isSecure)

        val atServer = server().receive(clientClearHello + fromClient(VIEWER_HELLO.replace("\"v\":1", "\"v\":3")))
        assertEquals(ProtocolError.VersionMismatch(3), atServer.failure)
        // No llega a mandar su `hola`: solo el saludo en claro.
        assertEquals(serverClearHello.toHex(), atServer.reply.toHex())
    }

    @Test
    fun `un hola mal formado, o un mensaje que no toca, cierra sin más`() {
        val hello = String(cameraHello.encode(), Charsets.UTF_8)
        val bad = listOf(
            listOf("""{"t":"hola","papel":"camara","id":"fedcba9876543210","v":1,"so":"ios"}"""), // cámara sin `emitiendo`
            listOf("esto no es JSON"),
            listOf("""{"t":"oferta","sdp":"v=0"}"""), // antes del `hola`
            listOf("""{"t":"lleno"}"""),
            listOf(hello, hello), // un segundo `hola`
            listOf(hello, """{"t":"oferta"}"""), // oferta sin `sdp`
        )
        for (texts in bad) {
            val client = client()
            client.start()
            assertEquals(ProtocolError.BadMessage, client.receive(serverClearHello + fromServer(*texts.toTypedArray())).failure, texts.toString())
        }
    }

    @Test
    fun `quien escucha siempre es una cámara`() {
        val client = client()
        client.start()
        val step = client.receive(serverClearHello + fromServer("""{"t":"hola","papel":"espectador","id":"fedcba9876543210","v":1,"so":"ios"}"""))
        assertEquals(ProtocolError.BadMessage, step.failure)
        assertFailsWith<IllegalArgumentException> { Session(Session.Side.SERVER, house, viewerHello) }
    }

    @Test
    fun `una cámara que llama a otra, cada una recibe el hola de la otra y deciden lo mismo`() {
        val calling = Hello(Role.CAMERA, "0000000000000001", streaming = false)
        val client = client(hello = calling)
        val server = server()
        converse(client, server)
        assertEquals(cameraHello, client.peerHello)
        assertEquals(calling, server.peerHello)
        assertTrue(CameraArbiter.mustYield(me = calling, other = client.peerHello!!))
        assertFalse(CameraArbiter.mustYield(me = cameraHello, other = server.peerHello!!))
    }

    @Test
    fun `no se manda nada cifrado antes de completar el saludo`() {
        val client = client()
        assertFailsWith<IllegalStateException> { client.receive(ByteArray(0)) } // falta start()
        client.start()
        assertFailsWith<IllegalStateException> { client.start() }
        assertFailsWith<IllegalStateException> { client.send(SignalMessage.Full) }
        client.receive(serverClearHello) // ya tiene claves, pero aún no el `hola` del otro
        assertFailsWith<IllegalStateException> { client.send(SignalMessage.Full) }

        val server = server()
        assertFailsWith<IllegalStateException> { server.send(SignalMessage.Full) }
        server.receive(clientClearHello)
        assertFailsWith<IllegalStateException> { server.send(SignalMessage.Full) }
    }

    @Test
    fun `el hola lo manda la sesión, no se puede mandar otro`() {
        val client = client()
        val server = server()
        converse(client, server)
        assertFailsWith<IllegalArgumentException> { server.send(cameraHello) }
    }

    @Test
    fun `un mensaje que no cabe en un marco no se manda ni gasta contador`() {
        val client = client()
        val server = server()
        converse(client, server)
        val tooLarge = assertFailsWith<ProtocolException> { server.send(SignalMessage.Offer("x".repeat(70_000))) }
        assertEquals(ProtocolError.FrameTooLarge, tooLarge.error)
        assertEquals(listOf<SignalMessage>(SignalMessage.Full), client.receive(server.send(SignalMessage.Full)).messages)
        // El más grande que cabe: 65 536 menos la etiqueta y lo que no es el SDP.
        val largest = SignalMessage.Offer("x".repeat(65_536 - 16 - """{"t":"oferta","sdp":""}""".length))
        assertEquals(4 + 65_536, server.send(largest).size)
    }

    @Test
    fun `el azar del saludo mide 32 bytes`() {
        assertFailsWith<IllegalArgumentException> { Session(Session.Side.CLIENT, house, viewerHello, ByteArray(31)) }
    }
}
