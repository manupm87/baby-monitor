package dtl.babymon.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

class MessagesTest {
    private val viewer = Hello(Role.VIEWER, "0123456789abcdef", Hello.OS_IOS)
    private val camera = Hello(Role.CAMERA, "fedcba9876543210", Hello.OS_ANDROID, streaming = true)
    private val beat = ControlMessage.Beat(streaming = true, reason = null, night = false, lens = "trasera", audioOnly = false, hot = false)

    private fun text(message: SignalMessage) = String(message.encode(), Charsets.UTF_8)
    private fun text(message: ControlMessage) = String(message.encode(), Charsets.UTF_8)
    private fun signal(json: String) = SignalMessage.decode(json.utf8())
    private fun control(json: String) = ControlMessage.decode(json.utf8())

    private fun assertBad(block: () -> Unit) {
        assertEquals(ProtocolError.BadMessage, assertFailsWith<ProtocolException> { block() }.error)
    }

    @Test
    fun `cada mensaje se escribe como en los ejemplos de la especificación`() {
        assertEquals(VIEWER_HELLO, text(viewer))
        assertEquals("""{"t":"hola","papel":"camara","id":"fedcba9876543210","v":1,"so":"android","emitiendo":true}""", text(camera))
        assertEquals("""{"t":"lleno"}""", text(SignalMessage.Full))
        assertEquals("""{"t":"oferta","sdp":"v=0\r\no=- …"}""", text(SignalMessage.Offer("v=0\r\no=- …")))
        assertEquals("""{"t":"respuesta","sdp":"v=0\r\no=- …"}""", text(SignalMessage.Answer("v=0\r\no=- …")))
        assertEquals("""{"t":"latido","emite":true,"motivo":null,"noche":false,"lente":"trasera","soloSonido":false,"calor":false}""", text(beat))
        assertEquals("""{"t":"noche","on":true}""", text(ControlMessage.Night(true)))
    }

    @Test
    fun `los textos de los vectores salen byte a byte`() {
        val frames = Vectors.list("frames").map { String(it.bytes("plaintext"), Charsets.UTF_8) }
        assertEquals(frames[0], text(viewer))
        assertEquals(frames[1], text(SignalMessage.Offer("v=0\r\ns=-\r\n")))
        assertEquals(frames[2], text(SignalMessage.Answer("v=0\r\ns=cámara\r\n")))
        assertEquals(frames[3], text(SignalMessage.Full))
        assertEquals(Vectors.handshake.text("serverHello"), text(camera.copy(os = Hello.OS_IOS)))
    }

    @Test
    fun `leer lo escrito devuelve el mismo mensaje`() {
        val sdp = "v=0\r\na=ice-ufrag:\"ab\\cd\"\r\ns=cámara 👶\u0001 \r\n"
        for (m in listOf(viewer, camera, camera.copy(streaming = false), SignalMessage.Full, SignalMessage.Offer(sdp), SignalMessage.Answer(sdp))) {
            assertEquals<SignalMessage?>(m, SignalMessage.decode(m.encode()))
        }
        for (m in listOf(beat, beat.copy(streaming = false, reason = "sin-camara", night = true, lens = "delantera", audioOnly = true, hot = true), ControlMessage.Night(true), ControlMessage.Night(false))) {
            assertEquals<ControlMessage?>(m, ControlMessage.decode(m.encode()))
        }
    }

    @Test
    fun `el orden de los campos y los espacios son libres, y los campos de más se ignoran`() {
        assertEquals<SignalMessage?>(viewer, signal(""" { "so" : "ios", "v" : 1, "futuro" : [1, {"a": null}], "id" : "0123456789abcdef",
            "papel" : "espectador", "t" : "hola" } """))
        assertEquals<SignalMessage?>(SignalMessage.Full, signal("""{"t":"lleno","motivo":"da igual"}"""))
        assertEquals<SignalMessage?>(SignalMessage.Offer("x"), signal("""{"sdp":"x","t":"oferta"}"""))
        assertEquals<ControlMessage?>(ControlMessage.Night(false), control("""{"on":false,"t":"noche","quien":"papá"}"""))
        // `emitiendo` solo cuenta en una cámara.
        assertEquals<SignalMessage?>(viewer, signal(VIEWER_HELLO.dropLast(1) + ""","emitiendo":true}"""))
    }

