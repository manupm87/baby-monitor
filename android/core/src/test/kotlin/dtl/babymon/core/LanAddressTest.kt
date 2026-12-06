package dtl.babymon.core

import kotlin.test.Test
import kotlin.test.assertEquals

// La tabla de direcciones y la de `sameLink` de tests/lan.test.ts, fila a fila.
class LanAddressTest {
    @Test
    fun `isPrivate, la tabla de la web`() {
        val table = listOf(
            "10.0.0.1" to true,
            "10.255.255.255" to true,
            "9.255.255.255" to false,
            "11.0.0.1" to false,
            "172.15.0.1" to false,
            "172.16.0.1" to true,
            "172.31.255.255" to true,
            "172.32.0.1" to false,
            "192.168.1.20" to true,
            "192.167.1.20" to false,
            "192.169.1.20" to false,
            "169.254.3.4" to true,
            "169.253.3.4" to false,
            "127.0.0.1" to true,
            "100.64.0.1" to false, // CGNAT: no es la red de casa
            "100.127.255.254" to false,
            "8.8.8.8" to false,
            "0.0.0.0" to false,
            "256.1.1.1" to false,
            "192.168.1" to false,
            "192.168.1.1.1" to false,
            "fe80::1" to true,
            "FE80::abcd:1234" to true,
            "febf::1" to true,
            "fec0::1" to false, // fuera de fe80::/10
            "fe80::1%en0" to true,
            "fc00::1" to true,
            "fd12:3456:789a::1" to true,
            "fe00::1" to false,
            "::1" to true,
            "0:0:0:0:0:0:0:1" to true,
            "::2" to false,
            "::" to false,
            "2a02:1234:5678::1" to false, // IPv6 global
            "2001:db8::1" to false,
            "[fe80::1]" to true,
            "::ffff:192.168.1.1" to false, // IPv4 dentro de IPv6: por prudencia, no
            "abc.local" to true,
            "0b6c8d3e-1234-4c3a-9d2e-1f2a3b4c5d6e.local" to true,
            "ABC.LOCAL" to true,
            ".local" to false,
            "local" to false,
            "example.com" to false,
            "localhost" to false,
            "" to false,
            "fe80::zz" to false,
            "1:2:3:4:5:6:7:8:9" to false,
        )
        for ((address, expected) in table) assertEquals(expected, LanAddress.isPrivate(address), address)
    }

    @Test
    fun `isPrivate, lo que dice la especificación y no está en la tabla`() {
        val table = listOf(
            " 192.168.1.20\n" to true, // se quita el espacio de alrededor
            "192.168.001.020" to true, // ceros delante: se leen en decimal
            "1920.168.1.20" to false,
            "192.168.1.-1" to false,
            "192.168.1.٢" to false, // solo cifras ASCII
            "[fe80::1%en0]" to true,
            "fe80::1%en0\nx" to false,
            "fe80:::1" to false,
            "1::2::3" to false,
            "1:2:3:4:5:6:7::8" to false, // "::" tiene que valer al menos un grupo
            "::1:2:3:4:5:6:7" to false,
            "fe80::12345" to false,
            "a_b.local" to false,
            "a..local" to false,
        )
        for ((address, expected) in table) assertEquals(expected, LanAddress.isPrivate(address), address)
    }

    @Test
    fun `sameLink, la tabla de la web, en los dos sentidos`() {
        val table = listOf(
            Triple("2a02:1234:5678:9abc::1", "2a02:1234:5678:9abc:aaaa:bbbb:cccc:dddd", true),
            Triple("2A02:1234:5678:9ABC::1", "[2a02:1234:5678:9abc::2]", true), // mayúsculas y corchetes
            Triple("2a02:1234:5678:9abc::1%en0", "2a02:1234:5678:9abc:0:0:0:2", true), // zona
            Triple("2a02:1234:5678:0::1", "2a02:1234:5678::2", true), // la misma /64 escrita comprimida
            Triple("2a02:1234:5678:9abc::1", "2a02:1234:5678:9abd::1", false), // solo comparten 48 bits
            Triple("2a02:1234:5678:9abc::1", "2a03:1234:5678:9abc::1", false),
            Triple("192.168.1.20", "192.168.1.30", false), // IPv4: no aplica
            Triple("2a02:1234:5678:9abc::1", "192.168.1.30", false),
            Triple("", "", false),
            Triple("2a02:1234:5678:9abc::1", "", false),
            Triple("abc.local", "abc.local", false),
        )
        for ((a, b, expected) in table) {
            assertEquals(expected, LanAddress.sameLink(a, b), "$a, $b")
            assertEquals(expected, LanAddress.sameLink(b, a), "$b, $a")
        }
    }
}
