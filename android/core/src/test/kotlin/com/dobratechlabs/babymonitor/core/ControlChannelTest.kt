package com.dobratechlabs.babymonitor.core

import java.net.ServerSocket
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.test.fail

internal fun await(what: String, seconds: Long = 5, condition: () -> Boolean) {
    val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(seconds)
    while (System.nanoTime() < deadline) {
        if (condition()) return
        Thread.sleep(5)
    }
    fail("didn't get to: $what")
}

// Real sockets on this machine.
class ControlChannelTest {
    private val house = HouseKey.random()
    private val thread = Executors.newSingleThreadExecutor()
    private val listeners = ArrayList<CameraListener>()

    private class Recorder : ControlChannel.Events {
        val messages = CopyOnWriteArrayList<Message>()
        val closes = CopyOnWriteArrayList<ChannelError?>()
        @Volatile var ready = false

        override fun onReady(channel: ControlChannel) { ready = true }
        override fun onMessage(channel: ControlChannel, message: Message) { messages.add(message) }
        override fun onClose(channel: ControlChannel, error: ChannelError?) { closes.add(error) }
    }

    // A camera that greets each viewer and echoes `night` back as a heartbeat.
    private fun camera(key: HouseKey = house, timeoutMs: Long = Protocol.CHANNEL_TIMEOUT_MS): Pair<Int, Recorder> {
        val recorder = Recorder()
        val listener = CameraListener(key, thread, { channel ->
            channel.start(object : ControlChannel.Events by recorder {
                override fun onMessage(channel: ControlChannel, message: Message) {
                    recorder.onMessage(channel, message)
                    if (message is Message.Night) channel.send(Message.Heartbeat(streaming = true, viewers = 1, night = message.on))
                }
            })
            channel.send(Message.Hello(Role.CAMERA, "camera-1"))
        }, timeoutMs)
        listeners.add(listener)
        return listener.start() to recorder
    }

    @AfterTest
    fun cleanUp() {
        listeners.forEach(CameraListener::stop)
        thread.shutdown()
    }

    @Test
    fun `the same house talks both ways`() {
        val (port, camera) = camera()
        val viewer = Recorder()
        val channel = ControlChannel.connect("127.0.0.1", port, house, Role.VIEWER, thread)
        channel.start(viewer)
        channel.send(Message.Hello(Role.VIEWER, "viewer-1"))
        channel.send(Message.Night(true))
        await("the heartbeat comes back") { viewer.messages.any { it is Message.Heartbeat } }
        assertTrue(viewer.ready)
        assertEquals(Message.Hello(Role.CAMERA, "camera-1"), viewer.messages.first())
        assertEquals(listOf(Message.Hello(Role.VIEWER, "viewer-1"), Message.Night(true)), camera.messages.toList())

        channel.close(sayingBye = true)
        await("the camera gets the bye and closes") { camera.messages.lastOrNull() == Message.Bye && camera.closes.isNotEmpty() }
        assertEquals(listOf<ChannelError?>(null), viewer.closes.toList())
    }

    @Test
    fun `another house is refused with a bad key`() {
        val (port, camera) = camera(HouseKey.random())
        val viewer = Recorder()
        val channel = ControlChannel.connect("127.0.0.1", port, house, Role.VIEWER, thread)
        channel.start(viewer)
        channel.send(Message.Hello(Role.VIEWER, "viewer-1"))
        await("both close") { viewer.closes.isNotEmpty() && camera.closes.isNotEmpty() }
        assertEquals(ChannelError.BadKey, viewer.closes.single())
        assertTrue(camera.messages.isEmpty() && viewer.messages.isEmpty())
    }

    @Test
    fun `a side that never sends a message is cut at the deadline`() {
        val (port, camera) = camera(timeoutMs = 300)
        // Connects and stays silent: not even the preamble.
        java.net.Socket("127.0.0.1", port).use {
            await("the camera gives up") { camera.closes.isNotEmpty() }
        }
        assertEquals(ChannelError.Timeout, camera.closes.single())
    }

    @Test
    fun `a server that isn't a camera is a mismatch`() {
        ServerSocket(0).use { server ->
            val viewer = Recorder()
            ControlChannel.connect("127.0.0.1", server.localPort, house, Role.VIEWER, thread).start(viewer)
            server.accept().use { it.getOutputStream().write("SSH-2.0-OpenSSH_9.9\r\n".utf8()) }
            await("closes") { viewer.closes.isNotEmpty() }
            assertEquals(ChannelError.ProtocolMismatch, viewer.closes.single())
        }
    }

    @Test
    fun `nothing that leaves the local network is dialled`() {
        assertTrue(ControlChannel.canDial("192.168.1.20"))
        assertTrue(ControlChannel.canDial("fe80::1%1")) // a zone by number: by name it needs that interface here
        assertTrue(ControlChannel.canDial("127.0.0.1"))
        assertFalse(ControlChannel.canDial("8.8.8.8"))
        assertFalse(ControlChannel.canDial("camera.local"))
        assertFalse(ControlChannel.canDial("example.com"))
    }

    @Test
    fun `nothing is delivered after close`() {
        val (port, _) = camera()
        val viewer = Recorder()
        val channel = ControlChannel.connect("127.0.0.1", port, house, Role.VIEWER, thread)
        channel.start(viewer)
        channel.close()
        channel.send(Message.Night(true))
        channel.close()
        thread.submit {}.get(5, TimeUnit.SECONDS)
        Thread.sleep(100)
        thread.submit {}.get(5, TimeUnit.SECONDS)
        assertEquals(listOf<ChannelError?>(null), viewer.closes.toList())
        assertTrue(viewer.messages.isEmpty())
    }
}
