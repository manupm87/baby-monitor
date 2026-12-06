package dtl.babymon.core

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

// Mensajes del protocolo (docs/protocolo-apps.md, secciones 7 y 8): objetos JSON en UTF-8 con un
// campo `t` que dice qué son. Al escribirlos, los campos van en el orden de los ejemplos de la
// especificación y sin espacios; al leerlos, el orden y los espacios son libres.

private fun bad(): Nothing = throw ProtocolException(ProtocolError.BadMessage)

private fun encode(type: String, fields: JsonObjectBuilder.() -> Unit = {}): ByteArray =
    buildJsonObject {
        put("t", type)
        fields()
    }.toString().toByteArray(Charsets.UTF_8)

// El papel de un dispositivo. Quien escucha siempre es una cámara.
public enum class Role(internal val wire: String) {
    CAMERA("camara"),
    VIEWER("espectador"),
}

// Mensajes de la conexión TCP, ya cifrada.
public sealed interface SignalMessage {
    // `lleno`: la cámara ya tiene 3 espectadores. Lo manda en lugar de la oferta, y cierra.
    public data object Full : SignalMessage

    // `oferta`: la oferta de WebRTC de la cámara, completa y con los candidatos dentro.
    public data class Offer(val sdp: String) : SignalMessage

    // `respuesta`: la respuesta de WebRTC del espectador, completa y con los candidatos dentro.
    public data class Answer(val sdp: String) : SignalMessage

    public fun encode(): ByteArray = when (this) {
        is Hello -> encode("hola") {
            put("papel", role.wire)
            put("id", id)
            put("v", ProtocolV1.VERSION)
            put("so", os)
            if (streaming != null) put("emitiendo", streaming)
        }
        Full -> encode("lleno")
        is Offer -> encode("oferta") { put("sdp", sdp) }
        is Answer -> encode("respuesta") { put("sdp", sdp) }
    }

    public companion object {
        // El mensaje, o null si su `t` no se conoce (se ignora: lo puede añadir una versión futura).
        // Lanza `BadMessage` si no es JSON o le falta algo, y `VersionMismatch` si es un `hola` de
        // otra versión.
        public fun decode(bytes: ByteArray): SignalMessage? {
            val json = parseJsonObject(bytes)
            return when (json.string("t")) {
                "hola" -> decodeHello(json)
                "lleno" -> Full
                "oferta" -> Offer(json.string("sdp"))
                "respuesta" -> Answer(json.string("sdp"))
                else -> null
            }
        }

        // La versión se mira antes que lo demás: un `hola` de otra versión puede traer otros campos.
        private fun decodeHello(json: JsonObject): Hello {
            val version = json.integer("v")
            if (version != ProtocolV1.VERSION) throw ProtocolException(ProtocolError.VersionMismatch(version))
            val role = Role.entries.firstOrNull { it.wire == json.string("papel") } ?: bad()
            val id = json.string("id")
            if (!Hello.isValidId(id)) bad()
            val streaming = if (role == Role.CAMERA) json.boolean("emitiendo") else null
            return Hello(role, id, json.string("so"), streaming)
        }
    }
}

// `hola`: la presentación de cada lado, el primer mensaje cifrado.
public data class Hello(
    val role: Role,
    // Identificador al azar de esta ejecución de la app: 16 caracteres hex en minúsculas.
    val id: String,
    // Sistema de quien lo manda, para dar mensajes claros: "ios" o "android".
    val os: String = OS_ANDROID,
    // Solo en una cámara, y en ella obligatorio: si está capturando y aceptando espectadores.
    val streaming: Boolean? = null,
) : SignalMessage {
    init {
        require(isValidId(id)) { "id de 16 caracteres hex en minúsculas" }
        require((role == Role.CAMERA) == (streaming != null)) { "`emitiendo` lo lleva la cámara, y solo ella" }
    }

    public companion object {
        public const val OS_ANDROID: String = "android"
        public const val OS_IOS: String = "ios"

        internal fun isValidId(id: String): Boolean = id.length == 16 && id.all { it in "0123456789abcdef" }
    }
}

// Mensajes del canal de datos `control` de WebRTC. No van cifrados con las claves de sesión:
// WebRTC ya cifra el canal.
public sealed interface ControlMessage {
    // `latido`: el estado de la cámara, cada 2 s.
    public data class Beat(
        // Si la cámara está emitiendo.
        val streaming: Boolean,
        // Si no emite, por qué (un identificador corto); null si emite.
        val reason: String?,
        // Si el modo noche está aplicado de verdad en la cámara.
        val night: Boolean,
        // La lente en uso, por ejemplo "trasera" o "delantera".
        val lens: String,
        // Si solo va sonido (por ejemplo, el móvil cámara está bloqueado).
        val audioOnly: Boolean,
        // Si el sistema avisa de temperatura alta y la cámara ha bajado la calidad.
        val hot: Boolean,
    ) : ControlMessage

    // `noche`: un espectador pide poner o quitar el modo noche.
    public data class Night(val on: Boolean) : ControlMessage

    public fun encode(): ByteArray = when (this) {
        is Beat -> encode("latido") {
            put("emite", streaming)
            put("motivo", reason)
            put("noche", night)
            put("lente", lens)
            put("soloSonido", audioOnly)
            put("calor", hot)
        }
        is Night -> encode("noche") { put("on", on) }
    }

    public companion object {
        // El mensaje, o null si su `t` no se conoce. Lanza `BadMessage` si no es JSON o le falta algo.
        public fun decode(bytes: ByteArray): ControlMessage? {
            val json = parseJsonObject(bytes)
            return when (json.string("t")) {
                "latido" -> Beat(
                    streaming = json.boolean("emite"),
                    // La especificación manda `"motivo":null`; un latido sin el campo se lee igual,
                    // para no dar una alarma por una cámara que lo omite.
                    reason = json.stringOrNull("motivo"),
                    night = json.boolean("noche"),
                    lens = json.string("lente"),
                    audioOnly = json.boolean("soloSonido"),
                    hot = json.boolean("calor"),
                )
                "noche" -> Night(json.boolean("on"))
                else -> null
            }
        }
    }
}
