package com.dobratechlabs.babymonitor.core

import java.util.Base64
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

public enum class Role(public val wire: String) {
    CAMERA("camera"),
    VIEWER("viewer"),
}

/** What can play on the camera. [id] is the wire identifier; the names shown on screen live in the app. */
public enum class Lullaby(public val id: String) {
    BRAHMS("brahms"),
    TWINKLE("twinkle"),
    MOONLIGHT("moonlight"),
    NOISE("noise"),
    ;

    public companion object {
        /** The lullaby with this identifier, or null if this version doesn't know it. */
        public fun of(id: String?): Lullaby? = entries.firstOrNull { it.id == id }
    }
}

/**
 * Why the camera sends no sound or no picture. [code] is the wire value in the heartbeat's `cause`
 * (`docs/protocol.md`); each viewer shows it in its own language.
 */
public enum class CameraIssue(public val code: String) {
    /** The camera app is in the background or the phone is locked. */
    BACKGROUND("background"),

    /** Another app is using the camera. */
    CAMERA_IN_USE("camera-in-use"),

    /** The camera app shares the screen with another app. */
    SPLIT_VIEW("split-view"),

    /** The phone is too hot to use the camera. */
    OVERHEATED("overheated"),

    /** Another interruption. */
    CAMERA_INTERRUPTED("camera-interrupted"),

    /** The app isn't allowed to use the camera. */
    CAMERA_DENIED("camera-denied"),

    /** The device has no camera. */
    NO_CAMERA("no-camera"),

    /** The camera couldn't be opened. */
    CAMERA_UNAVAILABLE("camera-unavailable"),

    /** The camera failed while running; it's being reopened. */
    CAMERA_FAILED("camera-failed"),

    /** A call or another app has the microphone. */
    MICROPHONE_INTERRUPTED("microphone-interrupted"),
    ;

    public companion object {
        /** The issue with this code, or null if this version doesn't know it. */
        public fun of(code: String?): CameraIssue? = entries.firstOrNull { it.code == code }
    }
}

/**
 * How hot the camera phone is. [code] is the wire value in the heartbeat's `thermal` (`docs/protocol.md`,
 * "Camera telemetry").
 */
public enum class ThermalState(public val code: String) {
    /** Normal. */
    NOMINAL("nominal"),

    /** Slightly warm: nothing to do. */
    FAIR("fair"),

    /** Hot: the phone is slowing down. */
    SERIOUS("serious"),

    /** Very hot: the camera may stop any moment. */
    CRITICAL("critical"),
    ;

    /** Hot enough to warn the parent. */
    public val isHot: Boolean get() = this == SERIOUS || this == CRITICAL

    public companion object {
        /** The state with this code, or null if this version doesn't know it. */
        public fun of(code: String?): ThermalState? = entries.firstOrNull { it.code == code }
    }
}

/** A text that is a message of a known type but is missing a field or has one of the wrong type. */
public class MalformedMessageException : Exception("malformed message")

/**
 * Control channel messages (`docs/protocol.md`, "Content"): UTF-8 JSON with the type in `t`. They are written
 * in canonical form (keys sorted, no whitespace, slashes not escaped) and read from any valid JSON.
 */
public sealed interface Message {
    /** Each side introduces itself on connecting. [id] is the same on every connection. */
    public data class Hello(val role: Role, val id: String, val version: Int = Protocol.VERSION) : Message

    /** The camera's WebRTC offer, after the viewer's `hello`. */
    public data class Offer(val sdp: String) : Message

    /** The viewer's WebRTC answer. */
    public data class Answer(val sdp: String) : Message

    /** An ICE candidate: [sdp] is the `candidate:…` line, [mid] and [line] say which media section. */
    public data class Candidate(val sdp: String, val mid: String?, val line: Int) : Message

