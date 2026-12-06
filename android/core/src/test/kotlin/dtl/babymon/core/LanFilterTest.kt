package dtl.babymon.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

// El resto de tests/lan.test.ts: candidatos, `filterSdp` y `remoteVerdict`, con las mismas
// entradas y los mismos resultados.
class LanFilterTest {
    private fun cand(addr: String, typ: String, extra: String = "") =
        "candidate:842163049 1 udp 1677729535 $addr 54321 typ $typ$extra generation 0 ufrag abcd network-cost 999"

    @Test
    fun `candidato host con dirección privada, sí, con o sin prefijo`() {
        assertTrue(LanFilter.isLanCandidate(cand("192.168.1.20", "host")))
        assertTrue(LanFilter.isLanCandidate("a=${cand("192.168.1.20", "host")}"))
        assertTrue(LanFilter.isLanCandidate(cand("192.168.1.20", "host").removePrefix("candidate:")))
        assertTrue(LanFilter.isLanCandidate(cand("abc.local", "host")))
        assertTrue(LanFilter.isLanCandidate(cand("fd12::1", "host")))
        assertTrue(LanFilter.isLanCandidate("a=${cand("10.0.0.2", "host")}\r"))
        assertTrue(LanFilter.isLanCandidate("candidate:1 1 tcp 1518280447 192.168.1.20 9 typ host tcptype active generation 0"))
    }

    @Test
    fun `candidato host con dirección pública, no`() {
        assertFalse(LanFilter.isLanCandidate(cand("2a02:1234::1", "host")))
        assertFalse(LanFilter.isLanCandidate(cand("83.40.1.2", "host")))
        assertFalse(LanFilter.isLanCandidate(cand("100.64.0.1", "host")))
    }

    @Test
    fun `srflx, relay y prflx se rechazan aunque la dirección sea privada`() {
        for (typ in listOf("srflx", "relay", "prflx")) {
            assertFalse(LanFilter.isLanCandidate(cand("192.168.1.20", typ, " raddr 0.0.0.0 rport 0")), typ)
        }
    }

    @Test
    fun `líneas que no son candidatos, no`() {
        assertFalse(LanFilter.isLanCandidate(""))
        assertFalse(LanFilter.isLanCandidate("a=end-of-candidates"))
        assertFalse(LanFilter.isLanCandidate("candidate:1 1 udp 2 192.168.1.20 9 host")) // sin "typ"
        assertFalse(LanFilter.isLanCandidate("candidate:1 1 udp 2 192.168.1.20"))
    }

    @Test
    fun `los campos se cuentan como en la referencia`() {
        // Un espacio tras "candidate:" deja un primer campo vacío y descoloca los demás.
        assertFalse(LanFilter.isLanCandidate("candidate: 1 1 udp 2 192.168.1.20 9 typ host"))
        assertFalse(LanFilter.isLanCandidate("a= ${cand("192.168.1.20", "host")}"))
        // Varios espacios seguidos, o un tabulador, separan igual que uno.
        assertTrue(LanFilter.isLanCandidate("candidate:1 1  udp\t2 192.168.1.20 9 typ host"))
    }

    private val sdp = listOf(
        "v=0",
        "o=- 4611731400430051336 2 IN IP4 127.0.0.1",
        "s=-",
        "t=0 0",
        "a=group:BUNDLE 0 1",
        "m=audio 54321 UDP/TLS/RTP/SAVPF 111",
        "c=IN IP6 2a02:1234:5678::1",
        "a=rtcp:9 IN IP4 0.0.0.0",
        "a=${cand("192.168.1.20", "host")}",
        "a=${cand("2a02:1234:5678::1", "host")}",
        "a=${cand("83.40.1.2", "srflx", " raddr 192.168.1.20 rport 54321")}",
        "a=${cand("abc.local", "host")}",
        "a=ice-ufrag:abcd",
        "a=fingerprint:sha-256 AA:BB",
        "m=video 54321 UDP/TLS/RTP/SAVPF 96",
        "c=IN IP4 83.40.1.2",
        "a=rtcp:54321 IN IP4 83.40.1.2",
        "a=${cand("10.0.0.5", "host")}",
        "a=${cand("10.0.0.5", "relay", " raddr 10.0.0.5 rport 1")}",
        "c=IN IP4 192.168.1.20",
        "a=end-of-candidates",
        "",
    )

