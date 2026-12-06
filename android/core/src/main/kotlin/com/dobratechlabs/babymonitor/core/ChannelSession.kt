package com.dobratechlabs.babymonitor.core

import java.io.ByteArrayOutputStream
import java.security.SecureRandom

/**
 * One side of a control channel without the network (`docs/protocol.md`, "Control channel"): bytes in,
 * bytes out. On opening, each side sends [preamble] (`BMN1` and 16 random bytes); once the other side's
 * arrives, both derive the session keys and everything after is encrypted. Messages sent before that wait
 * in a queue and go out, in order, in the [Step] that completes the preamble.
 *
 * An authentic message that can't be read (malformed, or of an unknown type) is ignored: the other side may
 * be a newer version. Not thread-safe: use it from one thread, or under a lock.
 */
public class ChannelSession(
    private val house: HouseKey,
    public val role: Role,
    /** The random bytes of the preamble; null to draw them from the system's generator. Tests fix them. */
    nonce: ByteArray? = null,
) {
    /** What came of delivering some bytes. If [error] isn't null the channel must close (after sending [output]). */
    public class Step internal constructor(
        /** Bytes to send to the other side: the messages that were waiting for the preamble. */
        public val output: ByteArray,
        /** The other side's preamble has just arrived: from now on, messages are encrypted. */
        public val becameReady: Boolean,
        /** The first message that decrypts has just arrived: the other side has the house key. */
        public val becameVerified: Boolean,
        public val messages: List<Message>,
        public val error: ChannelError?,
    )

    private val nonce = nonce?.copyOf() ?: ByteArray(Protocol.NONCE_SIZE).also(SecureRandom()::nextBytes)
    private val pending = ByteArrayOutputStream()
    private val decoder = FrameDecoder()
    private val outbox = ArrayList<Message>()
    private var crypto: SessionCrypto? = null
    private var failed: ChannelError? = null

    init {
        require(this.nonce.size == Protocol.NONCE_SIZE) { "16-byte nonce" }
    }

    /** What this side sends first. */
    public val preamble: ByteArray get() = Protocol.MAGIC + nonce

    /** The other side's preamble has arrived. */
    public val isReady: Boolean get() = crypto != null

    /** A message from the other side has decrypted. */
    public var isVerified: Boolean = false
        private set

    /** The bytes to send for [message] now, or nothing if it has to wait for the other side's preamble. */
    public fun send(message: Message): ByteArray {
        if (failed != null) return ByteArray(0)
        val crypto = crypto
        if (crypto == null) {
            outbox.add(message)
            return ByteArray(0)
        }
        return FrameCodec.encode(crypto.seal(message.encode()))
    }

    /** Delivers bytes from the network, in order and split any way. */
    public fun receive(bytes: ByteArray): Step {
        val output = ByteArrayOutputStream()
        val messages = ArrayList<Message>()
        val wasReady = isReady
        val wasVerified = isVerified
        if (failed == null) {
            try {
                var data = bytes
                if (crypto == null) data = takePreamble(data, output)
                if (crypto != null && data.isNotEmpty()) {
                    for (frame in decoder.push(data)) {
                        val plaintext = crypto!!.open(frame)
                        isVerified = true
                        val message = try {
                            Message.decode(plaintext)
                        } catch (e: MalformedMessageException) {
                            continue
                        }
                        if (message !is Message.Unknown) messages.add(message)
                    }
                }
            } catch (e: ChannelException) {
                failed = e.error
            }
        }
        return Step(output.toByteArray(), !wasReady && isReady, !wasVerified && isVerified, messages, failed)
    }

    // Collects the other side's preamble; once complete, derives the keys and flushes the queue. Returns
    // whatever came after the preamble.
    private fun takePreamble(bytes: ByteArray, output: ByteArrayOutputStream): ByteArray {
        val needed = Protocol.MAGIC.size + Protocol.NONCE_SIZE
        pending.write(bytes)
        val all = pending.toByteArray()
        if (all.size < needed) return ByteArray(0)
        if (!all.copyOf(Protocol.MAGIC.size).contentEquals(Protocol.MAGIC)) throw ChannelException(ChannelError.ProtocolMismatch)
        val theirs = all.copyOfRange(Protocol.MAGIC.size, needed)
        // Someone is reflecting our own preamble back.
        if (theirs.contentEquals(nonce)) throw ChannelException(ChannelError.ProtocolMismatch)
        val crypto = SessionCrypto(house, role, nonce, theirs)
        this.crypto = crypto
        pending.reset()
        for (message in outbox) output.write(FrameCodec.encode(crypto.seal(message.encode())))
        outbox.clear()
        return all.copyOfRange(needed, all.size)
    }
}
