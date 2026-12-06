package dtl.babymon.core

import java.io.IOException
import java.net.BindException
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

// La conexión TCP del protocolo (docs/protocolo-apps.md, secciones 6, 8 y 10), con el saludo
// dentro y sus plazos. Anunciarse y buscar en la wifi (DNS-SD) no está aquí: es de cada sistema.
//
// Hilos: cada conexión lee en un hilo propio y escribe en otro, así que se puede usar desde el
// hilo principal de Android. Los avisos se entregan por el `Executor` que se le da, que tiene
// que ejecutarlos de uno en uno, en orden y más tarde: nunca dentro de la propia llamada a
// `execute` (vale el del hilo principal o uno de un solo hilo).

private fun daemon(name: String) = ThreadFactory { task -> Thread(task, name).apply { isDaemon = true } }

// Un hilo para todos los plazos y para cerrar los sockets: nunca hace nada que espere.
private val timer = Executors.newSingleThreadScheduledExecutor(daemon("babymon-lan-timer"))

// Una conexión TCP con otra app: el saludo se hace solo, y después lleva los mensajes cifrados.
public class LanConnection private constructor(
    private val session: Session,
    private val events: Events,
    private val executor: Executor,
    private val handshakeTimeoutMs: Long,
) {
    // Lo que pasa en una conexión. Tras `onClose` no llega nada más.
    public interface Events {
        // El saludo está completo: el otro lado tiene el código, y este es su `hola`.
        public fun onSecure(connection: LanConnection, peer: Hello) {}

        public fun onMessage(connection: LanConnection, message: SignalMessage) {}

        // La conexión se ha cerrado. `error` dice por qué si ha sido un fallo del protocolo o un
        // plazo; null si la ha cerrado esta app, el otro lado o la red.
        public fun onClose(connection: LanConnection, error: ProtocolError?) {}
    }

    public companion object {
        internal const val CONNECT_TIMEOUT_MS = 5_000
        private const val CLOSE_GRACE_MS = 500L

        // Si se puede llamar a esa dirección: solo una IP escrita en números y de la red local.
        // Nunca un nombre: resolverlo sería preguntar fuera.
        public fun canDial(host: String): Boolean = address(host) != null

        // Llama a una cámara y hace el saludo. Devuelve en seguida; lo que pase llega por `events`.
        public fun connect(host: String, port: Int, houseKey: ByteArray, hello: Hello, events: Events, executor: Executor): LanConnection =
            connect(host, port, houseKey, hello, events, executor, ProtocolV1.HANDSHAKE_TIMEOUT_MS)

        internal fun connect(host: String, port: Int, houseKey: ByteArray, hello: Hello, events: Events, executor: Executor, handshakeTimeoutMs: Long): LanConnection {
            val address = requireNotNull(address(host)) { "solo direcciones IP de la red local" }
            require(port in 1..65_535) { "puerto de 1 a 65 535" }
            val connection = LanConnection(Session(Session.Side.CLIENT, houseKey, hello), events, executor, handshakeTimeoutMs)
            connection.remoteHost = host
            connection.remotePort = port
            daemon("babymon-lan-call").newThread {
                connection.run(Socket()) { it.connect(InetSocketAddress(address, port), CONNECT_TIMEOUT_MS) }
            }.start()
            return connection
        }

        internal fun accepted(socket: Socket, session: Session, events: Events, executor: Executor, handshakeTimeoutMs: Long, onFinished: (LanConnection) -> Unit): LanConnection {
            val connection = LanConnection(session, events, executor, handshakeTimeoutMs)
            connection.remoteHost = socket.inetAddress.hostAddress
            connection.remotePort = socket.port
            connection.onFinished = onFinished
            daemon("babymon-lan-accepted").newThread { connection.run(socket) {} }.start()
            return connection
        }

        // La dirección, sin resolver nada: una IPv4 se monta con sus números y una IPv6 se lee tal
        // cual (un texto con ":" nunca se busca como nombre).
        private fun address(host: String): InetAddress? {
            val literal = host.jsTrim().removeSurrounding("[", "]")
            if (!LanAddress.isPrivate(literal) || literal.endsWith(".local", ignoreCase = true)) return null
            return try {
                if (':' in literal) {
                    InetAddress.getByName(literal)
                } else {
                    InetAddress.getByAddress(literal.split('.').map { it.toInt().toByte() }.toByteArray())
                }
            } catch (e: IOException) {
                null
            }
        }
    }

    // Protege la sesión y el orden de lo que se manda: los marcos salen en el orden de sus contadores.
    private val lock = Any()

    // Protege el orden de los avisos: ninguno después de `onClose`.
    private val dispatchLock = Any()
    private var closeDispatched = false
    private val closed = AtomicBoolean(false)
    private val writer: ExecutorService = Executors.newSingleThreadExecutor(daemon("babymon-lan-write"))

    @Volatile private var socket: Socket? = null
    @Volatile private var handshakeDeadline: ScheduledFuture<*>? = null
    @Volatile private var messageDeadline: ScheduledFuture<*>? = null
    private var onFinished: ((LanConnection) -> Unit)? = null

    // La dirección y el puerto del otro lado. En quien llama, los que se le dieron a `connect`.
    public var remoteHost: String? = null
        private set
    public var remotePort: Int = 0
        private set

    // El saludo está completo.
    public val isSecure: Boolean get() = synchronized(lock) { session.isSecure }

    // El `hola` propio: el que se manda en esta conexión.
    public val localHello: Hello get() = session.hello

    // El `hola` del otro lado, con el saludo completo.
    public val peerHello: Hello? get() = synchronized(lock) { session.peerHello }

    public val isClosed: Boolean get() = closed.get()

    // Manda un mensaje cifrado. Solo con el saludo completo. Si la conexión ya está cerrada, no
    // hace nada.
    public fun send(message: SignalMessage) {
        synchronized(lock) {
            if (closed.get()) return
            write(session.send(message))
        }
    }

    // Si no llega ningún mensaje en este plazo, la conexión se cierra con `Timeout`. Es el plazo
    // de la oferta (en el espectador, tras el saludo) y el de la respuesta (en la cámara, tras
    // mandar la oferta). Se llama desde los avisos de esta conexión.
    public fun expectMessage(timeoutMs: Long = ProtocolV1.OFFER_TIMEOUT_MS) {
        messageDeadline?.cancel(false)
        messageDeadline = timer.schedule({ finish(ProtocolError.Timeout) }, timeoutMs, TimeUnit.MILLISECONDS)
        if (closed.get()) messageDeadline?.cancel(false)
    }

    // Cierra la conexión. Se puede llamar más de una vez.
    public fun close() {
        finish(null)
    }

    // El hilo de lectura: abre la conexión si hace falta, hace el saludo y entrega lo que llega.
    private fun run(s: Socket, open: (Socket) -> Unit) {
        try {
            socket = s
            if (closed.get()) {
                s.close()
                return
            }
            open(s)
            s.tcpNoDelay = true
            // El plazo del saludo cuenta desde que la conexión TCP queda abierta.
            handshakeDeadline = timer.schedule({ finish(ProtocolError.Timeout) }, handshakeTimeoutMs, TimeUnit.MILLISECONDS)
            synchronized(lock) { write(session.start()) }
            val input = s.getInputStream()
            val buffer = ByteArray(16 * 1024)
            while (true) {
                val n = input.read(buffer)
                if (n < 0) break
                var becameSecure = false
                val step = synchronized(lock) {
                    val wasSecure = session.isSecure
                    val step = session.receive(buffer.copyOf(n))
                    write(step.reply)
                    becameSecure = !wasSecure && session.isSecure
                    step
                }
                if (becameSecure) {
                    handshakeDeadline?.cancel(false)
                    val peer = peerHello!!
                    dispatch { events.onSecure(this, peer) }
                }
                for (message in step.messages) {
                    dispatch {
                        // El plazo se da por cumplido al entregar el mensaje, no al leerlo: quien lo
                        // pone lo hace desde un aviso anterior, que puede ir por detrás de la lectura.
                        messageDeadline?.cancel(false)
                        events.onMessage(this, message)
                    }
                }
                if (step.failure != null) {
                    finish(step.failure)
                    return
                }
            }
            finish(null)
        } catch (e: Exception) {
            // Un fallo de la red, o cualquier otro: lo que no puede pasar es que la conexión se
            // quede abierta sin que nadie la lea.
            finish(null)
        }
    }

    // Se llama con `lock` cogido: así lo que se manda sale en el orden en que se cifró.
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
                    finish(null)
                }
            }
        } catch (e: RejectedExecutionException) {
            // Ya cerrada.
        }
    }

    private fun closeSocket() {
        try {
            socket?.close()
        } catch (e: IOException) {
            // Ya estaba cerrado.
        }
    }

    private fun dispatch(event: () -> Unit) {
        synchronized(dispatchLock) {
            if (closeDispatched) return
            try {
                executor.execute(event)
            } catch (e: RejectedExecutionException) {
                // Quien escuchaba los avisos ya no está.
            }
        }
    }

    private fun finish(error: ProtocolError?) {
        if (!closed.compareAndSet(false, true)) return
        handshakeDeadline?.cancel(false)
        messageDeadline?.cancel(false)
        // Lo ya encolado (por ejemplo, el saludo en claro que se responde a otra versión) sale antes
        // de cerrar: el socket lo cierra el hilo que escribe, al acabar. Si el otro lado no lee y
        // ese hilo está parado, lo cierra el de los plazos un momento después.
        try {
            writer.execute(::closeSocket)
        } catch (e: RejectedExecutionException) {
            // No puede pasar: solo se cierra una vez.
        }
        writer.shutdown()
        timer.schedule(::closeSocket, CLOSE_GRACE_MS, TimeUnit.MILLISECONDS)
        onFinished?.invoke(this)
        synchronized(dispatchLock) {
            closeDispatched = true
            try {
                executor.execute { events.onClose(this, error) }
            } catch (e: RejectedExecutionException) {
                // Quien escuchaba los avisos ya no está.
            }
        }
    }
}

