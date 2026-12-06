package dtl.babymon.core

// Qué direcciones son de la red de casa (docs/protocolo-apps.md, sección 9). Es `src/lan.ts`
// traducido función a función, con el mismo comportamiento.
// Privadas: IPv4 10/8, 172.16/12, 192.168/16, 169.254/16 y 127/8; IPv6 fe80::/10, fc00::/7 y ::1;
// y los nombres mDNS acabados en ".local". Todo lo demás no: IPv6 global, IPv4 pública, CGNAT
// (100.64/10) y la cadena vacía.
public object LanAddress {
    private val MDNS_NAME = Regex("[a-z0-9-]+(\\.[a-z0-9-]+)*\\.local")
    private val IPV6_GROUP = Regex("[0-9a-f]{1,4}")

    public fun isPrivate(address: String): Boolean {
        val a = address.jsTrim().lowercase()
        if (a.isEmpty()) return false
        if (a.endsWith(".local")) return MDNS_NAME.matches(a)
        val v4 = ipv4(a)
        if (v4 != null) {
            val x = v4[0]
            val y = v4[1]
            return x == 10 || x == 127 || (x == 172 && y in 16..31) || (x == 192 && y == 168) || (x == 169 && y == 254)
        }
        val v6 = ipv6Of(a) ?: return false
        val first = v6[0]
        if ((first and 0xffc0) == 0xfe80) return true // fe80::/10
        if ((first and 0xfe00) == 0xfc00) return true // fc00::/7
        return v6.subList(0, 7).all { it == 0 } && v6[7] == 1 // ::1
    }

    // Dos IPv6 en la misma /64 (los primeros 64 bits iguales): el mismo enlace, la misma red de casa.
    public fun sameLink(a: String, b: String): Boolean {
        val x = ipv6Of(a) ?: return false
        val y = ipv6Of(b) ?: return false
        return (0 until 4).all { x[it] == y[it] }
    }

    // Los 4 números de una IPv4, o null si no lo es. De 1 a 3 cifras cada uno, leídas en decimal.
    private fun ipv4(addr: String): List<Int>? {
        val parts = addr.split('.')
        if (parts.size != 4) return null
        val bytes = parts.map { p -> if (p.length in 1..3 && p.all(::isAsciiDigit)) p.toInt() else -1 }
        return if (bytes.all { it in 0..255 }) bytes else null
    }

    // Las 8 piezas de 16 bits de una IPv6, o null si no lo es. Sin la zona (%en0) ni corchetes.
    private fun ipv6(addr: String): List<Int>? {
        val halves = addr.split("::")
        if (halves.size > 2) return null
        fun groups(s: String) = if (s.isEmpty()) emptyList() else s.split(':')
        val head = groups(halves[0])
        val tail = if (halves.size == 2) groups(halves[1]) else emptyList()
        if (!(head + tail).all(IPV6_GROUP::matches)) return null
        val missing = 8 - head.size - tail.size
        if (if (halves.size == 2) missing < 1 else missing != 0) return null
        return head.map { it.toInt(16) } + List(missing) { 0 } + tail.map { it.toInt(16) }
    }

    private fun ipv6Of(addr: String): List<Int>? = ipv6(withoutZone(withoutBrackets(addr.jsTrim().lowercase())))

    // Como `replace(/^\[(.*)\]$/, '$1')`: solo si los corchetes abrazan una sola línea.
    private fun withoutBrackets(s: String): String {
        if (s.length < 2 || s.first() != '[' || s.last() != ']') return s
        val inner = s.substring(1, s.length - 1)
        return if (inner.none(::isJsLineTerminator)) inner else s
    }

    // Como `replace(/%.*$/, '')`: desde el primer "%" tras el que no queda ningún final de línea.
    private fun withoutZone(s: String): String {
        val lastBreak = s.indexOfLast(::isJsLineTerminator)
        val percent = s.indexOf('%', startIndex = lastBreak + 1)
        return if (percent < 0) s else s.substring(0, percent)
    }
}