    @Test
    fun `un t desconocido se ignora`() {
        assertNull(signal("""{"t":"otra-cosa"}"""))
        assertNull(signal("""{"t":"latido","emite":true}""")) // es del canal de control, no de este
        assertNull(control("""{"t":"otra-cosa","on":3}"""))
        assertNull(control("""{"t":"hola"}"""))
        assertNull(signal("""{"t":""}"""))
    }

    @Test
    fun `lo que no es un objeto JSON con un t de texto es un error`() {
        for (json in listOf("", "hola", "{", """{"t":"lleno"""", """{"t":"lleno"} sobra""", """["t","lleno"]""", "\"lleno\"", "null", "{}", """{"t":null}""", """{"t":1}""", """{"t":lleno}""", """{"T":"lleno"}""", """{"t":["lleno"]}""")) {
            assertBad { signal(json) }
            assertBad { control(json) }
        }
        // UTF-8 mal formado.
        assertBad { SignalMessage.decode(byteArrayOf(0x7b, 0x22, 0x74, 0x22, 0x3a, 0x22, 0xff.toByte(), 0x22, 0x7d)) }
        assertBad { ControlMessage.decode(byteArrayOf(0xc3.toByte())) }
    }

    @Test
    fun `un hola mal formado es un error`() {
        fun hello(papel: String = "\"espectador\"", id: String = "\"0123456789abcdef\"", so: String = "\"ios\"", rest: String = "") =
            """{"t":"hola","papel":$papel,"id":$id,"v":1,"so":$so$rest}"""
        assertEquals<SignalMessage?>(viewer, signal(hello()))
        for (json in listOf(
            hello(papel = "\"otro\""),
            hello(papel = "\"Camara\""),
            hello(papel = "1"),
            hello(id = "\"0123456789abcde\""), // 15
            hello(id = "\"0123456789abcdef0\""), // 17
            hello(id = "\"0123456789ABCDEF\""),
            hello(id = "\"0123456789abcdeg\""),
            hello(id = "81985529216486895"),
            hello(so = "7"),
            hello(so = "null"),
            hello(papel = "\"camara\""), // una cámara sin `emitiendo`
            hello(papel = "\"camara\"", rest = ""","emitiendo":"true""""),
            hello(papel = "\"camara\"", rest = ""","emitiendo":1"""),
            hello(papel = "\"camara\"", rest = ""","emitiendo":TRUE"""),
            hello(papel = "\"camara\"", rest = ""","emitiendo":null"""),
            """{"t":"hola","id":"0123456789abcdef","v":1,"so":"ios"}""",
            """{"t":"hola","papel":"espectador","v":1,"so":"ios"}""",
            """{"t":"hola","papel":"espectador","id":"0123456789abcdef","v":1}""",
            """{"t":"hola","papel":"espectador","id":"0123456789abcdef","so":"ios"}""", // sin `v`
            """{"t":"hola","papel":"espectador","id":"0123456789abcdef","v":"1","so":"ios"}""",
            """{"t":"hola","papel":"espectador","id":"0123456789abcdef","v":1.5,"so":"ios"}""",
            """{"t":"hola","papel":"espectador","id":"0123456789abcdef","v":true,"so":"ios"}""",
            """{"t":"hola","papel":"espectador","id":"0123456789abcdef","v":null,"so":"ios"}""",
            """{"t":"hola","papel":"espectador","id":"0123456789abcdef","v":01,"so":"ios"}""",
        )) {
            assertBad { signal(json) }
        }
        // Un sistema que no se conoce no es un error: solo sirve para dar mensajes claros.
        assertEquals<SignalMessage?>(viewer.copy(os = "otro"), signal(hello(so = "\"otro\"")))
    }

    @Test
    fun `un hola de otra versión es versión distinta, traiga lo que traiga`() {
        fun mismatch(v: String): ProtocolError =
            assertFailsWith<ProtocolException> { signal("""{"t":"hola","v":$v,"cosas":"de otra versión"}""") }.error
        assertEquals(ProtocolError.VersionMismatch(2), mismatch("2"))
        assertEquals(ProtocolError.VersionMismatch(0), mismatch("0"))
        assertEquals(ProtocolError.VersionMismatch(-1), mismatch("-1"))
        assertEquals(ProtocolError.VersionMismatch(20), mismatch("2e1"))
        assertEquals(ProtocolError.VersionMismatch(Int.MAX_VALUE), mismatch("1e99"))
        assertEquals(ProtocolError.VersionMismatch(Int.MAX_VALUE), mismatch("1e999"))
        // 1, 1.0 y 1e0 son el mismo número.
        assertEquals<SignalMessage?>(viewer, signal(VIEWER_HELLO.replace("\"v\":1", "\"v\":1.0")))
        assertEquals<SignalMessage?>(viewer, signal(VIEWER_HELLO.replace("\"v\":1", "\"v\":1e0")))
    }

    @Test
    fun `una oferta o una respuesta sin sdp de texto es un error`() {
        for (t in listOf("oferta", "respuesta")) {
            assertBad { signal("""{"t":"$t"}""") }
            assertBad { signal("""{"t":"$t","sdp":null}""") }
            assertBad { signal("""{"t":"$t","sdp":5}""") }
            assertBad { signal("""{"t":"$t","sdp":{"type":"offer"}}""") }
        }
    }

    @Test
    fun `un latido incompleto o con otro tipo es un error, salvo el motivo, que puede faltar`() {
        val json = text(beat)
        assertEquals<ControlMessage?>(beat, control(json))
        assertEquals<ControlMessage?>(beat, control(json.replace("\"motivo\":null,", "")))
        assertEquals<ControlMessage?>(beat.copy(streaming = false, reason = "calor"), control(json.replace("\"emite\":true,\"motivo\":null", "\"emite\":false,\"motivo\":\"calor\"")))
        for (bad in listOf(
            json.replace("\"emite\":true,", ""),
            json.replace("\"noche\":false,", ""),
            json.replace("\"lente\":\"trasera\",", ""),
            json.replace("\"soloSonido\":false,", ""),
            json.replace(",\"calor\":false", ""),
            json.replace("\"emite\":true", "\"emite\":\"true\""),
            json.replace("\"emite\":true", "\"emite\":1"),
            json.replace("\"motivo\":null", "\"motivo\":7"),
            json.replace("\"motivo\":null", "\"motivo\":false"),
            json.replace("\"lente\":\"trasera\"", "\"lente\":null"),
            json.replace("\"calor\":false", "\"calor\":null"),
        )) {
            assertBad { control(bad) }
        }
        assertBad { control("""{"t":"noche"}""") }
        assertBad { control("""{"t":"noche","on":"true"}""") }
        assertBad { control("""{"t":"noche","on":1}""") }
    }

    @Test
    fun `un hola lleva emitiendo si es de una cámara, y solo entonces`() {
        assertFailsWith<IllegalArgumentException> { Hello(Role.CAMERA, "0123456789abcdef") }
        assertFailsWith<IllegalArgumentException> { Hello(Role.VIEWER, "0123456789abcdef", streaming = false) }
        assertFailsWith<IllegalArgumentException> { Hello(Role.VIEWER, "0123456789ABCDEF") }
        assertEquals(Hello.OS_ANDROID, Hello(Role.VIEWER, ProtocolV1.newRunId()).os)
    }

    @Test
    fun `los identificadores al azar tienen la forma del protocolo`() {
        val hex = Regex("[0-9a-f]+")
        val ids = List(100) { ProtocolV1.newRunId() }
        assertEquals(true, ids.all { it.length == 16 && hex.matches(it) })
        assertEquals(100, ids.toSet().size)
        val names = List(100) { ProtocolV1.newInstanceName() }
        assertEquals(true, names.all { it.length == 8 && hex.matches(it) })
    }
}