// La cámara escuchando: acepta conexiones TCP y hace el saludo con cada una.
public class LanListener internal constructor(
    houseKey: ByteArray,
    // El `hola` de la cámara en el momento de aceptar cada conexión (lleva si está emitiendo). Se
    // llama desde otro hilo.
    private val hello: () -> Hello,
    private val events: LanConnection.Events,
    private val executor: Executor,
    private val handshakeTimeoutMs: Long,
) {
    public constructor(houseKey: ByteArray, hello: () -> Hello, events: LanConnection.Events, executor: Executor) :
        this(houseKey, hello, events, executor, ProtocolV1.HANDSHAKE_TIMEOUT_MS)

    public companion object {
        // Conexiones que aún no han terminado el saludo, como mucho: quien no tiene el código no
        // puede ocupar más que esto, y solo durante el plazo del saludo.
        public const val MAX_PENDING: Int = 8
    }

    private val houseKey = houseKey.copyOf()
    private val connections = HashSet<LanConnection>()
    @Volatile private var server: ServerSocket? = null

    // El puerto en el que escucha, o null si no está escuchando.
    public val port: Int? get() = server?.takeUnless { it.isClosed }?.localPort

    // Empieza a escuchar y devuelve el puerto real: el pedido o, si está ocupado, el que dé el
    // sistema. Es el puerto que hay que anunciar y poner en la pista del QR.
    public fun start(port: Int = ProtocolV1.PORT): Int {
        check(server == null) { "ya está escuchando" }
        val socket = try {
            bind(port)
        } catch (e: BindException) {
            bind(0)
        }
        server = socket
        daemon("babymon-lan-listen").newThread { acceptLoop(socket) }.start()
        return socket.localPort
    }

    // Deja de escuchar y cierra todas las conexiones TCP abiertas.
    public fun stop() {
        val socket = server ?: return
        server = null
        timer.execute {
            try {
                socket.close()
            } catch (e: IOException) {
                // Ya estaba cerrado.
            }
        }
        val open = synchronized(connections) { connections.toList() }
        for (connection in open) connection.close()
    }

    private fun bind(port: Int): ServerSocket = ServerSocket().apply {
        reuseAddress = true
        bind(InetSocketAddress(port))
    }

    private fun acceptLoop(socket: ServerSocket) {
        while (true) {
            val client = try {
                socket.accept()
            } catch (e: IOException) {
                return // se ha dejado de escuchar
            }
            val remote = client.inetAddress.hostAddress
            val accepted = synchronized(connections) {
                if (server !== socket || remote == null || !LanAddress.isPrivate(remote) || connections.count { !it.isSecure } >= MAX_PENDING) {
                    false
                } else {
                    val session = Session(Session.Side.SERVER, houseKey, hello())
                    connections.add(LanConnection.accepted(client, session, events, executor, handshakeTimeoutMs, ::forget))
                    true
                }
            }
            if (!accepted) {
                try {
                    client.close()
                } catch (e: IOException) {
                    // Ya estaba cerrado.
                }
            }
        }
    }

    private fun forget(connection: LanConnection) {
        synchronized(connections) { connections.remove(connection) }
    }
}
