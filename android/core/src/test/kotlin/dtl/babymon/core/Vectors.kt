package dtl.babymon.core

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

// Los vectores de prueba del protocolo (docs/protocolo-apps-vectores.json): los escribe la
// implementación de referencia y son los mismos que comprueba la web. Gradle da la ruta.
internal object Vectors {
    private val root: JsonObject =
        Json.parseToJsonElement(File(System.getProperty("babymon.vectors")).readText()).jsonObject

    val version: Int get() = root.getValue("version").jsonPrimitive.content.toInt()
    val handshake: JsonObject get() = root.getValue("handshake").jsonObject

    fun list(name: String): List<JsonObject> = root.getValue(name).jsonArray.map { it.jsonObject }
}

internal fun JsonObject.text(name: String): String = getValue(name).jsonPrimitive.content

internal fun JsonObject.bytes(name: String): ByteArray = text(name).hexToBytes()

internal fun String.hexToBytes(): ByteArray {
    require(length % 2 == 0)
    return ByteArray(length / 2) { substring(2 * it, 2 * it + 2).toInt(16).toByte() }
}

internal fun String.utf8(): ByteArray = toByteArray(Charsets.UTF_8)

// 32 bytes: from, from+1, …
internal fun counting(from: Int): ByteArray = ByteArray(32) { (from + it).toByte() }

// Valores de comprobación del protocolo v1 (sección 12 de la especificación).
internal const val CODE = "abcdefghjkmnpqrstuvw"
internal const val HOUSE_KEY = "9c7a840c21ea123cbde2027ce3cb4db8be0a65257f7a30a1935d7bb7db0abb07"
internal const val C2S = "c5e6d0b2091654678623d7289bc0eeaf3529838b572a417c05ed3fa22b34cffd"
internal const val S2C = "ac14b914632cbd941e6de6f875dd2434301903c5398d644ac4f86a1b4873a2df"
internal const val VIEWER_HELLO = """{"t":"hola","papel":"espectador","id":"0123456789abcdef","v":1,"so":"ios"}"""