    @Test
    fun `filterSdp quita los candidatos que no son de la red local y las direcciones públicas`() {
        val expected = listOf(
            "v=0",
            "o=- 4611731400430051336 2 IN IP4 127.0.0.1",
            "s=-",
            "t=0 0",
            "a=group:BUNDLE 0 1",
            "m=audio 54321 UDP/TLS/RTP/SAVPF 111",
            "c=IN IP4 0.0.0.0",
            "a=rtcp:9 IN IP4 0.0.0.0",
            "a=${cand("192.168.1.20", "host")}",
            "a=${cand("abc.local", "host")}",
            "a=ice-ufrag:abcd",
            "a=fingerprint:sha-256 AA:BB",
            "m=video 54321 UDP/TLS/RTP/SAVPF 96",
            "c=IN IP4 0.0.0.0",
            "a=rtcp:54321 IN IP4 0.0.0.0",
            "a=${cand("10.0.0.5", "host")}",
            "c=IN IP4 192.168.1.20",
            "a=end-of-candidates",
            "",
        )
        assertEquals(expected.joinToString("\r\n"), LanFilter.filterSdp(sdp.joinToString("\r\n")))
    }

    @Test
    fun `filterSdp conserva los finales de línea y no toca un SDP ya limpio`() {
        val clean = listOf("v=0", "c=IN IP4 0.0.0.0", "c=IN IP6 ::", "a=${cand("192.168.1.20", "host")}", "a=mid:0").joinToString("\n")
        assertEquals(clean, LanFilter.filterSdp(clean))
        assertEquals(clean + "\n", LanFilter.filterSdp(clean + "\n"))
        val mixed = "v=0\r\na=${cand("8.8.8.8", "host")}\na=mid:0\r\n"
        assertEquals("v=0\r\na=mid:0\r\n", LanFilter.filterSdp(mixed))
        assertEquals("", LanFilter.filterSdp(""))
    }

    @Test
    fun `filterSdp solo cambia las líneas c= y a=rtcp bien formadas`() {
        // Una IPv6 pública también se cambia por el marcador de IPv4, como en la referencia.
        assertEquals("a=rtcp:9 IN IP4 0.0.0.0\r\n", LanFilter.filterSdp("a=rtcp:9 IN IP6 2a02::1\r\n"))
        // Lo que no tiene la forma exacta queda como está.
        for (line in listOf("c=IN IP4 83.40.1.2 extra", "c=IN IP5 83.40.1.2", "a=rtcp: IN IP4 83.40.1.2", " c=IN IP4 83.40.1.2", "a=rtcp:9 IN IP4 ")) {
            assertEquals("$line\r\n", LanFilter.filterSdp("$line\r\n"), line)
        }
        // Sin final de línea en la última.
        assertEquals("v=0\nc=IN IP4 0.0.0.0", LanFilter.filterSdp("v=0\nc=IN IP4 8.8.8.8"))
    }

    @Test
    fun `remoteVerdict, se juzga por la dirección del otro lado`() {
        val g1 = "2a02:1234:5678:9abc::1"
        assertEquals(RouteVerdict.LOCAL, LanFilter.remoteVerdict(g1, "abc.local")) // la propia IPv6 global con un .local al otro lado
        assertEquals(RouteVerdict.LOCAL, LanFilter.remoteVerdict(g1, "2a02:1234:5678:9abc::2")) // misma /64
        assertEquals(RouteVerdict.OUTSIDE, LanFilter.remoteVerdict(g1, "2a02:1234:5678:ffff::2"))
        assertEquals(RouteVerdict.LOCAL, LanFilter.remoteVerdict(g1, "192.168.1.30"))
        assertEquals(RouteVerdict.OUTSIDE, LanFilter.remoteVerdict("192.168.1.20", "83.40.1.2"))
        assertEquals(RouteVerdict.OUTSIDE, LanFilter.remoteVerdict(null, "83.40.1.2"))
        assertEquals(RouteVerdict.OUTSIDE, LanFilter.remoteVerdict(null, "2a02:1234:5678:9abc::2")) // sin la local no se puede ver el enlace
        assertEquals(RouteVerdict.UNKNOWN, LanFilter.remoteVerdict(g1, null))
        assertEquals(RouteVerdict.UNKNOWN, LanFilter.remoteVerdict("83.40.1.2", null)) // la local sola nunca decide
    }
}
