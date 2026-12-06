package dtl.babymon.core

import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

// Las dos claves de una conexión, una por sentido.
public class SessionKeys(
    // De quien llama a quien escucha.
    public val clientToServer: ByteArray,
    // De quien escucha a quien llama.
    public val serverToClient: ByteArray,
)

// Claves del protocolo (docs/protocolo-apps.md, sección 6), todas de 32 bytes y sacadas con
// HKDF-SHA256, que aquí se escribe sobre HMAC-SHA256 (RFC 5869) porque la plataforma no la trae.
public object Keys {
    private const val KEY_LENGTH = 32
    private val HOUSE_SALT = "dtl-babymon/v1".toByteArray(Charsets.UTF_8)

    // La clave de casa: sale solo del código y no cambia.
    public fun houseKey(code: String): ByteArray = hkdf(code.toByteArray(Charsets.UTF_8), HOUSE_SALT, "house-key")

    // El azar de quien llama siempre va primero en la sal; cada sentido tiene su clave.
    public fun sessionKeys(houseKey: ByteArray, clientNonce: ByteArray, serverNonce: ByteArray): SessionKeys {
        require(houseKey.size == KEY_LENGTH) { "clave de casa de 32 bytes" }
        require(clientNonce.size == ProtocolV1.NONCE_LENGTH && serverNonce.size == ProtocolV1.NONCE_LENGTH) { "azar de 32 bytes" }
        val salt = clientNonce + serverNonce
        return SessionKeys(hkdf(houseKey, salt, "c2s"), hkdf(houseKey, salt, "s2c"))
    }

    // HKDF-SHA256 con salida de 32 bytes: como cabe en un bloque, basta una vuelta de la expansión.
    private fun hkdf(material: ByteArray, salt: ByteArray, info: String): ByteArray {
        val prk = hmac(salt, material)
        return hmac(prk, info.toByteArray(Charsets.UTF_8) + 0x01)
    }

    private fun hmac(key: ByteArray, data: ByteArray): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key, "HmacSHA256"))
        return mac.doFinal(data)
    }
}