    /** The camera's status, every 2 s and on every change. */
    public data class Heartbeat(
        /** Sound is coming through. */
        val streaming: Boolean,
        /** Video is coming through as well (false while the camera app can't use the camera). */
        val video: Boolean = true,
        val viewers: Int,
        /** Night mode as actually applied, not as requested. */
        val night: Boolean,
        /**
         * Why it isn't streaming, or why there's no video: human text in the camera's language. A fallback
         * for viewers that don't know [cause].
         */
        val reason: String? = null,
        /**
         * The same explanation as a stable code ([CameraIssue.code]), for the viewer to show in its own
         * language. It may be a code this version doesn't know: then show [reason].
         */
        val cause: String? = null,
        /** What's playing on the camera ([Lullaby.id]), if anything. */
        val lullaby: String? = null,
        /** The camera's battery level, 0–100; null if unknown. */
        val battery: Int? = null,
        /** The camera is plugged in (charging or full); null if unknown. */
        val charging: Boolean? = null,
        /**
         * How hot the camera is ([ThermalState.code]); null if unknown. It may be a code this version doesn't
         * know: then it's unknown too ([thermalState] is null).
         */
        val thermal: String? = null,
    ) : Message {
        init {
            require(battery == null || battery in 0..100) { "battery out of range: $battery" }
        }

        /** [cause] as a known issue, or null if missing or unknown to this version. */
        val issue: CameraIssue? get() = CameraIssue.of(cause)

        /** [thermal] as a known state, or null if missing or unknown to this version. */
        val thermalState: ThermalState? get() = ThermalState.of(thermal)

        /** The camera's battery is low (≤ [LOW_BATTERY]) and it isn't plugged in. An unknown level never is. */
        val batteryLow: Boolean get() = isDraining(LOW_BATTERY)

        /** The camera's battery is about to run out (≤ [CRITICAL_BATTERY]) and it isn't plugged in. */
        val batteryCritical: Boolean get() = isDraining(CRITICAL_BATTERY)

        /** The camera is too hot ([ThermalState.SERIOUS] or [ThermalState.CRITICAL]). */
        val overheating: Boolean get() = thermalState?.isHot ?: false

        /** The camera phone needs the parent: low battery without a charger, or too hot. */
        val needsAttention: Boolean get() = batteryLow || overheating

        private fun isDraining(level: Int): Boolean = battery != null && battery <= level && charging != true

        public companion object {
            /** At or below this battery level, without a charger, the viewer warns. */
            public const val LOW_BATTERY: Int = 20

            /** At or below this one it also notifies, even in the background. */
            public const val CRITICAL_BATTERY: Int = 10
        }
    }

    /** The viewer asks for night mode on or off; the latest request wins. */
    public data class Night(val on: Boolean) : Message

    /** The viewer asks the camera to play a lullaby ([Lullaby.id]), or to stop with null. */
    public data class SetLullaby(val id: String?) : Message

    /** Without [jpeg], the viewer asks for a small photo; the camera replies with one. */
    public class Photo(jpeg: ByteArray?) : Message {
        private val bytes = jpeg?.copyOf()
        public val jpeg: ByteArray? get() = bytes?.copyOf()

        override fun equals(other: Any?): Boolean = other is Photo && other.bytes.contentEquals(bytes)

        override fun hashCode(): Int = bytes?.contentHashCode() ?: 0

        override fun toString(): String = "Photo(${bytes?.size ?: "request"})"
    }

    /** Leaving on purpose. */
    public data object Bye : Message

    /** A type this version doesn't know: ignored, so that a newer version can add messages. */
    public data class Unknown(val type: String) : Message

    public fun encode(): ByteArray {
        val fields = sortedMapOf<String, Any>()
        fun put(key: String, value: Any?) {
            if (value != null) fields[key] = value
        }
        when (this) {
            is Hello -> {
                put("t", "hello")
                put("role", role.wire)
                put("id", id)
                put("v", version)
            }
            is Offer -> {
                put("t", "offer")
                put("sdp", sdp)
            }
            is Answer -> {
                put("t", "answer")
                put("sdp", sdp)
            }
            is Candidate -> {
                put("t", "candidate")
                put("sdp", sdp)
                put("mid", mid)
                put("line", line)
            }
            is Heartbeat -> {
                put("t", "heartbeat")
                put("streaming", streaming)
                put("video", video)
                put("viewers", viewers)
                put("night", night)
                put("reason", reason)
                put("cause", cause)
                put("lullaby", lullaby)
                put("battery", battery)
                put("charging", charging)
                put("thermal", thermal)
            }
            is Night -> {
                put("t", "night")
                put("on", on)
            }
            is SetLullaby -> {
                put("t", "lullaby")
                put("id", id)
            }
            is Photo -> {
                put("t", "photo")
                put("jpg", jpeg?.let { Base64.getEncoder().encodeToString(it) })
            }
            Bye -> put("t", "bye")
            is Unknown -> put("t", type)
        }
        return canonicalJson(fields).toByteArray(Charsets.UTF_8)
    }

