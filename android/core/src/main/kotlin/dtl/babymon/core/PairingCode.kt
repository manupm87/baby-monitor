package dtl.babymon.core

import java.security.SecureRandom

// El código de emparejamiento: el secreto que comparten la cámara y sus espectadores
// (docs/protocolo-apps.md, sección 4). 20 caracteres, unos 99 bits de azar.
public object PairingCode {
    public const val LENGTH: Int = 20
    public const val ALPHABET: String = "abcdefghjkmnpqrstuvwxyz23456789" // sin i, l, o, 0, 1

    // El mayor múltiplo de 31 que cabe en un byte (8 × 31 = 248): los bytes de ahí para arriba se
    // descartan, para que `byte % 31` dé cada símbolo con la misma probabilidad.
    private const val BYTE_LIMIT = 256 - (256 % ALPHABET.length)

    public fun generate(random: SecureRandom = SecureRandom()): String {
        val code = StringBuilder(LENGTH)
        val bytes = ByteArray(LENGTH * 2)
        while (code.length < LENGTH) {
            random.nextBytes(bytes)
            for (b in bytes) {
                val byte = b.toInt() and 0xff
                if (byte >= BYTE_LIMIT) continue
                code.append(ALPHABET[byte % ALPHABET.length])
                if (code.length == LENGTH) break
            }
        }
        return code.toString()
    }

    public fun isValid(s: String?): Boolean = s != null && s.length == LENGTH && s.all { it in ALPHABET }
}
