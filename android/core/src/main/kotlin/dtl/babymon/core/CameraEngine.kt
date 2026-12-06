package dtl.babymon.core

import java.io.IOException
import java.util.concurrent.Executor

// WebRTC visto desde la cámara. La app lo implementa con la librería de WebRTC; las pruebas, con
// uno de mentira. Los avisos se pueden dar desde cualquier hilo.
public interface CameraRtcFactory {
    // Abre una conexión de WebRTC para un espectador: sin servidores ICE, solo para enviar (vídeo
    // y sonido) y con el canal de datos `control`, ordenado y fiable. La oferta se da por
    // `events.onOffer`, completa y con los candidatos dentro.
    public fun offer(events: CameraRtcEvents): CameraRtcPeer
}

public interface CameraRtcPeer : RtcPeer {
    // La respuesta del espectador (ya filtrada: solo red local).
    public fun answer(sdp: String)
}

public interface CameraRtcEvents {
    public fun onOffer(sdp: String)

    // WebRTC ha conectado y el canal `control` está abierto: ya se pueden mandar latidos.
    public fun onConnected()

    // Ha llegado un mensaje por el canal de datos `control`.
    public fun onControl(message: ByteArray)

    // La ruta que ha elegido WebRTC: la dirección propia y la del otro lado, si se ven.
    public fun onRoute(local: String?, remote: String?)

    // La conexión se ha caído o ha fallado.
    public fun onClosed()
}

public enum class CameraPhase {
    // Parada: ni escucha ni busca.
    STOPPED,

    // Recién puesta a emitir: mira si ya hay otra cámara de la casa antes de anunciarse.
    CHECKING,

    // Emitiendo: escucha, y la app la anuncia en la wifi.
    LIVE,

    // Ha cedido: "Ya hay otra cámara emitiendo con el mismo QR." No vuelve sola.
    YIELDED,
}

// Lo que enseña la pantalla de la cámara.
public data class CameraState(
    val phase: CameraPhase,
    // El puerto en el que escucha: el que hay que anunciar (DNS-SD) y poner en la pista del QR.
    // null si no escucha: entonces el anuncio se retira.
    val port: Int?,
    // Espectadores con WebRTC conectado.
    val viewers: Int,
    // Hay en la wifi un dispositivo de otra versión: "Actualiza la app en los dos dispositivos".
    val outdated: Boolean,
)

