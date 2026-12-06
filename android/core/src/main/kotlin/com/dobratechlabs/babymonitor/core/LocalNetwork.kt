package com.dobratechlabs.babymonitor.core

/** Where the route WebRTC picked goes. */
public enum class RouteVerdict { LOCAL, OUTSIDE, UNKNOWN }

/** "Local network only" (`docs/protocol.md`, "WebRTC"): which addresses count as home, and the SDP rules. */
public object LocalNetwork {
    private val MDNS_NAME = Regex("[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)*\\.local", RegexOption.IGNORE_CASE)
    private val OCTET = Regex("0|[1-9][0-9]{0,2}")
    private val GROUP = Regex("[0-9A-Fa-f]{1,4}")
    private val CONNECTION = Regex("c=IN IP[46] (\\S+)")
    private val RTCP = Regex("(a=rtcp:[0-9]+) IN IP[46] (\\S+)")
    private val PLACEHOLDERS = setOf("0.0.0.0", "::")

    /**
     * Private IPv4 (10/8, 172.16/12, 192.168/16), link-local 169.254/16, IPv6 link-local fe80::/10 and unique
     * local fc00::/7, and `.local` names. An IPv6 zone suffix (`fe80::1%wlan0`) is ignored. Nothing else:
     * not loopback, public, CGNAT, or IPv4 inside IPv6.
     */
    public fun isLocal(host: String): Boolean {
        val address = host.substringBefore('%')
        if (MDNS_NAME.matches(address)) return true
        ipv4(address)?.let { (a, b) ->
            return a == 10 || (a == 172 && b in 16..31) || (a == 192 && b == 168) || (a == 169 && b == 254)
        }
        val v6 = ipv6(address) ?: return false
        return (v6[0] and 0xffc0) == 0xfe80 || (v6[0] and 0xfe00) == 0xfc00
    }

    /** 127/8 or ::1: never leaves the device. Allowed for the TCP channel (tests run on one machine), not for ICE. */
    public fun isLoopback(host: String): Boolean {
        val address = host.removeSurrounding("[", "]").substringBefore('%')
        ipv4(address)?.let { return it[0] == 127 }
        val v6 = ipv6(address) ?: return false
        return v6.subList(0, 7).all { it == 0 } && v6[7] == 1
    }

    /**
     * An ICE candidate is sent or accepted only if it's `host` and its address is local. [sdp] is the
     * `candidate:…` line, with or without a leading `a=`.
     */
    public fun isAllowedCandidate(sdp: String): Boolean {
        val line = sdp.trim().removePrefix("a=")
        if (!line.startsWith("candidate:")) return false
        val fields = line.split(' ')
        return fields.size >= 8 && fields[6] == "typ" && fields[7] == "host" && isLocal(fields[4])
    }

    /**
     * Cleans an SDP before sending it and on receiving it: removes every `a=candidate:` line that isn't
     * allowed, and replaces a non-local address in `c=` and `a=rtcp:` lines with `0.0.0.0`. Everything else
     * stays byte for byte, line endings included.
     */
    public fun filterSdp(sdp: String): String {
        val out = StringBuilder(sdp.length)
        for ((line, end) in lines(sdp)) {
            if (line.startsWith("a=candidate:")) {
                if (isAllowedCandidate(line)) out.append(line).append(end)
                continue
            }
            val connection = CONNECTION.matchEntire(line)
            val rtcp = RTCP.matchEntire(line)
            when {
                connection != null && !keepAddress(connection.groupValues[1]) -> out.append("c=IN IP4 0.0.0.0")
                rtcp != null && !keepAddress(rtcp.groupValues[2]) -> out.append(rtcp.groupValues[1]).append(" IN IP4 0.0.0.0")
                else -> out.append(line)
            }
            out.append(end)
        }
        return out.toString()
    }

    /**
     * The offer without the video orientation extension (CVO, `urn:3gpp:video-orientation`): then the camera
     * rotates each frame before sending it instead of signalling the rotation. The viewer applies this to the
     * offer before answering.
     */
    public fun withoutRotationFlag(sdp: String): String {
        val out = StringBuilder(sdp.length)
        for ((line, end) in lines(sdp)) {
            if (line.startsWith("a=extmap:") && "urn:3gpp:video-orientation" in line) continue
            out.append(line).append(end)
        }
        return out.toString()
    }

    /** The camera accepts the viewer's voice: its audio goes both ways (`sendrecv`). */
    public fun audioIsTwoWay(sdp: String): Boolean {
        val audio = ("\r\n" + sdp).split("\r\nm=").firstOrNull { it.startsWith("audio ") } ?: return false
        return "a=sendrecv" in audio
    }

    /**
     * Does the route WebRTC picked stay at home? Judged by the address of the other side: local, or IPv6 in
     * the same /64 as this side's, is local. Without a visible remote address, it's unknown.
     */
    public fun remoteVerdict(local: String?, remote: String?): RouteVerdict {
        if (remote == null) return RouteVerdict.UNKNOWN
        if (isLocal(remote)) return RouteVerdict.LOCAL
        if (local != null && sameLink(local, remote)) return RouteVerdict.LOCAL
        return RouteVerdict.OUTSIDE
    }

    /** Two IPv6 addresses in the same /64. */
    public fun sameLink(a: String, b: String): Boolean {
        val x = ipv6(a.substringBefore('%')) ?: return false
        val y = ipv6(b.substringBefore('%')) ?: return false
        return (0 until 4).all { x[it] == y[it] }
    }

    private fun keepAddress(address: String): Boolean = address in PLACEHOLDERS || isLocal(address)

    // Each line with its ending (\r\n or \n); the last one may have none.
    private fun lines(sdp: String): List<Pair<String, String>> {
        val result = ArrayList<Pair<String, String>>()
        var start = 0
        while (start < sdp.length) {
            val newline = sdp.indexOf('\n', start)
            val next = if (newline < 0) sdp.length else newline + 1
            val raw = sdp.substring(start, next)
            start = next
            val end = when {
                raw.endsWith("\r\n") -> "\r\n"
                raw.endsWith("\n") -> "\n"
                else -> ""
            }
            result.add(raw.substring(0, raw.length - end.length) to end)
        }
        return result
    }

    // The 4 numbers of a dotted-decimal IPv4 without leading zeros, or null.
    internal fun ipv4(address: String): List<Int>? {
        val parts = address.split('.')
        if (parts.size != 4 || !parts.all(OCTET::matches)) return null
        val bytes = parts.map(String::toInt)
        return if (bytes.all { it <= 255 }) bytes else null
    }

    // The 8 16-bit groups of an IPv6 address, or null.
    private fun ipv6(address: String): List<Int>? {
        val halves = address.split("::")
        if (halves.size > 2) return null
        fun groups(s: String) = if (s.isEmpty()) emptyList() else s.split(':')
        val head = groups(halves[0])
        val tail = if (halves.size == 2) groups(halves[1]) else emptyList()
        if (!(head + tail).all(GROUP::matches)) return null
        val missing = 8 - head.size - tail.size
        if (if (halves.size == 2) missing < 1 else missing != 0) return null
        return head.map { it.toInt(16) } + List(missing) { 0 } + tail.map { it.toInt(16) }
    }
}
