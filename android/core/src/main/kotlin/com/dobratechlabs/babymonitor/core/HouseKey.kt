package com.dobratechlabs.babymonitor.core

import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * The house key: 32 random bytes the camera creates, carried in the QR code. It names the camera's
 * Bonjour service and encrypts the control channel. Each device keeps it in its own secure storage.
 */
public class HouseKey private constructor(private val bytes: ByteArray) {
    public companion object {
        public const val BYTE_COUNT: Int = 32

        /** The key with these bytes, or null if there aren't exactly 32. */
        public fun of(bytes: ByteArray): HouseKey? = if (bytes.size == BYTE_COUNT) HouseKey(bytes.copyOf()) else null

        public fun random(random: SecureRandom = SecureRandom()): HouseKey =
            HouseKey(ByteArray(BYTE_COUNT).also(random::nextBytes))

        /** The key in unpadded base64url (43 characters), or null. */
        public fun fromBase64Url(text: String): HouseKey? {
            if (text.any { !(it in 'A'..'Z' || it in 'a'..'z' || it in '0'..'9' || it == '-' || it == '_') }) return null
            val decoded = try {
                Base64.getUrlDecoder().decode(text)
            } catch (e: IllegalArgumentException) {
                return null
            }
            return of(decoded)
        }
    }

    public val data: ByteArray get() = bytes.copyOf()

    public val base64Url: String get() = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)

    /**
     * Bonjour service name: `bm-` and the first 8 bytes of `HMAC-SHA256(key, "service")` in lowercase hex.
     * The network sees the name, not the key, and two houses on the same Wi-Fi don't mix.
     */
    public val serviceName: String
        get() = "bm-" + hmacSha256(bytes, "service".toByteArray(Charsets.UTF_8)).copyOf(8).toHex()

    override fun equals(other: Any?): Boolean = other is HouseKey && other.bytes.contentEquals(bytes)

    override fun hashCode(): Int = bytes.contentHashCode()

    override fun toString(): String = "HouseKey(${serviceName})"
}

/** The QR code and share link: `babymonitor://home#<key in base64url>`. The key goes in the fragment. */
public object PairingLink {
    public const val SCHEME: String = "babymonitor"
    public const val HOST: String = "home"

    private val LINK = Regex("([A-Za-z][A-Za-z0-9+.-]*)://([^/?#]*)[^#]*#(.*)", RegexOption.DOT_MATCHES_ALL)

    public fun text(key: HouseKey): String = "$SCHEME://$HOST#${key.base64Url}"

    /**
     * The house key in a scanned or pasted link, or null if it isn't one. Whitespace around it is allowed;
     * the scheme and host are compared without case.
     */
    public fun key(text: String): HouseKey? {
        val match = LINK.matchEntire(text.trim()) ?: return null
        val (scheme, host, fragment) = match.destructured
        if (!scheme.equals(SCHEME, ignoreCase = true) || !host.equals(HOST, ignoreCase = true)) return null
        return HouseKey.fromBase64Url(fragment)
    }
}

internal fun hmacSha256(key: ByteArray, data: ByteArray): ByteArray {
    val mac = Mac.getInstance("HmacSHA256")
    mac.init(SecretKeySpec(key, "HmacSHA256"))
    return mac.doFinal(data)
}
