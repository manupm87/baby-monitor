package dtl.babymon.core

import java.util.concurrent.Executor

// WebRTC visto desde el núcleo. La app lo implementa con la librería de WebRTC; las pruebas, con
// uno de mentira. Los avisos se pueden dar desde cualquier hilo.
public interface RtcFactory {
    // Abre una conexión de WebRTC para la oferta de la cámara (ya filtrada: solo red local), sin
    // servidores ICE y solo para recibir. La respuesta se da por `events.onAnswer`, completa y con
    // los candidatos dentro.
    public fun answer(offerSdp: String, events: RtcEvents): RtcPeer
}

public interface RtcPeer {
    // Manda un mensaje por el canal de datos `control`.
    public fun sendControl(message: ByteArray)

    public fun close()
}

public interface RtcEvents {
    public fun onAnswer(sdp: String)

    // WebRTC ha conectado: llegan el vídeo y el sonido.
    public fun onConnected()

    // Ha llegado un mensaje por el canal de datos `control`.
    public fun onControl(message: ByteArray)

    // La ruta que ha elegido WebRTC: la dirección propia y la del otro lado, si se ven.
    public fun onRoute(local: String?, remote: String?)

    // La conexión se ha caído o ha fallado.
    public fun onClosed()
}

// Lo que enseña la pantalla del espectador.
public data class ViewerState(
    val view: LiveView,
    // La alarma tiene que estar sonando: hay aviso rojo y no se ha silenciado ese motivo.
    val alarm: Boolean,
    // La cámara ya tiene 3 espectadores.
    val full: Boolean,
    // Hay una cámara de otra versión: "Actualiza la app en los dos dispositivos".
    val outdated: Boolean,
    // El último latido de la cámara, mientras está conectada: modo noche, lente, solo sonido, calor.
    val beat: ControlMessage.Beat?,
)

