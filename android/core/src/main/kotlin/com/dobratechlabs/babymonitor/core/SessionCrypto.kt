package com.dobratechlabs.babymonitor.core

import java.security.GeneralSecurityException
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** The two keys of a connection, one per direction (`docs/protocol.md`, "Session keys"). */
public class SessionKeys(public val cameraToViewer: ByteArray, public val viewerToCamera: ByteArray) {
    public companion object {
        /** `HKDF-SHA256(ikm = house key, salt = viewer nonce ‖ camera nonce, info, 32 bytes)` for each direction. */
        public fun derive(house: HouseKey, viewerNonce: ByteArray, cameraNonce: ByteArray): SessionKeys {
            require(viewerNonce.size == Protocol.NONCE_SIZE && cameraNonce.size == Protocol.NONCE_SIZE) { "16-byte nonces" }
            val salt = viewerNonce + cameraNonce
            val prk = hmacSha256(salt, house.data)
            return SessionKeys(expand(prk, "bm1 camera-to-viewer"), expand(prk, "bm1 viewer-to-camera"))
        }

        // HKDF's expand step for a 32-byte output: a single block.
        private fun expand(prk: ByteArray, info: String): ByteArray = hmacSha256(prk, info.toByteArray(Charsets.UTF_8) + 0x01)
    }
}

/**
 * Control channel encryption: AES-256-GCM, one key per direction, no associated data. The 12-byte nonce is
 * 4 zero bytes and an 8-byte big-endian counter that starts at 0 in each direction and is never sent: a
 * message from another connection, from the other direction, replayed or out of order won't decrypt.
 * Not thread-safe.
 */
public class SessionCrypto internal constructor(
    sendKey: ByteArray,
    receiveKey: ByteArray,
    private var sendCounter: ULong,
    private var receiveCounter: ULong,
) {
    private val sendKey = SecretKeySpec(sendKey.copyOf(), "AES")
    private val receiveKey = SecretKeySpec(receiveKey.copyOf(), "AES")

    /** Each side encrypts with the key for its own direction and decrypts with the other one. */
    public constructor(house: HouseKey, role: Role, mine: ByteArray, theirs: ByteArray) : this(
        SessionKeys.derive(
            house,
            viewerNonce = if (role == Role.VIEWER) mine else theirs,
            cameraNonce = if (role == Role.CAMERA) mine else theirs,
        ),
        role,
    )

    private constructor(keys: SessionKeys, role: Role) : this(
        sendKey = if (role == Role.CAMERA) keys.cameraToViewer else keys.viewerToCamera,
        receiveKey = if (role == Role.CAMERA) keys.viewerToCamera else keys.cameraToViewer,
        sendCounter = 0uL,
        receiveCounter = 0uL,
    )

    /** The ciphertext followed by the 16-byte tag. */
    public fun seal(plaintext: ByteArray): ByteArray {
        val sealed = cipher(Cipher.ENCRYPT_MODE, sendKey, sendCounter).doFinal(plaintext)
        sendCounter++
        return sealed
    }

    /** The plaintext, or [ChannelError.BadKey] if it isn't authentic with this key and counter. */
    public fun open(sealed: ByteArray): ByteArray {
        if (sealed.size < Protocol.TAG_SIZE) throw ChannelException(ChannelError.BadKey)
        val plaintext = try {
            cipher(Cipher.DECRYPT_MODE, receiveKey, receiveCounter).doFinal(sealed)
        } catch (e: GeneralSecurityException) {
            throw ChannelException(ChannelError.BadKey)
        }
        receiveCounter++
        return plaintext
    }

    private fun cipher(mode: Int, key: SecretKeySpec, counter: ULong): Cipher {
        // A counter never repeats with the same key: 2^64 messages can't happen, but it's checked anyway.
        check(counter != ULong.MAX_VALUE) { "counter exhausted" }
        val nonce = ByteArray(12)
        for (i in 0 until 8) nonce[4 + i] = (counter shr (8 * (7 - i))).toByte()
        return Cipher.getInstance("AES/GCM/NoPadding").apply { init(mode, key, GCMParameterSpec(128, nonce)) }
    }
}

/** Messages on the wire: a 4-byte big-endian length, then the encrypted message (at most 1 MiB). */
public object FrameCodec {
    public fun encode(payload: ByteArray): ByteArray {
        if (payload.size > Protocol.MAX_FRAME) throw ChannelException(ChannelError.FrameTooLarge)
        val out = ByteArray(4 + payload.size)
        for (i in 0 until 4) out[i] = (payload.size ushr (8 * (3 - i))).toByte()
        payload.copyInto(out, 4)
        return out
    }
}

/**
 * Collects what arrives over TCP and returns complete frames: a frame can arrive split across several
 * reads, or several in one. A length over [Protocol.MAX_FRAME] throws [ChannelError.FrameTooLarge] as soon
 * as the header arrives, without waiting for the body.
 */
public class FrameDecoder {
    private var buffer = ByteArray(0)
    private var start = 0

    public fun push(bytes: ByteArray): List<ByteArray> {
        buffer = buffer.copyOfRange(start, buffer.size) + bytes
        start = 0
        val frames = ArrayList<ByteArray>()
        while (buffer.size - start >= 4) {
            var length = 0L
            for (i in 0 until 4) length = (length shl 8) or (buffer[start + i].toLong() and 0xff)
            if (length > Protocol.MAX_FRAME) throw ChannelException(ChannelError.FrameTooLarge)
            val end = start + 4 + length.toInt()
            if (buffer.size < end) break
            frames.add(buffer.copyOfRange(start + 4, end))
            start = end
        }
        return frames
    }
}