    public companion object {
        /**
         * Reads a message. An unknown `t` gives [Unknown]. Throws [MalformedMessageException] if it isn't a JSON
         * object with a string `t`, or a required field is missing, or a field has the wrong type. Optional
         * fields may be missing or `null`.
         */
        public fun decode(bytes: ByteArray): Message {
            val o = parseObject(bytes)
            return when (val type = o.string("t")) {
                "hello" -> Hello(
                    role = Role.entries.firstOrNull { it.wire == o.string("role") } ?: malformed(),
                    id = o.string("id"),
                    version = o.int("v"),
                )
                "offer" -> Offer(o.string("sdp"))
                "answer" -> Answer(o.string("sdp"))
                "candidate" -> Candidate(sdp = o.string("sdp"), mid = o.optionalString("mid"), line = o.int("line"))
                "heartbeat" -> Heartbeat(
                    streaming = o.bool("streaming"),
                    video = if (o.isAbsent("video")) true else o.bool("video"),
                    viewers = o.int("viewers"),
                    night = o.bool("night"),
                    reason = o.optionalString("reason"),
                    cause = o.optionalString("cause"),
                    lullaby = o.optionalString("lullaby"),
                    battery = o.optionalInt("battery")?.also { if (it !in 0..100) malformed() },
                    charging = o.optionalBool("charging"),
                    thermal = o.optionalString("thermal"),
                )
                "night" -> Night(o.bool("on"))
                "lullaby" -> SetLullaby(o.optionalString("id"))
                "photo" -> Photo(o.optionalString("jpg")?.let(::decodeBase64))
                "bye" -> Bye
                else -> Unknown(type)
            }
        }
    }
}

private fun malformed(): Nothing = throw MalformedMessageException()

private val JSON_NUMBER = Regex("-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?(?:[eE][+-]?[0-9]+)?")
private val BASE64 = Regex("(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?")

private fun parseObject(bytes: ByteArray): JsonObject {
    val text = try {
        Charsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(bytes)).toString()
    } catch (e: java.nio.charset.CharacterCodingException) {
        malformed()
    }
    val element = try {
        Json.parseToJsonElement(text)
    } catch (e: SerializationException) {
        malformed()
    } catch (e: IllegalArgumentException) {
        malformed()
    }
    return element as? JsonObject ?: malformed()
}

private fun JsonObject.isAbsent(key: String): Boolean = this[key] == null || this[key] is JsonNull

private fun JsonObject.string(key: String): String =
    (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: malformed()

private fun JsonObject.optionalString(key: String): String? = if (isAbsent(key)) null else string(key)

private fun JsonObject.optionalBool(key: String): Boolean? = if (isAbsent(key)) null else bool(key)

private fun JsonObject.optionalInt(key: String): Int? = if (isAbsent(key)) null else int(key)

private fun JsonObject.bool(key: String): Boolean {
    val value = this[key] as? JsonPrimitive ?: malformed()
    if (value.isString) malformed()
    return when (value.content) {
        "true" -> true
        "false" -> false
        else -> malformed()
    }
}

/** A JSON number with an integer value that fits in 32 bits (`1`, `1.0` and `1e0` are the same). */
private fun JsonObject.int(key: String): Int {
    val value: JsonElement = this[key] ?: malformed()
    if (value !is JsonPrimitive || value.isString || !JSON_NUMBER.matches(value.content)) malformed()
    val number = value.content.toDouble()
    if (number != Math.rint(number) || number < Int.MIN_VALUE || number > Int.MAX_VALUE) malformed()
    return number.toInt()
}

private fun decodeBase64(text: String): ByteArray {
    if (!BASE64.matches(text)) malformed()
    return Base64.getDecoder().decode(text)
}

/** Canonical JSON for a flat object of strings, booleans and integers: sorted keys, no whitespace. */
private fun canonicalJson(fields: Map<String, Any>): String {
    val out = StringBuilder("{")
    for ((i, entry) in fields.entries.withIndex()) {
        if (i > 0) out.append(',')
        out.appendQuoted(entry.key).append(':')
        when (val value = entry.value) {
            is String -> out.appendQuoted(value)
            is Boolean, is Int -> out.append(value.toString())
            else -> error("unsupported JSON value: $value")
        }
    }
    return out.append('}').toString()
}

private fun StringBuilder.appendQuoted(text: String): StringBuilder {
    append('"')
    for (c in text) {
        when (c) {
            '"' -> append("\\\"")
            '\\' -> append("\\\\")
            '\n' -> append("\\n")
            '\r' -> append("\\r")
            '\t' -> append("\\t")
            '\b' -> append("\\b")
            '\u000C' -> append("\\f")
            else -> if (c < ' ') append("\\u%04x".format(c.code)) else append(c)
        }
    }
    return append('"')
}
