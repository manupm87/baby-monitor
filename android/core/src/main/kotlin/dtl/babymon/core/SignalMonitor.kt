package dtl.babymon.core

// ¿Hay señal de la cámara? Es `src/viewer/monitor.ts` traducido, con el mismo comportamiento:
// una máquina de estados pura, sin temporizadores y con el reloj inyectado (en milisegundos).
// Una señal perdida nunca debe parecer "el bebé duerme": desde `LIVE`, cualquier duda es `LOST`.

public enum class SignalState { SEARCHING, LIVE, LOST }

// Por qué se ha perdido la señal. Los tres primeros los decide `SignalMonitor`; el último,
// `liveStatus`, cuando el sonido de este móvil lleva demasiado sin oírse.
public enum class LostReason {
    // La cámara no responde: han pasado 8 s sin latido.
    NO_BEAT,

    // La cámara dice en su latido que ha dejado de emitir.
    CAMERA_STOPPED,

    // La cámara se ha desconectado.
    CAMERA_LEFT,

    // El sonido se ha detenido en este dispositivo.
    SOUND_STOPPED,
}

public class SignalMonitor(private val now: () -> Long) {
    public companion object {
        public const val BEAT_TIMEOUT_MS: Long = ProtocolV1.BEAT_TIMEOUT_MS
        public const val SEARCH_TIMEOUT_MS: Long = 30_000

        // Un tick() que llega más de RESUME_GAP_MS después del anterior es una reanudación: la app
        // estuvo parada (móvil bloqueado) y los latidos en cola pueden llegar justo después.
        public const val RESUME_GAP_MS: Long = 3_000
        public const val RESUME_GRACE_MS: Long = 5_000
    }

    private class LastBeat(val at: Long, val streaming: Boolean)

    private val since = now() // inicio de la búsqueda
    private var camera: String? = null

    // Cámaras que saludaron, en orden, y no se han ido: si la elegida se va, la siguiente la
    // sustituye (no volverá a saludar).
    private val cameras = ArrayList<String>()

    // Pares de los que llegó vídeo y sonido: puede llegar antes que su saludo.
    private val streams = HashSet<String>()
    private var lastBeat: LastBeat? = null
    private var lastTick = since

    // Prórroga de "sin latido" al reanudar: se gasta al usarla y solo la rearma un latido nuevo,
    // para que unos ticks muy espaciados sin latidos nunca la alarguen sin fin.
    private var graceArmed = true
    private var graceUntil: Long? = null
    private val handlers = ArrayList<(SignalState, LostReason?) -> Unit>()

    public var state: SignalState = SignalState.SEARCHING
        private set

    public var reason: LostReason? = null
        private set

    public val cameraId: String? get() = camera

    public var searchingTooLong: Boolean = false
        private set

    // Mientras se busca: la cámara elegida ya ha dicho en su último latido que no emite.
    public val cameraStopped: Boolean
        get() = state == SignalState.SEARCHING && lastBeat?.streaming == false

    public fun onChange(handler: (SignalState, LostReason?) -> Unit) {
        handlers.add(handler)
    }

    public fun cameraJoined(peerId: String) {
        if (peerId !in cameras) cameras.add(peerId)
        if (camera == null) choose(peerId)
        evaluate()
    }

    public fun peerLeft(peerId: String) {
        streams.remove(peerId)
        cameras.remove(peerId)
        if (peerId == camera) {
            // La salida se avisa aunque haya otra cámara: esa tiene que demostrar con un latido que
            // está viva.
            if (state != SignalState.SEARCHING) set(SignalState.LOST, LostReason.CAMERA_LEFT)
            choose(cameras.firstOrNull())
        }
        evaluate()
    }

    // Devuelve si el par es la cámara elegida.
    public fun streamArrived(peerId: String): Boolean {
        streams.add(peerId)
        evaluate()
        return peerId == camera
    }

    public fun beat(peerId: String, streaming: Boolean) {
        if (peerId != camera) return
        lastBeat = LastBeat(now(), streaming)
        graceArmed = true
        graceUntil = null
        evaluate()
    }

    public fun tick() {
        val t = now()
        val resumed = t - lastTick > RESUME_GAP_MS
        lastTick = t
        if (resumed && graceArmed && state == SignalState.LIVE && beatExpired(t)) {
            graceArmed = false
            graceUntil = t + RESUME_GRACE_MS
        }
        evaluate()
    }

    private fun beatExpired(t: Long): Boolean = lastBeat.let { it == null || t - it.at >= BEAT_TIMEOUT_MS }

    private fun choose(peerId: String?) {
        camera = peerId
        lastBeat = null // los latidos de otra cámara no cuentan
        graceUntil = null
    }

    // Por qué no hay directo ahora mismo, o null si lo hay.
    private fun missing(): LostReason? {
        val chosen = camera
        if (chosen == null || chosen !in streams) return LostReason.CAMERA_LEFT
        val beat = lastBeat ?: return LostReason.NO_BEAT
        val t = now()
        val postponed = graceUntil.let { it != null && t < it }
        if (beatExpired(t) && !postponed) return LostReason.NO_BEAT
        if (!beat.streaming) return LostReason.CAMERA_STOPPED
        return null
    }

    private fun evaluate() {
        val missing = missing()
        if (missing == null) {
            set(SignalState.LIVE, null)
        } else if (state == SignalState.SEARCHING) {
            searchingTooLong = now() - since >= SEARCH_TIMEOUT_MS
        } else if (reason != LostReason.CAMERA_LEFT) {
            // Tras irse la cámara, el motivo sigue siendo ese hasta volver a estar en directo.
            set(SignalState.LOST, missing)
        }
        if (state != SignalState.SEARCHING) searchingTooLong = false
    }

    private fun set(newState: SignalState, newReason: LostReason?) {
        if (newState == state && newReason == reason) return
        state = newState
        reason = newReason
        for (handler in handlers) handler(newState, newReason)
    }
}
