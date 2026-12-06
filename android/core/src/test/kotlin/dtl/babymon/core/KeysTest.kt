package dtl.babymon.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class KeysTest {
    @Test
    fun `clave de casa del código de comprobación`() {
        assertEquals(HOUSE_KEY, Keys.houseKey(CODE).toHex())
    }

    @Test
    fun `claves de sesión con los azares 00…1f y 20…3f`() {
        val keys = Keys.sessionKeys(Keys.houseKey(CODE), counting(0x00), counting(0x20))
        assertEquals(C2S, keys.clientToServer.toHex())
        assertEquals(S2C, keys.serverToClient.toHex())
    }

    @Test
    fun `las claves de casa de los vectores`() {
        val vectors = Vectors.list("houseKey")
        assertEquals(3, vectors.size)
        for (v in vectors) assertEquals(v.text("key"), Keys.houseKey(v.text("code")).toHex(), v.text("code"))
    }

    @Test
    fun `las claves de sesión de los vectores`() {
        val vectors = Vectors.list("sessionKeys")
        assertEquals(2, vectors.size)
        for (v in vectors) {
            val keys = Keys.sessionKeys(v.bytes("houseKey"), v.bytes("clientNonce"), v.bytes("serverNonce"))
            assertEquals(v.text("c2s"), keys.clientToServer.toHex())
            assertEquals(v.text("s2c"), keys.serverToClient.toHex())
        }
    }

    @Test
    fun `el azar de quien llama va primero, cambiarlos de sitio da otras claves`() {
        val house = Keys.houseKey(CODE)
        val swapped = Keys.sessionKeys(house, counting(0x20), counting(0x00))
        assertEquals(false, swapped.clientToServer.toHex() == C2S || swapped.clientToServer.toHex() == S2C)
    }

    @Test
    fun `el azar mide 32 bytes y la clave de casa también`() {
        val house = Keys.houseKey(CODE)
        assertFailsWith<IllegalArgumentException> { Keys.sessionKeys(house, ByteArray(31), counting(0)) }
        assertFailsWith<IllegalArgumentException> { Keys.sessionKeys(house, counting(0), ByteArray(33)) }
        assertFailsWith<IllegalArgumentException> { Keys.sessionKeys(ByteArray(16), counting(0), counting(0)) }
    }
}
