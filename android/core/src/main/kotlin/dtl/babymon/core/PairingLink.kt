package dtl.babymon.core

// La pista de dirección del enlace: la IPv4 local de la cámara y su puerto al enseñar el QR.
public data class AddressHint(val host: String, val port: Int)

// Lo que sale de leer un texto escaneado o pegado.
public sealed interface ParsedLink {
    public data class Ok(val link: PairingLink) : ParsedLink

    // No es un enlace nuestro, o le falta el código.
    public data object Invalid : ParsedLink

    // Es de una versión del protocolo que esta app no entiende: "Actualiza la app en los dos
    // dispositivos".
    public data class NewerVersion(val version: Int) : ParsedLink
}

// El enlace del QR: `<base>#casa=<código>&v=1&en=<IPv4>:<puerto>` (docs/protocolo-apps.md,
// sección 4). Todo lo que importa va en el fragmento, que no se envía a ningún servidor.
public data class PairingLink(val code: String, val hint: AddressHint? = null) {
    init {
        require(PairingCode.isValid(code)) { "código de emparejamiento no válido" }
    }

    // El texto del enlace. La pista solo se escribe si es una que el otro lado aceptaría.
    public fun text(base: String): String {
        val hintText = hint?.let { "${it.host}:${it.port}" }
        val en = if (hintText != null && parseHint(hintText) == hint) "&en=$hintText" else ""
        return "$base#casa=$code&v=${ProtocolV1.VERSION}$en"
    }

    public companion object {
        private val VERSION_PARAM = Regex("[1-9][0-9]{0,8}")
        private const val OCTET = "(?:0|[1-9][0-9]{0,2})"
        private val HINT = Regex("($OCTET(?:\\.$OCTET){3}):([1-9][0-9]{0,4})")

        // Lee el enlace entero, solo su fragmento (con o sin "#") o el código solo, con espacio en
        // blanco alrededor. Nunca de la consulta (`?casa=`): sin "#", el texto entero solo vale como
        // fragmento si no lleva "?" ni "/".
        public fun parse(text: String): ParsedLink {
            val trimmed = text.jsTrim()
            val hashAt = trimmed.indexOf('#')
            if (hashAt < 0 && PairingCode.isValid(trimmed)) return ParsedLink.Ok(PairingLink(trimmed))
            if (hashAt < 0 && ('?' in trimmed || '/' in trimmed)) return ParsedLink.Invalid
            val fragment = if (hashAt >= 0) trimmed.substring(hashAt + 1) else trimmed
            // Parámetros sin decodificar; si uno se repite, vale el primero.
            val params = HashMap<String, String>()
            for (part in fragment.split('&')) {
                val eq = part.indexOf('=')
                if (eq < 0) continue
                params.putIfAbsent(part.substring(0, eq), part.substring(eq + 1))
            }
            // `v`: de 1 a 9 cifras decimales, sin ceros delante (cabe en un Int).
            val v = params["v"] ?: "1"
            if (!VERSION_PARAM.matches(v)) return ParsedLink.Invalid
            if (v.toInt() > ProtocolV1.VERSION) return ParsedLink.NewerVersion(v.toInt())
            val code = params["casa"]
            if (!PairingCode.isValid(code)) return ParsedLink.Invalid
            return ParsedLink.Ok(PairingLink(code!!, parseHint(params["en"])))
        }

        // `<IPv4 de red local>:<puerto 1–65535>`, en decimal y sin ceros delante; cualquier otra cosa
        // es "sin pista", no un enlace malo.
        private fun parseHint(en: String?): AddressHint? {
            val m = en?.let(HINT::matchEntire) ?: return null
            val host = m.groupValues[1]
            val port = m.groupValues[2].toInt()
            if (port > 65_535 || !LanAddress.isPrivate(host)) return null
            return AddressHint(host, port)
        }
    }
}