// El espectador entero, sin pantalla (docs/protocolo-apps.md, secciones 8 a 10): busca la cámara,
// contesta su oferta, cierra la conexión TCP cuando WebRTC conecta, sigue los latidos, decide
// cuándo hay aviso rojo y alarma, y vuelve a buscar si la conexión se cae. La app le da las
// direcciones que ve en la wifi, un `tick()` cada segundo y si el sonido se oye.
//
// Todo corre en el `Executor` que se le da (uno de un solo hilo, o el del hilo principal): los
// métodos se pueden llamar desde cualquier hilo, y `listener` se llama desde ese.
public class ViewerEngine(
    houseKey: ByteArray,
    private val hello: Hello,
    private val rtc: RtcFactory,
    private val executor: Executor,
    private val now: () -> Long,
    private val listener: Listener,
) {
    public interface Listener {
        public fun onState(state: ViewerState)

        // Esta dirección de la cámara ha funcionado: se guarda para probarla la próxima vez.
        public fun onAddressWorked(host: String, port: Int) {}
    }

    public companion object {
        // Cada cuánto se vuelve a probar una dirección que no ha contestado.
        public const val RETRY_MS: Long = 3_000

        // Tras un `lleno` no se reintenta enseguida: se espera esto.
        public const val FULL_RETRY_MS: Long = 15_000
    }

    private class Target(val host: String, val port: Int, var triedAt: Long?)

    private val houseKey = houseKey.copyOf()
    private val monitor = SignalMonitor(now)
    private val audio = AudioWatch(now)
    private val latch = AlarmLatch()
    private val targets = LinkedHashMap<String, Target>()

    private var running = false
    private var search: CameraSearch? = null
    private var peer: RtcPeer? = null

    // Cambia con cada conexión de WebRTC y con cada búsqueda: los avisos de las anteriores se ignoran.
    private var generation = 0
    private var cameraId: String? = null
    private var answered = false
    private var connected = false
    private var started = false
    private var audible = false
    private var lastBeat: ControlMessage.Beat? = null
    private var fullUntil: Long? = null
    private var outdated = false
    private var published: ViewerState? = null

    // Empieza a buscar. `lastKnown` es la última dirección conocida de la cámara: la pista del QR
    // la primera vez y, después, la de la última conexión que funcionó.
    public fun start(lastKnown: AddressHint?) {
        executor.execute {
            if (running) return@execute
            running = true
            if (lastKnown != null) remember(lastKnown.host, lastKnown.port)
            newSearch()
            publish()
        }
    }

    // Deja de mirar: cierra todo y no avisa más.
    public fun stop() {
        executor.execute {
            running = false
            generation++
            search?.close()
            search = null
            peer?.close()
            peer = null
        }
    }

    // Una instancia de la cámara vista en la wifi (DNS-SD). Se puede repetir.
    public fun addressFound(host: String, port: Int) {
        executor.execute {
            if (!running) return@execute
            remember(host, port)
            tryTargets()
        }
    }

    // Cada segundo: mueve los plazos y reintenta las direcciones conocidas.
    public fun tick() {
        executor.execute {
            if (!running) return@execute
            monitor.tick()
            if (fullUntil.let { it != null && now() >= it }) fullUntil = null
            if (peer == null && search == null && !outdated && fullUntil == null) newSearch() else tryTargets()
            publish()
        }
    }

    // Si el sonido de la cámara se oye ahora en este móvil.
    public fun audible(on: Boolean) {
        executor.execute {
            audible = on
            if (on) started = true
            audio.audible(on)
            publish()
        }
    }

    // "Silenciar alarma": calla el motivo actual.
    public fun silenceAlarm() {
        executor.execute {
            latch.silence()
            publish()
        }
    }

    // Pide a la cámara poner o quitar el modo noche. Lo aplicado de verdad llega en el latido.
    public fun requestNight(on: Boolean) {
        executor.execute {
            if (connected) peer?.sendControl(ControlMessage.Night(on).encode())
        }
    }

    private fun remember(host: String, port: Int) {
        if (port !in 1..65_535 || !LanConnection.canDial(host)) return
        val key = "$host $port"
        if (key !in targets) targets[key] = Target(host, port, null)
    }

    private fun newSearch() {
        search?.close()
        generation++
        answered = false
        search = CameraSearch(houseKey, hello, SearchEvents(generation), executor)
        for (target in targets.values) target.triedAt = null
        tryTargets()
    }

    private fun tryTargets() {
        val current = search ?: return
        if (peer != null) return
        val t = now()
        for (target in targets.values) {
            if (target.triedAt.let { it != null && t - it < RETRY_MS }) continue
            target.triedAt = t
            current.tryAddress(target.host, target.port)
        }
    }

    // La conexión con la cámara ya no vale: se avisa como "la cámara se ha desconectado" (si se
    // estaba viendo) y se vuelve a buscar.
    private fun dropPeer() {
        peer?.close()
        peer = null
        connected = false
        started = false
        audible = false
        lastBeat = null
        cameraId?.let(monitor::peerLeft)
        cameraId = null
        if (running) newSearch()
        publish()
    }

    private fun publish() {
        val view = liveStatus(
            LiveInput(
                state = monitor.state,
                reason = monitor.reason,
                hasStream = connected,
                started = started,
                audible = audible,
                silentMs = audio.silentMs(),
                searchingTooLong = monitor.searchingTooLong,
                cameraStopped = monitor.cameraStopped,
            ),
        )
        val alarm = latch.update(if (view.lost) view.reason else null)
        val state = ViewerState(view, alarm, full = fullUntil != null, outdated = outdated, beat = lastBeat)
        if (state == published) return
        published = state
        listener.onState(state)
    }

    private inner class SearchEvents(private val mine: Int) : CameraSearch.Events {
        override fun onOffer(camera: Hello, sdp: String, host: String, port: Int) {
            if (mine != generation || peer != null) return
            cameraId = camera.id
            monitor.cameraJoined(camera.id)
            remember(host, port)
            listener.onAddressWorked(host, port)
            peer = rtc.answer(LanFilter.filterSdp(sdp), PeerEvents(mine))
            publish()
        }

        override fun onFull() {
            if (mine != generation) return
            search = null
            fullUntil = now() + FULL_RETRY_MS
            publish()
        }

        override fun onOutdated() {
            if (mine != generation) return
            search = null
            outdated = true
            publish()
        }

        override fun onEnded() {
            if (mine != generation) return
            search = null
            // Si la respuesta ya salió, WebRTC puede conectar igual: la cámara también puede cerrar
            // la conexión TCP. Si no, hay que empezar de nuevo.
            if (peer != null && answered) return
            if (peer != null) dropPeer() else if (running) newSearch()
        }
    }

    private inner class PeerEvents(private val mine: Int) : RtcEvents {
        private fun onEngine(block: () -> Unit) = executor.execute { if (mine == generation && peer != null) block() }

        override fun onAnswer(sdp: String) = onEngine {
            search?.answer(LanFilter.filterSdp(sdp))
            answered = true
        }

        override fun onConnected() = onEngine {
            // Con WebRTC conectado, quien llama cierra la conexión TCP.
            search?.close()
            search = null
            connected = true
            audio.reset()
            cameraId?.let(monitor::streamArrived)
            publish()
        }

        override fun onControl(message: ByteArray) = onEngine {
            val control = try {
                ControlMessage.decode(message)
            } catch (e: ProtocolException) {
                dropPeer() // un mensaje mal formado es un error: se cierra
                return@onEngine
            }
            if (control is ControlMessage.Beat) {
                lastBeat = control
                cameraId?.let { monitor.beat(it, control.streaming) }
                publish()
            }
        }

        override fun onRoute(local: String?, remote: String?) = onEngine {
            // Una ruta que no es de la red local se cierra.
            if (LanFilter.remoteVerdict(local, remote) == RouteVerdict.OUTSIDE) dropPeer()
        }

        override fun onClosed() = onEngine { dropPeer() }
    }
}
