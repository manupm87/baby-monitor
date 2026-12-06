package dtl.babymon.core

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class PairingLinkTest {
    private val base = "https://example.invalid/app"
    private val hint = AddressHint("192.168.1.20", 48612)

    private fun ok(code: String, hint: AddressHint? = null) = ParsedLink.Ok(PairingLink(code, hint))

    @Test
    fun `los enlaces buenos de los vectores dan su código y su pista`() {
        val links = Vectors.list("links")
        assertEquals(14, links.size)
        for (v in links) {
            val expectedHint = v.getValue("hint").takeUnless { it is JsonNull }?.jsonObject
                ?.let { AddressHint(it.text("host"), it.text("port").toInt()) }
            assertEquals(ok(v.text("code"), expectedHint), PairingLink.parse(v.text("text")), v.text("text"))
        }
    }

    @Test
    fun `los enlaces malos de los vectores fallan con su error`() {
        val links = Vectors.list("badLinks")
        assertEquals(13, links.size)
        for (v in links) {
            val expected = when (v.text("error")) {
                "invalid" -> ParsedLink.Invalid
                "newerVersion" -> ParsedLink.NewerVersion(2)
                else -> error("error desconocido en los vectores")
            }
            assertEquals(expected, PairingLink.parse(v.text("text")), v.text("text"))
        }
    }

    @Test
    fun `enlace, fragmento o código solo, versión y pista`() {
        val link = "$base#casa=$CODE&v=1&en=192.168.1.20:48612"
        assertEquals(ok(CODE, hint), PairingLink.parse(" $link\n"))
        assertEquals(ok(CODE), PairingLink.parse(CODE))
        assertEquals(ok(CODE), PairingLink.parse("casa=$CODE"))
        assertEquals(ParsedLink.NewerVersion(2), PairingLink.parse("#casa=$CODE&v=2"))
        assertEquals(ParsedLink.Invalid, PairingLink.parse("$base?casa=$CODE"))
        assertEquals(ok(CODE), PairingLink.parse("#casa=$CODE&en=8.8.8.8:1"))
        // Sin "#", el texto solo vale como fragmento si no parece una dirección (sin "?" ni "/").
        assertEquals(ParsedLink.Invalid, PairingLink.parse("$base?modo=ver&casa=$CODE"))
        assertEquals(ParsedLink.Invalid, PairingLink.parse(base))
        assertEquals(ok(CODE, hint), PairingLink.parse("casa=$CODE&en=192.168.1.20:48612"))
        // `v`: de 1 a 9 cifras decimales.
        assertEquals(ParsedLink.NewerVersion(999_999_999), PairingLink.parse("#casa=$CODE&v=999999999"))
        assertEquals(ParsedLink.Invalid, PairingLink.parse("#casa=$CODE&v=1000000000"))
        assertEquals(ParsedLink.Invalid, PairingLink.parse("#casa=$CODE&v=01"))
    }

    @Test
    fun `si un parámetro se repite vale el primero, y los valores no se decodifican`() {
        val other = "23456789abcdefghjkmn"
        assertEquals(ok(CODE), PairingLink.parse("#casa=$CODE&casa=$other"))
        assertEquals(ParsedLink.NewerVersion(2), PairingLink.parse("#casa=$CODE&v=2&v=1"))
        assertEquals(ParsedLink.Invalid, PairingLink.parse("#casa=${CODE.replace("a", "%61")}"))
        // El fragmento es lo que va tras el primer "#".
        assertEquals(ok(CODE), PairingLink.parse("$base#casa=$CODE&x=#casa=$other"))
    }

    @Test
    fun `la pista es estricta, sin ceros delante, y nunca invalida el enlace`() {
        for (en in listOf("192.168.01.20:48612", "192.168.1.20:048612", "192.168.1.20:", ":48612", "192.168.1.20:48612 &x=1", "256.168.1.20:1", "100.64.0.1:48612", "abc.local:48612", "192.168.1.20:48612:1")) {
            assertEquals(ok(CODE), PairingLink.parse("#casa=$CODE&v=1&en=$en"), en)
        }
        assertEquals(ok(CODE, AddressHint("10.0.0.7", 65_535)), PairingLink.parse("#casa=$CODE&en=10.0.0.7:65535"))
        assertEquals(ok(CODE, AddressHint("169.254.3.4", 1)), PairingLink.parse("#casa=$CODE&en=169.254.3.4:1"))
    }

    @Test
    fun `el espacio en blanco de alrededor es el de la referencia`() {
        // Lo que quita `trim()` de JavaScript, incluido U+FEFF; U+001F no es espacio en blanco.
        assertEquals(ok(CODE), PairingLink.parse("﻿ \t$CODE 　\r\n"))
        assertEquals(ok(CODE), PairingLink.parse("casa=$CODE&v=1﻿"))
        assertEquals(ParsedLink.Invalid, PairingLink.parse("$CODE\u001F"))
        // Solo alrededor: por dentro no se toca.
        assertEquals(ParsedLink.Invalid, PairingLink.parse("#casa= $CODE"))
    }

    @Test
    fun `text escribe el enlace del QR, y parse lo lee igual`() {
        val link = PairingLink(CODE, hint)
        assertEquals("$base#casa=$CODE&v=1&en=192.168.1.20:48612", link.text(base))
        assertEquals(ParsedLink.Ok(link), PairingLink.parse(link.text(base)))
        assertEquals("$base#casa=$CODE&v=1", PairingLink(CODE).text(base))
        // Una pista que el otro lado no aceptaría no se escribe.
        assertEquals("$base#casa=$CODE&v=1", PairingLink(CODE, AddressHint("8.8.8.8", 48612)).text(base))
        assertEquals("$base#casa=$CODE&v=1", PairingLink(CODE, AddressHint("192.168.1.20", 0)).text(base))
    }

    @Test
    fun `no existe un enlace con un código que no vale`() {
        assertFailsWith<IllegalArgumentException> { PairingLink("corto") }
    }
}
