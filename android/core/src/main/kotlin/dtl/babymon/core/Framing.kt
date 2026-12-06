package dtl.babymon.core

// Marcos de la conexión TCP (docs/protocolo-apps.md, sección 5): la longitud de la carga en
// 4 bytes, sin signo y en orden de red, y después la carga.
public object Framing {
    internal const val HEADER_LENGTH = 4

    public fun frame(payload: ByteArray): ByteArray {
        if (payload.size > ProtocolV1.MAX_PAYLOAD) throw ProtocolException(ProtocolError.FrameTooLarge)
        val out = ByteArray(HEADER_LENGTH + payload.size)
        for (i in 0 until HEADER_LENGTH) out[i] = (payload.size ushr (8 * (HEADER_LENGTH - 1 - i))).toByte()
        payload.copyInto(out, HEADER_LENGTH)
        return out
    }

    // Carga del saludo en claro: marca, versión y 32 bytes al azar (37 bytes).
    public fun clearHello(nonce: ByteArray): ByteArray {
        require(nonce.size == ProtocolV1.NONCE_LENGTH) { "azar de 32 bytes" }
        return ProtocolV1.AAD + nonce
    }
}

// Junta lo que va llegando por TCP y devuelve solo marcos completos: un marco puede llegar
// partido en varias lecturas, o varios juntos en una.
public class FrameReader {
    private var buffer = ByteArray(0)
    private var start = 0
    private var failed = false

    // Añade bytes llegados de la red.
    public fun append(bytes: ByteArray) {
        buffer = buffer.copyOfRange(start, buffer.size) + bytes
        start = 0
    }

    // La carga del siguiente marco completo, o null si aún no ha llegado entero. Si el marco
    // anuncia más de 65 536 bytes, lanza al ver su cabecera, sin esperar el cuerpo; los marcos
    // anteriores ya han salido, y después el lector ya no se puede usar.
    public fun next(): ByteArray? {
        if (failed) throw ProtocolException(ProtocolError.FrameTooLarge)
        if (buffer.size - start < Framing.HEADER_LENGTH) return null
        var length = 0L
        for (i in 0 until Framing.HEADER_LENGTH) length = (length shl 8) or (buffer[start + i].toLong() and 0xff)
        if (length > ProtocolV1.MAX_PAYLOAD) {
            failed = true
            buffer = ByteArray(0)
            start = 0
            throw ProtocolException(ProtocolError.FrameTooLarge)
        }
        val end = start + Framing.HEADER_LENGTH + length.toInt()
        if (buffer.size < end) return null
        val payload = buffer.copyOfRange(start + Framing.HEADER_LENGTH, end)
        start = end
        return payload
    }
}
