package com.dobratechlabs.babymonitor.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

// The address and candidate rules are pinned by the shared vectors (VectorTest); these are the SDP rules.
class LocalNetworkTest {
    private fun cand(address: String, type: String, extra: String = "") =
        "candidate:842163049 1 udp 1677729535 $address 54321 typ $type$extra generation 0"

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
    fun `filterSdp drops non-local candidates and public addresses`() {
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
            "m=video 54321 UDP/TLS/RTP/SAVPF 96",
            "c=IN IP4 0.0.0.0",
            "a=rtcp:54321 IN IP4 0.0.0.0",
            "a=${cand("10.0.0.5", "host")}",
            "c=IN IP4 192.168.1.20",
            "a=end-of-candidates",
            "",
        )
        assertEquals(expected.joinToString("\r\n"), LocalNetwork.filterSdp(sdp.joinToString("\r\n")))
    }

    @Test
    fun `filterSdp keeps line endings and leaves a clean SDP alone`() {
        val clean = listOf("v=0", "c=IN IP4 0.0.0.0", "c=IN IP6 ::", "a=${cand("192.168.1.20", "host")}", "a=mid:0").joinToString("\n")
        assertEquals(clean, LocalNetwork.filterSdp(clean))
        assertEquals(clean + "\n", LocalNetwork.filterSdp(clean + "\n"))
        assertEquals("v=0\r\na=mid:0\r\n", LocalNetwork.filterSdp("v=0\r\na=${cand("8.8.8.8", "host")}\na=mid:0\r\n"))
        assertEquals("", LocalNetwork.filterSdp(""))
        for (line in listOf("c=IN IP4 83.40.1.2 extra", "c=IN IP5 83.40.1.2", " c=IN IP4 83.40.1.2", "a=rtcp:9 IN IP4 ")) {
            assertEquals("$line\r\n", LocalNetwork.filterSdp("$line\r\n"), line)
        }
    }

    @Test
    fun `the viewer removes the video orientation extension from the offer`() {
        val offer = "v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=extmap:13 urn:3gpp:video-orientation\r\na=extmap:3 http://www.webrtc.org/experiments/rtp-hdrext/abs-send-time\r\n"
        assertEquals(
            "v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=extmap:3 http://www.webrtc.org/experiments/rtp-hdrext/abs-send-time\r\n",
            LocalNetwork.withoutRotationFlag(offer),
        )
    }

    @Test
    fun `talking needs the camera's audio both ways`() {
        assertTrue(LocalNetwork.audioIsTwoWay("v=0\r\nm=audio 9 UDP 111\r\na=sendrecv\r\nm=video 9 UDP 96\r\na=sendonly\r\n"))
        assertFalse(LocalNetwork.audioIsTwoWay("v=0\r\nm=audio 9 UDP 111\r\na=sendonly\r\nm=video 9 UDP 96\r\na=sendrecv\r\n"))
        assertFalse(LocalNetwork.audioIsTwoWay("v=0\r\nm=video 9 UDP 96\r\na=sendrecv\r\n"))
    }

    @Test
    fun `the route is judged by the other side's address`() {
        val g1 = "2a02:1234:5678:9abc::1"
        assertEquals(RouteVerdict.LOCAL, LocalNetwork.remoteVerdict(g1, "abc.local"))
        assertEquals(RouteVerdict.LOCAL, LocalNetwork.remoteVerdict(g1, "2a02:1234:5678:9abc::2"))
        assertEquals(RouteVerdict.OUTSIDE, LocalNetwork.remoteVerdict(g1, "2a02:1234:5678:ffff::2"))
        assertEquals(RouteVerdict.LOCAL, LocalNetwork.remoteVerdict(g1, "192.168.1.30"))
        assertEquals(RouteVerdict.OUTSIDE, LocalNetwork.remoteVerdict("192.168.1.20", "83.40.1.2"))
        assertEquals(RouteVerdict.OUTSIDE, LocalNetwork.remoteVerdict(null, "2a02:1234:5678:9abc::2"))
        assertEquals(RouteVerdict.UNKNOWN, LocalNetwork.remoteVerdict("83.40.1.2", null))
    }

    @Test
    fun `loopback is only for the TCP channel`() {
        assertTrue(LocalNetwork.isLoopback("127.0.0.1"))
        assertTrue(LocalNetwork.isLoopback("::1"))
        assertFalse(LocalNetwork.isLocal("127.0.0.1"))
        assertFalse(LocalNetwork.isAllowedCandidate(cand("127.0.0.1", "host")))
    }
}
