package dtl.babymon.core

import java.util.concurrent.Executor

// El espectador buscando su cámara (docs/protocolo-apps.md, secciones 8 y 10): prueba el saludo
// con cada dirección que se le da (las instancias que se ven en la wifi y la última dirección
// conocida), y se queda con la primera que lo completa. De esa espera la oferta de WebRTC y le
// manda la respuesta.
//
// Sirve para una búsqueda: cuando acaba (oferta, `lleno`, otra versión, un corte o `close()`), para
// volver a buscar se crea otra. Cuándo reintentar una dirección lo decide quien la usa.
public class CameraSearch internal constructor(
    houseKey: ByteArray,
    private val hello: Hello,
    private val events: Events,
    private val executor: Executor,
    private val offerTimeoutMs: Long,
) {
    public constructor(houseKey: ByteArray, hello: Hello, events: Events, executor: Executor) :
        this(houseKey, hello, events, executor, ProtocolV1.OFFER_TIMEOUT_MS)

    // Lo que pasa en una búsqueda. Se avisa por el `Executor` de la búsqueda.
    public interface Events {
        // La cámara de casa ha mandado su oferta. `host` y `port` son la dirección que ha
        // funcionado, para probarla la próxima vez. Se contesta con `answer`.
        public fun onOffer(camera: Hello, sdp: String, host: String, port: Int) {}

        // La cámara ya tiene 3 espectadores. No se reintenta enseguida.
        public fun onFull() {}

        // Hay una cámara que habla otra versión: "Actualiza la app en los dos dispositivos".
        public fun onOutdated() {}

        // La conexión con la cámara encontrada se ha cortado sin que la cerrara esta app (o no ha
        // llegado la oferta a tiempo): hay que volver a buscar.
        public fun onEnded() {}
    }

    init {
        require(hello.role == Role.VIEWER) { "busca un espectador" }
    }

    private val houseKey = houseKey.copyOf()
    private val attempts = HashMap<String, LanConnection>()
    private var chosen: LanConnection? = null
    private var done = false

    // Prueba el saludo con una dirección. No hace nada si no es una IP de la red local, si ya se
    // está probando o si la búsqueda ya ha encontrado su cámara o ha terminado.
    @Synchronized
    public fun tryAddress(host: String, port: Int) {
        if (done || chosen != null || port !in 1..65_535 || !LanConnection.canDial(host)) return
        val key = "$host $port"
        if (key in attempts) return
        attempts[key] = LanConnection.connect(host, port, houseKey, hello, Listener(key), executor)
    }

    // Manda la respuesta de WebRTC a la cámara encontrada.
    @Synchronized
    public fun answer(sdp: String) {
        chosen?.send(SignalMessage.Answer(sdp))
    }

    // Cierra todo. Se llama cuando WebRTC queda conectado (quien llama cierra la conexión TCP) o
    // al dejar de mirar. Después no llega ningún aviso más.
    @Synchronized
    public fun close() {
        done = true
        closeAll()
    }

    private fun closeAll(except: LanConnection? = null) {
        val open = (attempts.values + listOfNotNull(chosen)).filter { it !== except }
        attempts.clear()
        if (chosen !== except) chosen = null
        open.forEach(LanConnection::close)
    }

    @Synchronized
    private fun secured(key: String, connection: LanConnection) {
        if (done || attempts[key] !== connection) return
        // Gana el primer saludo completo; los demás intentos se cierran.
        attempts.remove(key)
        chosen = connection
        closeAll(except = connection)
        connection.expectMessage(offerTimeoutMs)
    }

    @Synchronized
    private fun received(connection: LanConnection, message: SignalMessage) {
        if (done || chosen !== connection) return
        when (message) {
            is SignalMessage.Offer -> events.onOffer(connection.peerHello!!, message.sdp, connection.remoteHost!!, connection.remotePort)
            SignalMessage.Full -> {
                close()
                events.onFull()
            }
            else -> Unit // una respuesta no toca aquí
        }
    }

    @Synchronized
    private fun closed(key: String, connection: LanConnection, error: ProtocolError?) {
        if (done) return
        if (chosen === connection) {
            close()
            events.onEnded()
        } else if (attempts[key] === connection) {
            attempts.remove(key)
            // Las demás se descartan sin decir nada: son de otra casa, o ya no están.
            if (error is ProtocolError.VersionMismatch) {
                close()
                events.onOutdated()
            }
        }
    }

    private inner class Listener(private val key: String) : LanConnection.Events {
        override fun onSecure(connection: LanConnection, peer: Hello) = secured(key, connection)
        override fun onMessage(connection: LanConnection, message: SignalMessage) = received(connection, message)
        override fun onClose(connection: LanConnection, error: ProtocolError?) = closed(key, connection, error)
    }
}
