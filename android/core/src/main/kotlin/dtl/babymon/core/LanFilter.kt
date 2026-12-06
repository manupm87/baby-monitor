package dtl.babymon.core

// Por dónde va la ruta que ha elegido WebRTC.
public enum class RouteVerdict { LOCAL, OUTSIDE, UNKNOWN }

// Solo red local: qué candidatos ICE se pueden ofrecer y aceptar, y cómo se limpia un SDP
// (docs/protocolo-apps.md, sección 9). Es el resto de `src/lan.ts`, con el mismo comportamiento.
public object LanFilter {
    // Lo que casa con `\S` en la referencia: cualquier cosa que no sea espacio en blanco.
    private const val NON_SPACE = "[^\\t\\n\\u000B\\f\\r \\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF]"
    private val CONNECTION = Regex("c=IN IP[46] ($NON_SPACE+)")
    private val RTCP = Regex("(a=rtcp:[0-9]+) IN IP[46] ($NON_SPACE+)")

    // Direcciones que son solo un marcador ("sin dirección"): se dejan como están.
    private val PLACEHOLDERS = setOf("0.0.0.0", "::")

    // "candidate:<fundación> <componente> <transporte> <prioridad> <dirección> <puerto> typ <tipo> …",
    // con o sin "a=" delante (o sin "candidate:"). Solo `host` con dirección privada.
    public fun isLanCandidate(candidate: String): Boolean {
        val f = candidate.jsTrim().removePrefix("a=").removePrefix("candidate:").jsSplitWhitespace()
        return f.size >= 8 && f[6] == "typ" && f[7] == "host" && LanAddress.isPrivate(f[4])
    }

    // Quita del SDP todo candidato que no sea de la red local, y cambia por 0.0.0.0 la dirección
    // pública de las líneas c= (y a=rtcp:, que también la lleva). Lo demás queda igual, byte a byte.
    public fun filterSdp(sdp: String): String {
        val out = StringBuilder(sdp.length)
        var start = 0
        while (start < sdp.length) {
            // Cada línea con su final (\r\n o \n); la última puede no tenerlo.
            val newline = sdp.indexOf('\n', start)
            val next = if (newline < 0) sdp.length else newline + 1
            val raw = sdp.substring(start, next)
            start = next
            val end = when {
                raw.endsWith("\r\n") -> "\r\n"
                raw.endsWith("\n") -> "\n"
                else -> ""
            }
            val line = raw.substring(0, raw.length - end.length)
            if (line.startsWith("a=candidate:")) {
                if (isLanCandidate(line)) out.append(raw)
                continue
            }
            val connection = CONNECTION.matchEntire(line)
            if (connection != null && !keepAddress(connection.groupValues[1])) {
                out.append("c=IN IP4 0.0.0.0").append(end)
                continue
            }
            val rtcp = RTCP.matchEntire(line)
            if (rtcp != null && !keepAddress(rtcp.groupValues[2])) {
                out.append(rtcp.groupValues[1]).append(" IN IP4 0.0.0.0").append(end)
                continue
            }
            out.append(raw)
        }
        return out.toString()
    }

    // ¿La ruta va por la red local? Se juzga por la dirección del OTRO lado (`remote`), que es lo
    // que WebRTC ha alcanzado: privada (o ".local"), o en la misma /64 que la local, es local. Sin
    // dirección remota visible no se sabe. La dirección local sola nunca decide.
    public fun remoteVerdict(local: String?, remote: String?): RouteVerdict {
        if (remote == null) return RouteVerdict.UNKNOWN
        if (LanAddress.isPrivate(remote)) return RouteVerdict.LOCAL
        if (local != null && LanAddress.sameLink(local, remote)) return RouteVerdict.LOCAL
        return RouteVerdict.OUTSIDE
    }

    private fun keepAddress(addr: String): Boolean = addr in PLACEHOLDERS || LanAddress.isPrivate(addr)
}
