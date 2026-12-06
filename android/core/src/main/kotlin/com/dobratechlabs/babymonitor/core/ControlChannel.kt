package com.dobratechlabs.babymonitor.core

import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.Executor
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ThreadFactory
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

private fun daemon(name: String) = ThreadFactory { task -> Thread(task, name).apply { isDaemon = true } }

// One thread for every deadline and for closing sockets: it never does anything that waits.
private val timer = Executors.newSingleThreadScheduledExecutor(daemon("babymonitor-timer"))

/**
 * Encrypted control channel between a camera and a viewer, over a TCP connection on the Wi-Fi
 * (`docs/protocol.md`, "Control channel"). [ChannelSession] does the protocol; this class does the socket,
 * the deadline and the threads.
 *
 * Threads: each channel reads on a thread of its own and writes on another, so it can be used from Android's
 * main thread. Events go through the [Executor] it's given, which must run them one at a time, in order,
 * and later (never inside the call to `execute`): the main thread's, or a single-thread executor.
 * [Events.onClose] arrives once, and nothing after it.
 */
public class ControlChannel private constructor(
    private val session: ChannelSession,
    private val executor: Executor,
    private val timeoutMs: Long,
    private val open: () -> Socket,
    /** The other side's address, if known. */
    public val remoteHost: String?,
) {
    public interface Events {
        /** The other side's preamble has arrived; queued messages have gone out. */
        public fun onReady(channel: ControlChannel) {}

        public fun onMessage(channel: ControlChannel, message: Message) {}

        /** Closed: [error] says why if it was the protocol, a deadline or the network; null if closed on purpose. */
        public fun onClose(channel: ControlChannel, error: ChannelError?) {}
    }

    public companion object {
        private const val CONNECT_TIMEOUT_MS = 10_000
        private const val BYE_GRACE_MS = 1_000L

        /**
         * Whether [connect] may dial this host: only a numeric address on the local network (or loopback, which
         * never leaves the device). Never a name: resolving it would mean asking outside.
         */
        public fun canDial(host: String): Boolean = numericAddress(host) != null

        /** A channel to a camera. Nothing happens until [start]. */
        public fun connect(
            host: String,
            port: Int,
            house: HouseKey,
            role: Role,
            executor: Executor,
            timeoutMs: Long = Protocol.CHANNEL_TIMEOUT_MS,
            nonce: ByteArray? = null,
        ): ControlChannel {
            val address = requireNotNull(numericAddress(host)) { "only numeric local addresses" }
            require(port in 1..65_535) { "port 1–65535" }
            return ControlChannel(ChannelSession(house, role, nonce), executor, timeoutMs, {
                Socket().apply { connect(InetSocketAddress(address, port), CONNECT_TIMEOUT_MS) }
            }, host)
        }

        internal fun accepted(socket: Socket, house: HouseKey, executor: Executor, timeoutMs: Long): ControlChannel =
            ControlChannel(ChannelSession(house, Role.CAMERA), executor, timeoutMs, { socket }, socket.inetAddress.hostAddress)

        private fun numericAddress(host: String): InetAddress? {
            val literal = host.trim().removeSurrounding("[", "]")
            if (literal.endsWith(".local", ignoreCase = true)) return null
            if (!LocalNetwork.isLocal(literal) && !LocalNetwork.isLoopback(literal)) return null
            return try {
                // An IPv4 is built from its numbers; text with ":" is never looked up as a name.
                LocalNetwork.ipv4(literal)?.let { InetAddress.getByAddress(it.map(Int::toByte).toByteArray()) }
                    ?: InetAddress.getByName(literal)
            } catch (e: IOException) {
                null
            }
        }
    }

    public val role: Role get() = session.role

    // Guards the session and the order of what's written: frames go out in the order of their counters.
    private val lock = Any()
    private val closed = AtomicBoolean(false)
    private val dispatchLock = Any()
    private var closeDispatched = false
    private val started = AtomicBoolean(false)
    private val writer: ExecutorService = Executors.newSingleThreadExecutor(daemon("babymonitor-write"))
    private var events: Events? = null

    @Volatile private var socket: Socket? = null
    @Volatile private var deadline: ScheduledFuture<*>? = null

    public val isClosed: Boolean get() = closed.get()

    /** Opens the connection (or takes the accepted one) and starts the preamble. Only once. */
    public fun start(events: Events) {
        check(started.compareAndSet(false, true)) { "already started" }
        this.events = events
        deadline = timer.schedule({ finish(ChannelError.Timeout) }, timeoutMs, TimeUnit.MILLISECONDS)
        daemon("babymonitor-read").newThread(::run).start()
    }

    /** Sends a message; before the other side's preamble it waits in a queue. Does nothing once closed. */
    public fun send(message: Message) {
        synchronized(lock) {
            if (closed.get()) return
            write(session.send(message))
        }
    }

    /**
     * Closes the channel. With [sayingBye], it first sends `bye` (if the channel is ready). From then on
     * nothing else goes out or comes in, and the socket is cut at most 1 s later even if the bye hasn't left.
     */
    public fun close(sayingBye: Boolean = false) {
        synchronized(lock) {
            if (closed.get()) return
            if (sayingBye && session.isReady) write(session.send(Message.Bye))
        }
        finish(null)
    }

    private fun run() {
        try {
            val s = open()
            socket = s
            if (closed.get()) {
                closeSocket()
                return
            }
            s.tcpNoDelay = true
            s.keepAlive = true
            synchronized(lock) { write(session.preamble) }
            val input = s.getInputStream()
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(buffer)
                if (n < 0) break
                val step = synchronized(lock) {
                    if (closed.get()) return
                    session.receive(buffer.copyOf(n)).also { write(it.output) }
                }
                if (step.becameVerified) deadline?.cancel(false)
                if (step.becameReady) dispatch { it.onReady(this) }
                for (message in step.messages) dispatch { it.onMessage(this, message) }
                if (step.error != null) {
                    finish(step.error)
                    return
                }
            }
            finish(null)
        } catch (e: IOException) {
            finish(ChannelError.Network(e.message ?: e.javaClass.simpleName))
        } catch (e: RuntimeException) {
            // Whatever it is, the connection must not stay open with nobody reading it.
            finish(ChannelError.Network(e.toString()))
        }
    }

    // Called with `lock` held, so frames leave in the order they were sealed.
    private fun write(bytes: ByteArray) {
        if (bytes.isEmpty()) return
        try {
            writer.execute {
                try {
                    socket?.getOutputStream()?.apply {
                        write(bytes)
                        flush()
                    }
                } catch (e: IOException) {
                    finish(ChannelError.Network(e.message ?: "write failed"))
                }
            }
        } catch (e: RejectedExecutionException) {
            // Already closed.
        }
    }

    // Events already read are delivered before `onClose`, and nothing after it.
    private fun dispatch(event: (Events) -> Unit) {
        val events = events ?: return
        synchronized(dispatchLock) {
            if (closeDispatched) return
            try {
                executor.execute { event(events) }
            } catch (e: RejectedExecutionException) {
                // Whoever was listening is gone.
            }
        }
    }

    private fun finish(error: ChannelError?) {
        if (!closed.compareAndSet(false, true)) return
        deadline?.cancel(false)
        // What's already queued (a bye) leaves before the socket closes; if the other side doesn't read and the
        // writer is stuck, the timer cuts it a moment later.
        try {
            writer.execute(::closeSocket)
        } catch (e: RejectedExecutionException) {
            // Can't happen: it only closes once.
        }
        writer.shutdown()
        timer.schedule(::closeSocket, BYE_GRACE_MS, TimeUnit.MILLISECONDS)
        val events = events ?: return
        synchronized(dispatchLock) {
            closeDispatched = true
            try {
                executor.execute { events.onClose(this, error) }
            } catch (e: RejectedExecutionException) {
                // Whoever was listening is gone.
            }
        }
    }

    private fun closeSocket() {
        try {
            socket?.close()
        } catch (e: IOException) {
            // Already closed.
        }
    }
}

