package dtl.babymon.core

import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

// Lectura estricta de los mensajes JSON (docs/protocolo-apps.md, sección 7): un texto que no es
// JSON, o un campo obligatorio que falta o viene con otro tipo, es un error y se cierra. Los
// tipos se comprueban a mano: el analizador solo dice si un valor iba entre comillas.

private fun bad(): Nothing = throw ProtocolException(ProtocolError.BadMessage)

private val JSON_NUMBER = Regex("-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?(?:[eE][+-]?[0-9]+)?")

// El objeto JSON de un mensaje. UTF-8 mal formado, JSON roto o algo que no es un objeto: error.
internal fun parseJsonObject(bytes: ByteArray): JsonObject {
    val text = try {
        Charsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(bytes))
            .toString()
    } catch (e: CharacterCodingException) {
        bad()
    }
    val element = try {
        Json.parseToJsonElement(text)
    } catch (e: SerializationException) {
        bad()
    }
    return element as? JsonObject ?: bad()
}

private fun JsonElement?.asString(): String = (this as? JsonPrimitive)?.takeIf { it.isString }?.content ?: bad()

internal fun JsonObject.string(name: String): String = this[name].asString()

// Un texto, o null si el campo vale `null` o no viene.
internal fun JsonObject.stringOrNull(name: String): String? {
    val value = this[name]
    return if (value == null || value is JsonNull) null else value.asString()
}

internal fun JsonObject.boolean(name: String): Boolean {
    val value = this[name] as? JsonPrimitive ?: bad()
    if (value.isString) bad()
    return when (value.content) {
        "true" -> true
        "false" -> false
        else -> bad()
    }
}

// Un número JSON que vale un entero (1, 1.0 y 1e0 son el mismo). Lo que no cabe en un Int se queda
// en el extremo: solo se usa para decir qué versión habla el otro lado.
internal fun JsonObject.integer(name: String): Int {
    val value = this[name] as? JsonPrimitive ?: bad()
    if (value.isString || !JSON_NUMBER.matches(value.content)) bad()
    val number = value.content.toDouble()
    if (number.isNaN() || number != Math.rint(number)) bad()
    return number.coerceIn(Int.MIN_VALUE.toDouble(), Int.MAX_VALUE.toDouble()).toInt()
}