// La cámara entera, sin pantalla (docs/protocolo-apps.md, secciones 8 y 10): comprueba si ya hay
// otra cámara de la casa, escucha, acepta hasta 3 espectadores, manda a cada uno su oferta, le
// pone plazo a la respuesta, manda los latidos y cede si otra cámara gana la regla. La app le da
// las cámaras que ve en la wifi (también después de anunciarse), un `tick()` cada segundo y el
// estado de la captura.
//
// Todo corre en el `Executor` que se le da, que tiene que ser de un solo hilo y no el principal
// (aquí se abre el puerto): los métodos se pueden llamar desde cualquier hilo, y `listener` se
// llama desde ese.
public class CameraEngine internal constructor(
    houseKey: ByteArray,
    // El identificador de esta ejecución de la app (`ProtocolV1.newRunId()`).
    private val id: String,
    private val rtc: CameraRtcFactory,
    private val executor: Executor,
    private val now: () -> Long,
    private val listener: Listener,
    private val answerTimeoutMs: Long,
) {
    public constructor(houseKey: ByteArray, id: String, rtc: CameraRtcFactory, executor: Executor, now: () -> Long, listener: Listener) :
        this(houseKey, id, rtc, executor, now, listener, ProtocolV1.OFFER_TIMEOUT_MS)

    public interface Listener {
        public fun onState(state: CameraState)

        // Un espectador pide poner o quitar el modo noche. Gana la última petición. Lo aplicado de
        // verdad se dice con `update`, y llega a todos en el latido.
        public fun onNightRequested(on: Boolean) {}
    }

    public companion object {
        // Cuánto busca otra cámara antes de escuchar y anunciarse.
        public const val CHECK_MS: Long = 2_000

        // Cada cuánto se vuelve a llamar a una misma instancia vista en la wifi.
        public const val RECHECK_MS: Long = 3_000

        // Un espectador que ha respondido y cuyo WebRTC no conecta en este tiempo pierde el hueco.
        public const val CONNECT_TIMEOUT_MS: Long = 20_000
    }

    // Un espectador: cuenta para el máximo desde que se descifra su `hola`.
    private class Viewer(val connection: LanConnection) {
        var peer: CameraRtcPeer? = null
        var offered = false
        var answeredAt: Long? = null
        var connected = false
    }

    private class Check(val triedAt: Long, val connection: LanConnection)

    private val houseKey = houseKey.copyOf()
    private val viewers = ArrayList<Viewer>()
    private val checks = HashMap<String, Check>()

    private var phase = CameraPhase.STOPPED
    private var status = ControlMessage.Beat(streaming = false, reason = null, night = false, lens = "", audioOnly = false, hot = false)
    private var lan: LanListener? = null
    private var port: Int? = null
    private var wantedPort = ProtocolV1.PORT
    private var startedAt = 0L
    private var lastBeatAt = 0L
    private var outdated = false
    private var published: CameraState? = null

    // Cambia cada vez que se arranca o se para: los avisos de antes se ignoran.
    private var generation = 0

    // El `hola` de ahora mismo. Lo lee también el hilo que acepta conexiones.
    @Volatile private var hello = Hello(Role.CAMERA, id, streaming = false)

    // La persona pone la cámara a emitir. `status` es el estado de la captura, que va en los
    // latidos. Primero busca otra cámara de la casa; pasado `CHECK_MS`, escucha.
    public fun start(status: ControlMessage.Beat, port: Int = ProtocolV1.PORT) {
        executor.execute {
            if (phase == CameraPhase.CHECKING || phase == CameraPhase.LIVE) return@execute
            generation++
            this.status = status
            wantedPort = port
            outdated = false
            startedAt = now()
            setPhase(CameraPhase.CHECKING)
            publish()
        }
    }

    // Deja de emitir: cierra el puerto y todas las conexiones.
    public fun stop() {
        executor.execute { if (phase != CameraPhase.STOPPED) shutDown(CameraPhase.STOPPED) }
    }

    // El estado de la captura ha cambiado (emite o no y por qué, modo noche, lente, solo sonido,
    // calor): sale en seguida en un latido.
    public fun update(status: ControlMessage.Beat) {
        executor.execute {
            if (status == this.status) return@execute
            this.status = status
            setPhase(phase)
            if (phase == CameraPhase.LIVE) sendBeats()
        }
    }

    // Una instancia vista en la wifi (DNS-SD), que puede ser otra cámara de la casa. Se puede
    // repetir, y puede ser esta misma cámara.
    public fun cameraFound(host: String, port: Int) {
        executor.execute {
            if (phase != CameraPhase.CHECKING && phase != CameraPhase.LIVE) return@execute
            if (port !in 1..65_535 || !LanConnection.canDial(host)) return@execute
            val key = "$host $port"
            val t = now()
            val last = checks[key]
            if (last != null && (!last.connection.isClosed || t - last.triedAt < RECHECK_MS)) return@execute
            val sent = hello
            checks[key] = Check(t, LanConnection.connect(host, port, houseKey, sent, CheckEvents(generation, sent), executor))
        }
    }

    // Cada segundo: mueve los plazos y manda los latidos.
    public fun tick() {
        executor.execute {
            val t = now()
            if (phase == CameraPhase.CHECKING && t - startedAt >= CHECK_MS) goLive()
            if (phase == CameraPhase.LIVE) {
                viewers.filter { v -> !v.connected && v.answeredAt.let { it != null && t - it >= CONNECT_TIMEOUT_MS } }.forEach(::drop)
                if (t - lastBeatAt >= ProtocolV1.BEAT_INTERVAL_MS) sendBeats()
            }
            publish()
        }
    }

    // `emitiendo` es true mientras captura y acepta espectadores.
    private fun setPhase(next: CameraPhase) {
        phase = next
        hello = Hello(Role.CAMERA, id, streaming = next == CameraPhase.LIVE && status.streaming)
    }

    private fun goLive() {
        setPhase(CameraPhase.LIVE)
        val listening = LanListener(houseKey, { hello }, Incoming(generation), executor)
        try {
            port = listening.start(wantedPort)
            lan = listening
        } catch (e: IOException) {
            // No se puede escuchar en ningún puerto: no hay nada que emitir.
            shutDown(CameraPhase.STOPPED)
        }
    }

    private fun shutDown(next: CameraPhase) {
        generation++
        lan?.stop()
        lan = null
        port = null
        for (viewer in viewers) {
            viewer.peer?.close()
            viewer.connection.close()
        }
        viewers.clear()
        checks.values.forEach { it.connection.close() }
        checks.clear()
        setPhase(next)
        publish()
    }

    // Aplica la regla de las dos cámaras con los dos `hola` de una conexión.
    private fun arbitrate(mine: Hello, other: Hello) {
        if (other.id == id) return // es esta misma cámara
        if (CameraArbiter.mustYield(mine, other)) shutDown(CameraPhase.YIELDED)
    }

    private fun drop(viewer: Viewer) {
        if (!viewers.remove(viewer)) return
        viewer.connection.close()
        viewer.peer?.close()
        publish()
    }

    private fun sendBeats() {
        lastBeatAt = now()
        val beat = status.encode()
        for (viewer in viewers) if (viewer.connected) viewer.peer?.sendControl(beat)
    }

    private fun publish() {
        val state = CameraState(phase, port, viewers.count { it.connected }, outdated)
        if (state == published) return
        published = state
        listener.onState(state)
    }

    // Las conexiones TCP que llegan.
    private inner class Incoming(private val mine: Int) : LanConnection.Events {
        override fun onSecure(connection: LanConnection, peer: Hello) {
            if (mine != generation) {
                connection.close()
                return
            }
            if (peer.role == Role.CAMERA) {
                // Otra cámara comprobando: quien llama cierra. Si no lo hace, se cierra sola.
                connection.expectMessage(ProtocolV1.HANDSHAKE_TIMEOUT_MS)
                arbitrate(connection.localHello, peer)
                return
            }
            if (viewers.size >= ProtocolV1.MAX_VIEWERS) {
                connection.send(SignalMessage.Full)
                connection.close()
                return
            }
            val viewer = Viewer(connection)
            viewers.add(viewer)
            viewer.peer = rtc.offer(ViewerRtc(viewer))
        }

        override fun onMessage(connection: LanConnection, message: SignalMessage) {
            val viewer = viewers.firstOrNull { it.connection === connection } ?: return
            if (message is SignalMessage.Answer && viewer.offered && viewer.answeredAt == null) {
                viewer.answeredAt = now()
                viewer.peer?.answer(LanFilter.filterSdp(message.sdp))
            } else {
                drop(viewer) // un mensaje que no toca
            }
        }

        override fun onClose(connection: LanConnection, error: ProtocolError?) {
            if (mine != generation) return
            if (error is ProtocolError.VersionMismatch) {
                outdated = true
                publish()
            }
            val viewer = viewers.firstOrNull { it.connection === connection } ?: return
            // Con la respuesta ya recibida es lo normal: el espectador cierra la conexión TCP cuando
            // WebRTC conecta. Antes, el hueco queda libre.
            if (viewer.answeredAt == null) drop(viewer)
        }
    }

    // WebRTC con un espectador.
    private inner class ViewerRtc(private val viewer: Viewer) : CameraRtcEvents {
        private fun onEngine(block: () -> Unit) = executor.execute { if (viewer in viewers) block() }

        override fun onOffer(sdp: String) = onEngine {
            if (viewer.offered) return@onEngine
            viewer.offered = true
            try {
                viewer.connection.send(SignalMessage.Offer(LanFilter.filterSdp(sdp)))
            } catch (e: ProtocolException) {
                drop(viewer) // una oferta que no cabe en un marco
                return@onEngine
            }
            // Si la respuesta no llega a tiempo, la conexión se cierra y el hueco queda libre.
            viewer.connection.expectMessage(answerTimeoutMs)
        }

        override fun onConnected() = onEngine {
            if (viewer.connected) return@onEngine
            viewer.connected = true
            viewer.connection.close()
            viewer.peer?.sendControl(status.encode())
            publish()
        }

        override fun onControl(message: ByteArray) = onEngine {
            val control = try {
                ControlMessage.decode(message)
            } catch (e: ProtocolException) {
                drop(viewer) // un mensaje mal formado es un error: se cierra
                return@onEngine
            }
            if (control is ControlMessage.Night) listener.onNightRequested(control.on)
        }

        override fun onRoute(local: String?, remote: String?) = onEngine {
            // Una ruta que no es de la red local se cierra.
            if (LanFilter.remoteVerdict(local, remote) == RouteVerdict.OUTSIDE) drop(viewer)
        }

        override fun onClosed() = onEngine { drop(viewer) }
    }

    // Una llamada a otra instancia, para ver si es otra cámara de la casa.
    private inner class CheckEvents(private val mine: Int, private val sent: Hello) : LanConnection.Events {
        override fun onSecure(connection: LanConnection, peer: Hello) {
            connection.close() // no se manda nada más: quien llama cierra
            if (mine == generation) arbitrate(sent, peer)
        }

        override fun onClose(connection: LanConnection, error: ProtocolError?) {
            if (mine != generation || error !is ProtocolError.VersionMismatch) return
            outdated = true
            publish()
        }
    }
}
