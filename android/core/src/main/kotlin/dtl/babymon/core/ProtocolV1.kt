package dtl.babymon.core

import java.security.SecureRandom

// Valores del protocolo entre apps, versión 1 (docs/protocolo-apps.md, sección 3).
public object ProtocolV1 {
    public const val VERSION: Int = 1
    public const val SERVICE_TYPE: String = "_dtl-babymon._tcp"
    public const val PORT: Int = 48612
    public const val MAX_PAYLOAD: Int = 65_536
    public const val NONCE_LENGTH: Int = 32
    public const val CLEAR_HELLO_LENGTH: Int = 5 + NONCE_LENGTH
    public const val MAX_VIEWERS: Int = 3

    // Plazos, en milisegundos: el saludo entero; la oferta tras el saludo y la respuesta tras la
    // oferta; cada cuánto manda la cámara un latido y cuánto espera el espectador sin ninguno.
    public const val HANDSHAKE_TIMEOUT_MS: Long = 5_000
    public const val OFFER_TIMEOUT_MS: Long = 10_000
    public const val BEAT_INTERVAL_MS: Long = 2_000
    public const val BEAT_TIMEOUT_MS: Long = 8_000

    // El canal de datos de WebRTC por el que va el estado de la cámara.
    public const val CONTROL_CHANNEL: String = "control"

    // "DTLB": no cambia en ninguna versión.
    internal val MAGIC = byteArrayOf(0x44, 0x54, 0x4C, 0x42)

    // Datos asociados de AES-GCM: la marca y la versión.
    internal val AAD = MAGIC + VERSION.toByte()

    // Identificador al azar de esta ejecución de la app, para el `hola`: 16 caracteres hex.
    public fun newRunId(random: SecureRandom = SecureRandom()): String = randomHex(8, random)

    // Nombre de instancia del anuncio DNS-SD, nuevo en cada arranque: 8 caracteres hex.
    public fun newInstanceName(random: SecureRandom = SecureRandom()): String = randomHex(4, random)

    private fun randomHex(bytes: Int, random: SecureRandom): String = ByteArray(bytes).also(random::nextBytes).toHex()
}

// Por qué se cierra una conexión. Qué se enseña en cada caso: sección 11 de la especificación.
public sealed interface ProtocolError {
    // Un marco anuncia más de 65 536 bytes de carga.
    public data object FrameTooLarge : ProtocolError

    // El saludo en claro no es de este protocolo, o no mide lo que debe. Nada en pantalla.
    public data object BadHello : ProtocolError

    // El otro lado habla otra versión: "Actualiza la app en los dos dispositivos".
    public data class VersionMismatch(val theirs: Int) : ProtocolError

    // Un mensaje cifrado no se descifra: otra casa, o alguien sin el código. Nada en pantalla.
    public data object NotAuthentic : ProtocolError

    // JSON mal formado, un mensaje conocido incompleto o uno que no toca. Nada en pantalla.
    public data object BadMessage : ProtocolError

    // No se ha completado a tiempo.
    public data object Timeout : ProtocolError
}

public class ProtocolException(public val error: ProtocolError) : Exception(error.toString())
