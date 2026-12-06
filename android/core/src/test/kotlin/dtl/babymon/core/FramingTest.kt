package dtl.babymon.core

import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class FramingTest {
    private fun assertFrameTooLarge(block: () -> Unit) {
        assertEquals(ProtocolError.FrameTooLarge, assertFailsWith<ProtocolException> { block() }.error)
    }

    @Test
    fun `saludo en claro, DTLB, versión 1 y el azar`() {
        assertEquals("44544c4201" + counting(0).toHex(), Framing.clearHello(counting(0)).toHex())
        assertEquals(ProtocolV1.CLEAR_HELLO_LENGTH, Framing.clearHello(counting(0)).size)
        assertFailsWith<IllegalArgumentException> { Framing.clearHello(ByteArray(31)) }
    }

    @Test
    fun `marco con la longitud delante, hasta 65 536 bytes de carga`() {
        assertEquals("000000020708", Framing.frame(byteArrayOf(7, 8)).toHex())
        assertEquals("00000000", Framing.frame(ByteArray(0)).toHex())
        val largest = Framing.frame(ByteArray(65_536))
        assertEquals(65_540, largest.size)
        assertEquals("00010000", largest.copyOf(4).toHex())
        assertFrameTooLarge { Framing.frame(ByteArray(65_537)) }
    }

    // Entrega unos bytes y saca los marcos completos que haya, como texto.
    private fun FrameReader.feed(bytes: ByteArray): List<String> {
        append(bytes)
        return generateSequence { next() }.map { String(it, Charsets.UTF_8) }.toList()
    }

    @Test
    fun `un marco entregado byte a byte sale una sola vez, al llegar el último`() {
        val framed = Framing.frame("hola".utf8())
        val reader = FrameReader()
        for (i in 0 until framed.size - 1) assertTrue(reader.feed(byteArrayOf(framed[i])).isEmpty(), "byte $i")
        assertEquals(listOf("hola"), reader.feed(byteArrayOf(framed.last())))
        assertNull(reader.next())
        assertTrue(reader.feed(ByteArray(0)).isEmpty())
    }

    @Test
    fun `dos marcos y medio en una entrega dan dos, y el tercero sale al llegar el resto`() {
        val a = Framing.frame("uno".utf8())
        val b = Framing.frame(ByteArray(0)) // una carga vacía es válida
        val c = Framing.frame("tres y pico".utf8())
        val reader = FrameReader()
        assertEquals(listOf("uno", ""), reader.feed(a + b + c.copyOf(6)))
        assertEquals(listOf("tres y pico"), reader.feed(c.copyOfRange(6, c.size)))
    }

    @Test
    fun `la carga más grande pasa, y una cabecera de 65 537 falla sin esperar más bytes`() {
        val reader = FrameReader()
        reader.append(Framing.frame(ByteArray(65_536)))
        assertEquals(65_536, reader.next()!!.size)
        reader.append("00010001".hexToBytes())
        assertFrameTooLarge { reader.next() }
        // Después ya no se puede usar.
        reader.append(Framing.frame(ByteArray(1)))
        assertFrameTooLarge { reader.next() }
    }

    @Test
    fun `una longitud con el bit alto es sin signo, no negativa`() {
        assertFrameTooLarge { FrameReader().feed("ffffffff".hexToBytes()) }
        assertFrameTooLarge { FrameReader().feed("80000000".hexToBytes()) }
    }

    @Test
    fun `los marcos anteriores a uno demasiado grande salen antes del fallo`() {
        val reader = FrameReader()
        reader.append(Framing.frame("antes".utf8()) + "00010001".hexToBytes() + ByteArray(10))
        assertContentEquals("antes".utf8(), reader.next())
        assertFrameTooLarge { reader.next() }
    }
}
