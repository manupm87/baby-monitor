package com.dobratechlabs.babymonitor.core

import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChannelSessionTest {
    private val house = HouseKey.random()
    private val hello = Message.Hello(Role.VIEWER, "viewer-1")

    // Joins two sessions: each one's output is the other's input, until neither has anything to say.
    private class Pair(val viewer: ChannelSession, val camera: ChannelSession) {
        val toCamera = ArrayList<Message>()
        val toViewer = ArrayList<Message>()
        var cameraError: ChannelError? = null
        var viewerError: ChannelError? = null

        fun open(viewerFirst: List<Message> = emptyList(), cameraFirst: List<Message> = emptyList()) {
            var forCamera = viewer.preamble + viewerFirst.fold(ByteArray(0)) { acc, m -> acc + viewer.send(m) }
            var forViewer = camera.preamble + cameraFirst.fold(ByteArray(0)) { acc, m -> acc + camera.send(m) }
            while (forCamera.isNotEmpty() || forViewer.isNotEmpty()) {
                val c = camera.receive(forCamera)
                val v = viewer.receive(forViewer)
                toCamera += c.messages
                toViewer += v.messages
                cameraError = cameraError ?: c.error
                viewerError = viewerError ?: v.error
                forViewer = c.output
                forCamera = v.output
            }
        }
    }

    @Test
    fun `messages sent before the other preamble wait and go out in order`() {
        val pair = Pair(ChannelSession(house, Role.VIEWER), ChannelSession(house, Role.CAMERA))
        val beat = Message.Heartbeat(streaming = true, viewers = 1, night = false)
        pair.open(viewerFirst = listOf(hello, Message.Night(true)), cameraFirst = listOf(Message.Hello(Role.CAMERA, "c"), beat))
        assertEquals(listOf(hello, Message.Night(true)), pair.toCamera)
        assertEquals(listOf(Message.Hello(Role.CAMERA, "c"), beat), pair.toViewer)
        assertTrue(pair.viewer.isVerified && pair.camera.isVerified)
        assertNull(pair.cameraError)
    }

    @Test
    fun `another house key doesn't decrypt`() {
        val pair = Pair(ChannelSession(HouseKey.random(), Role.VIEWER), ChannelSession(house, Role.CAMERA))
        pair.open(viewerFirst = listOf(hello))
        assertEquals(ChannelError.BadKey, pair.cameraError)
        assertTrue(pair.toCamera.isEmpty())
        assertFalse(pair.camera.isVerified)
    }

    @Test
    fun `something that isn't this protocol is a mismatch`() {
        val camera = ChannelSession(house, Role.CAMERA)
        assertNull(camera.receive("BMN".utf8()).error)
        assertEquals(ChannelError.ProtocolMismatch, camera.receive("2 HTTP/1.1 200 OK\r\n\r\n".utf8()).error)
    }

    @Test
    fun `our own preamble reflected back is refused`() {
        val viewer = ChannelSession(house, Role.VIEWER)
        assertEquals(ChannelError.ProtocolMismatch, viewer.receive(viewer.preamble).error)
    }

    @Test
    fun `a replayed, reordered or reflected message doesn't decrypt`() {
        val nonceV = ByteArray(16) { 1 }
        val nonceC = ByteArray(16) { 2 }
        val viewer = ChannelSession(house, Role.VIEWER, nonceV)
        viewer.receive(Protocol.MAGIC + nonceC)
        val first = viewer.send(hello)
        val second = viewer.send(Message.Night(true))

        fun camera() = ChannelSession(house, Role.CAMERA, nonceC).also { it.receive(Protocol.MAGIC + nonceV) }
        assertEquals(ChannelError.BadKey, camera().receive(second).error) // out of order
        assertEquals(ChannelError.BadKey, camera().apply { receive(first) }.receive(first).error) // replayed
        // Sent back to the viewer, its own message is in the wrong direction.
        assertEquals(ChannelError.BadKey, ChannelSession(house, Role.VIEWER, nonceV).apply { receive(Protocol.MAGIC + nonceC) }.receive(first).error)
    }

    @Test
    fun `a frame announcing more than 1 MiB closes before its body arrives`() {
        val camera = ChannelSession(house, Role.CAMERA)
        camera.receive(Protocol.MAGIC + ByteArray(16) { 9 })
        val step = camera.receive(byteArrayOf(0x00, 0x10, 0x00, 0x01))
        assertEquals(ChannelError.FrameTooLarge, step.error)
        // Once failed, nothing more is read.
        assertEquals(ChannelError.FrameTooLarge, camera.receive(byteArrayOf(1, 2, 3)).error)
    }

    @Test
    fun `unknown and malformed messages are ignored, the rest is delivered`() {
        val nonceV = ByteArray(16) { 3 }
        val nonceC = ByteArray(16) { 4 }
        val keys = SessionKeys.derive(house, nonceV, nonceC)
        val sealer = SessionCrypto(keys.viewerToCamera, keys.viewerToCamera, 0uL, 0uL)
        val camera = ChannelSession(house, Role.CAMERA, nonceC)
        camera.receive(Protocol.MAGIC + nonceV)
        val bytes = listOf("""{"t":"dance"}""", """{"t":"night"}""", "not json", """{"t":"bye"}""")
            .fold(ByteArray(0)) { acc, text -> acc + FrameCodec.encode(sealer.seal(text.utf8())) }
        val step = camera.receive(bytes)
        assertNull(step.error)
        assertTrue(step.becameVerified)
        assertEquals(listOf<Message>(Message.Bye), step.messages)
    }

    @Test
    fun `frames split or joined arrive whole`() {
        val decoder = FrameDecoder()
        val a = FrameCodec.encode("one".utf8())
        val b = FrameCodec.encode(ByteArray(0))
        val c = FrameCodec.encode("three".utf8())
        val all = a + b + c
        val frames = decoder.push(all.copyOfRange(0, 2)) + decoder.push(all.copyOfRange(2, 9)) + decoder.push(all.copyOfRange(9, all.size))
        assertEquals(listOf("one", "", "three"), frames.map { it.utf8() })
        assertContentEquals(byteArrayOf(0, 0, 0, 3) + "one".utf8(), a)
    }
}
