package com.dobratechlabs.babymonitor.core

/** Values of the native app protocol, version 1 (`docs/protocol.md`), shared with the iOS app. */
public object Protocol {
    public const val VERSION: Int = 1

    /** Bonjour / DNS-SD service type. The service name comes from the house key ([HouseKey.serviceName]). */
    public const val SERVICE_TYPE: String = "_babymonitor._tcp"

    /** Random bytes each side sends after [MAGIC] when the connection opens. */
    public const val NONCE_SIZE: Int = 16

    /** Largest encrypted message on the wire, in bytes. */
    public const val MAX_FRAME: Int = 1 shl 20

    /** If no message that decrypts arrives within this time of opening, the connection is closed. */
    public const val CHANNEL_TIMEOUT_MS: Long = 10_000

    /** The camera sends a heartbeat this often. */
    public const val BEAT_INTERVAL_MS: Long = 2_000

    /** The viewer considers the signal lost after this long without a heartbeat. */
    public const val BEAT_TIMEOUT_MS: Long = 8_000

    /** If night mode doesn't match the request after this long, the camera doesn't support it. */
    public const val NIGHT_ANSWER_TIMEOUT_MS: Long = 6_000

    /** A lullaby plays on a loop for at most this long. */
    public const val LULLABY_MAX_MS: Long = 30 * 60_000

    /** Longest side of the small photo a viewer asks for, in pixels. */
    public const val PHOTO_MAX_SIDE: Int = 480

    /** The WebRTC media stream the camera's video and audio go in. */
    public const val MEDIA_STREAM_ID: String = "camera"

    /** "BMN1": the first 4 bytes each side sends. */
    internal val MAGIC: ByteArray = "BMN1".toByteArray(Charsets.US_ASCII)

    internal const val TAG_SIZE: Int = 16
}

/** Why a control channel closed. */
public sealed interface ChannelError {
    /** The other side doesn't speak this protocol (another program, or another preamble version). */
    public data object ProtocolMismatch : ChannelError

    /** A message doesn't decrypt: the other side has a different house key, or the bytes were tampered with. */
    public data object BadKey : ChannelError

    /** No message that decrypts arrived within [Protocol.CHANNEL_TIMEOUT_MS]. */
    public data object Timeout : ChannelError

    /** A frame announced more than [Protocol.MAX_FRAME] bytes. */
    public data object FrameTooLarge : ChannelError

    /** The network failed: refused, unreachable, reset. */
    public data class Network(val message: String) : ChannelError
}

internal class ChannelException(val error: ChannelError) : Exception(error.toString())

private const val HEX = "0123456789abcdef"

internal fun ByteArray.toHex(): String {
    val out = StringBuilder(size * 2)
    for (b in this) out.append(HEX[(b.toInt() shr 4) and 0x0f]).append(HEX[b.toInt() and 0x0f])
    return out.toString()
}
