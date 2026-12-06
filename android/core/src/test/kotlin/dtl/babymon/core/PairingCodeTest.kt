package dtl.babymon.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class PairingCodeTest {
    @Test
    fun `mil códigos, todos válidos y distintos`() {
        val codes = List(1000) { PairingCode.generate() }
        assertTrue(codes.all(PairingCode::isValid))
        assertEquals(1000, codes.toSet().size)
    }

    @Test
    fun `el alfabeto tiene 31 símbolos, sin i, l, o, 0 ni 1`() {
        assertEquals(31, PairingCode.ALPHABET.toSet().size)
        assertTrue("ilo01".none { it in PairingCode.ALPHABET })
    }

    @Test
    fun `isValid rechaza otra longitud, los símbolos que faltan y las mayúsculas`() {
        assertTrue(PairingCode.isValid(CODE))
        assertFalse(PairingCode.isValid(CODE.dropLast(1)))
        assertFalse(PairingCode.isValid(CODE + "a"))
        for (c in "ilo01") assertFalse(PairingCode.isValid(CODE.dropLast(1) + c), "con $c")
        assertFalse(PairingCode.isValid(CODE.uppercase()))
        assertFalse(PairingCode.isValid(""))
        assertFalse(PairingCode.isValid(null))
    }
}