/**
 * The camera listening: accepts TCP connections from the local network and hands each one over through
 * [onChannel] not yet started; the receiver calls [ControlChannel.start] with its events. Advertising the
 * port over Bonjour (Android's `NsdManager`) is up to the app.
 */
public class CameraListener(
    private val house: HouseKey,
    private val executor: Executor,
    private val onChannel: (ControlChannel) -> Unit,
    private val timeoutMs: Long = Protocol.CHANNEL_TIMEOUT_MS,
) {
    @Volatile private var server: ServerSocket? = null

    /** The port it's listening on, or null. */
    public val port: Int? get() = server?.takeUnless { it.isClosed }?.localPort

    /** Starts listening, on any free port unless one is given, and returns the port to advertise. */
    public fun start(port: Int = 0): Int {
        check(server == null) { "already listening" }
        val socket = ServerSocket().apply {
            reuseAddress = true
            bind(InetSocketAddress(port))
        }
        server = socket
        daemon("babymonitor-listen").newThread { acceptLoop(socket) }.start()
        return socket.localPort
    }

    /** Stops listening. The channels already handed over stay open: their owner closes them. */
    public fun stop() {
        val socket = server ?: return
        server = null
        try {
            socket.close()
        } catch (e: IOException) {
            // Already closed.
        }
    }

    private fun acceptLoop(socket: ServerSocket) {
        while (true) {
            val client = try {
                socket.accept()
            } catch (e: IOException) {
                return // stopped listening
            }
            val remote = client.inetAddress.hostAddress
            if (server !== socket || remote == null || !(LocalNetwork.isLocal(remote) || LocalNetwork.isLoopback(remote))) {
                try {
                    client.close()
                } catch (e: IOException) {
                    // Already closed.
                }
                continue
            }
            val channel = ControlChannel.accepted(client, house, executor, timeoutMs)
            try {
                executor.execute { onChannel(channel) }
            } catch (e: RejectedExecutionException) {
                client.close()
            }
        }
    }
}
