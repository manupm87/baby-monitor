package com.dobratechlabs.babymonitor.core

import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/**
 * The shared protocol vectors (docs/protocol-vectors.json), written by the reference implementation in
 * scripts/protocol and checked by the iOS kit too: what passes here talks to the iPhone app.
 */
internal object Vectors {
    val root: JsonObject =
        Json.parseToJsonElement(File(System.getProperty("babymonitor.vectors")).readText()).jsonObject

    fun obj(name: String): JsonObject = root.getValue(name).jsonObject

    fun objects(name: String, from: JsonObject = root): List<JsonObject> = from.getValue(name).jsonArray.map { it.jsonObject }

    fun strings(name: String, from: JsonObject = root): List<String> = from.getValue(name).jsonArray.map { it.jsonPrimitive.content }
}

internal fun JsonObject.text(name: String): String = getValue(name).jsonPrimitive.content

internal fun JsonObject.bytes(name: String): ByteArray = text(name).hexToBytes()

internal fun String.hexToBytes(): ByteArray {
    require(length % 2 == 0)
    return ByteArray(length / 2) { substring(2 * it, 2 * it + 2).toInt(16).toByte() }
}

internal fun String.utf8(): ByteArray = toByteArray(Charsets.UTF_8)

internal fun ByteArray.utf8(): String = toString(Charsets.UTF_8)

class VectorTest {
    @Test
    fun `constants match`() {
        val c = Vectors.obj("constants")
        assertEquals(Protocol.VERSION, Vectors.root.getValue("version").jsonPrimitive.int)
        assertEquals(Protocol.SERVICE_TYPE, c.text("serviceType"))
        assertContentEquals(Protocol.MAGIC, c.bytes("magic"))
        assertEquals(Protocol.NONCE_SIZE, c.getValue("nonceSize").jsonPrimitive.int)
        assertEquals(Protocol.MAX_FRAME, c.getValue("maxFrame").jsonPrimitive.int)
        assertEquals("${PairingLink.SCHEME}://${PairingLink.HOST}#", c.text("linkPrefix"))
        assertEquals(Lullaby.entries.map { it.id }, Vectors.strings("lullabies", c))
    }

    @Test
    fun `house keys give their base64url, link and Bonjour name`() {
        for (v in Vectors.objects("houseKeys")) {
            val key = HouseKey.of(v.bytes("key"))!!
            assertEquals(v.text("base64url"), key.base64Url)
            assertEquals(v.text("link"), PairingLink.text(key))
            assertEquals(v.text("serviceName"), key.serviceName)
        }
    }

    @Test
    fun `links read as the vectors say`() {
        val links = Vectors.obj("links")
        for (v in Vectors.objects("valid", links)) {
            assertContentEquals(v.bytes("key"), PairingLink.key(v.text("text"))?.data, v.text("text"))
        }
        for (text in Vectors.strings("invalid", links)) assertNull(PairingLink.key(text), text)
    }

    @Test
    fun `session keys`() {
        for (v in Vectors.objects("sessionKeys")) {
            val keys = SessionKeys.derive(HouseKey.of(v.bytes("houseKey"))!!, v.bytes("viewerNonce"), v.bytes("cameraNonce"))
            assertEquals(v.text("cameraToViewer"), keys.cameraToViewer.toHex())
            assertEquals(v.text("viewerToCamera"), keys.viewerToCamera.toHex())
        }
    }

    @Test
    fun `sealed frames, byte for byte, and back`() {
        for (v in Vectors.objects("sealed")) {
            val counter = v.text("counter").toULong()
            val sealed = SessionCrypto(v.bytes("key"), v.bytes("key"), counter, counter).seal(v.text("plaintext").utf8())
            assertEquals(v.text("sealed"), sealed.toHex())
            assertEquals(v.text("frame"), FrameCodec.encode(sealed).toHex())
            val opener = SessionCrypto(v.bytes("key"), v.bytes("key"), counter, counter)
            assertEquals(v.text("plaintext"), opener.open(v.bytes("sealed")).utf8())
        }
    }

    // Both sides of a whole connection: what each sends, byte for byte, and what each reads from the other,
    // also one byte at a time.
    @Test
    fun `a whole connection from both sides`() {
        val h = Vectors.obj("handshake")
        val house = HouseKey.of(h.bytes("houseKey"))!!
        val viewer = ChannelSession(house, Role.VIEWER, h.bytes("viewerNonce"))
        val camera = ChannelSession(house, Role.CAMERA, h.bytes("cameraNonce"))
        val viewerSends = Vectors.strings("viewerSends", h).map { Message.decode(it.utf8()) }
        val cameraSends = Vectors.strings("cameraSends", h).map { Message.decode(it.utf8()) }

        assertEquals(h.text("viewerToCamera"), sent(viewer, viewerSends, h.bytes("cameraNonce")).toHex())
        assertEquals(h.text("cameraToViewer"), sent(camera, cameraSends, h.bytes("viewerNonce")).toHex())

        for (oneByteAtATime in listOf(false, true)) {
            assertEquals(viewerSends, read(ChannelSession(house, Role.CAMERA, h.bytes("cameraNonce")), h.bytes("viewerToCamera"), oneByteAtATime))
            assertEquals(cameraSends, read(ChannelSession(house, Role.VIEWER, h.bytes("viewerNonce")), h.bytes("cameraToViewer"), oneByteAtATime))
        }
    }

    // Everything a side sends: its preamble, then its messages (queued until the other side's preamble).
    private fun sent(session: ChannelSession, messages: List<Message>, otherNonce: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        out.write(session.preamble)
        for (m in messages.take(1)) out.write(session.send(m))
        out.write(session.receive(Protocol.MAGIC + otherNonce).output)
        for (m in messages.drop(1)) out.write(session.send(m))
        return out.toByteArray()
    }

    private fun read(session: ChannelSession, bytes: ByteArray, oneByteAtATime: Boolean): List<Message> {
        val chunks = if (oneByteAtATime) bytes.map { byteArrayOf(it) } else listOf(bytes)
        return chunks.flatMap { chunk -> session.receive(chunk).also { assertNull(it.error) }.messages }
    }

    @Test
    fun `every message is written back exactly`() {
        for (text in Vectors.strings("messages")) assertEquals(text, Message.decode(text.utf8()).encode().utf8())
    }

    @Test
    fun `other texts read as the vectors say`() {
        for (v in Vectors.objects("readings")) {
            val result = try {
                when (val message = Message.decode(v.text("text").utf8())) {
                    is Message.Unknown -> "ignored"
                    else -> message.encode().utf8()
                }
            } catch (e: MalformedMessageException) {
                "malformed"
            }
            assertEquals(v.text("reads"), result, v.text("text"))
        }
    }

    @Test
    fun `local addresses and candidates`() {
        val addresses = Vectors.obj("localAddresses")
        for (a in Vectors.strings("local", addresses)) assertEquals(true, LocalNetwork.isLocal(a), a)
        for (a in Vectors.strings("notLocal", addresses)) assertEquals(false, LocalNetwork.isLocal(a), a)
        for (c in Vectors.objects("candidates")) {
            assertEquals(c.getValue("allowed").jsonPrimitive.boolean, LocalNetwork.isAllowedCandidate(c.text("sdp")), c.text("sdp"))
        }
    }
}
