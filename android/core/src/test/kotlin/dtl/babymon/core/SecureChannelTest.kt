package dtl.babymon.core

import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class SecureChannelTest {
    private val c2s = C2S.hexToBytes()
    private val s2c = S2C.hexToBytes()

    private fun assertNotAuthentic(block: () -> Unit) {
        assertEquals(ProtocolError.NotAuthentic, assertFailsWith<ProtocolException> { block() }.error)
    }

    @Test
    fun `el primer hola de quien llama, sellado y en su marco`() {
        val sealed = Sealer(c2s).seal(VIEWER_HELLO.utf8())
        assertEquals(90, sealed.size)
        assertTrue(sealed.toHex().endsWith("c11fa5e23dcf09"))
        val framed = Framing.frame(sealed)
        assertEquals(94, framed.size)
        assertTrue(framed.toHex().startsWith("0000005a9039beda"))
        assertEquals(VIEWER_HELLO, String(Opener(c2s).open(framed.copyOfRange(4, framed.size)), Charsets.UTF_8))
    }

    @Test
    fun `los marcos de los vectores, al cifrar y al abrir`() {
        val vectors = Vectors.list("frames")
        assertEquals(4, vectors.size)
        assertEquals(listOf("0", "1", "2", "4294967296"), vectors.map { it.text("counter") })
        for (v in vectors) {
            val key = v.bytes("key")
            val counter = v.text("counter").toULong()
            val plaintext = v.bytes("plaintext")
            val frame = v.bytes("frame")
            assertEquals(frame.toHex(), Framing.frame(Sealer(key, counter).seal(plaintext)).toHex(), "contador $counter")
            val payload = FrameReader().also { it.append(frame) }.next()!!
            assertContentEquals(plaintext, Opener(key, counter).open(payload), "contador $counter")
        }
    }

    @Test
    fun `cada lado lleva su contador desde 0 y sube de uno en uno`() {
        val sealer = Sealer(c2s)
        val opener = Opener(c2s)
        val sealed = List(3) { sealer.seal("mensaje $it".utf8()) }
        assertEquals(listOf("mensaje 0", "mensaje 1", "mensaje 2"), sealed.map { String(opener.open(it), Charsets.UTF_8) })
        // El mismo texto con otro contador da otros bytes.
        assertTrue(Sealer(c2s).seal("x".utf8()).toHex() != Sealer(c2s, 1uL).seal("x".utf8()).toHex())
    }

    @Test
    fun `abrir dos veces el mismo mensaje, la segunda no es auténtica`() {
        val sealed = Sealer(c2s).seal(VIEWER_HELLO.utf8())
        val opener = Opener(c2s)
        opener.open(sealed)
        assertNotAuthentic { opener.open(sealed) }
    }

    @Test
    fun `abrir el segundo mensaje antes que el primero no es auténtico`() {
        val sealer = Sealer(c2s)
        sealer.seal("primero".utf8())
        val second = sealer.seal("segundo".utf8())
        assertNotAuthentic { Opener(c2s).open(second) }
    }

    @Test
    fun `un mensaje sellado en un sentido no se abre con la clave del otro`() {
        val sealed = Sealer(c2s).seal(VIEWER_HELLO.utf8())
        assertNotAuthentic { Opener(s2c).open(sealed) }
    }

    @Test
    fun `un byte cambiado en cualquier posición no es auténtico`() {
        val sealed = Sealer(c2s).seal(VIEWER_HELLO.utf8())
        for (i in sealed.indices) {
            val tampered = sealed.copyOf()
            tampered[i] = (tampered[i].toInt() xor 0x01).toByte()
            assertNotAuthentic { Opener(c2s).open(tampered) }
        }
    }

    @Test
    fun `una carga recortada o más corta que la etiqueta no es auténtica`() {
        val sealed = Sealer(c2s).seal(VIEWER_HELLO.utf8())
        assertNotAuthentic { Opener(c2s).open(sealed.copyOf(sealed.size - 1)) }
        assertNotAuthentic { Opener(c2s).open(sealed.copyOf(15)) }
        assertNotAuthentic { Opener(c2s).open(ByteArray(0)) }
    }

    @Test
    fun `tras un fallo el contador no avanza`() {
        val sealed = Sealer(c2s).seal(VIEWER_HELLO.utf8())
        val opener = Opener(c2s)
        assertNotAuthentic { opener.open(sealed.copyOf(sealed.size - 1)) }
        assertEquals(VIEWER_HELLO, String(opener.open(sealed), Charsets.UTF_8))
    }

    @Test
    fun `un texto vacío se sella en 16 bytes, solo la etiqueta`() {
        val sealed = Sealer(c2s).seal(ByteArray(0))
        assertEquals(16, sealed.size)
        assertEquals(0, Opener(c2s).open(sealed).size)
    }

    @Test
    fun `el último contador usable es 2^64 − 2`() {
        val last = ULong.MAX_VALUE - 1uL
        val sealer = Sealer(c2s, last)
        val sealed = sealer.seal(VIEWER_HELLO.utf8())
        val opener = Opener(c2s, last)
        assertEquals(VIEWER_HELLO, String(opener.open(sealed), Charsets.UTF_8))
        // El siguiente sería 2^64 − 1: ni se manda ni se descifra.
        assertFailsWith<IllegalStateException> { sealer.seal(VIEWER_HELLO.utf8()) }
        assertFailsWith<IllegalStateException> { opener.open(sealed) }
    }

    @Test
    fun `la clave mide 32 bytes`() {
        assertFailsWith<IllegalArgumentException> { Sealer(ByteArray(16)) }
        assertFailsWith<IllegalArgumentException> { Opener(ByteArray(31)) }
    }
}
