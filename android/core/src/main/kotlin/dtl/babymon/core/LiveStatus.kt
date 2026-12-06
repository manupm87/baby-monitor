package dtl.babymon.core

// Qué enseña la pantalla del espectador y si suena la alarma. Es `src/viewer/status.ts` traducido,
// con dos diferencias: aquí no se ponen las palabras (salen `StatusText` y `LostReason`; la app
// las escribe) y no existe el botón "Toca para ver", porque la app puede sonar sin un toque.
// Una señal perdida nunca debe parecer "el bebé duerme": además de lo que dice el monitor, si el
// sonido de este móvil lleva AUDIO_LOST_MS sin oírse mientras la cámara está en directo (una
// llamada, otra app), también es una pérdida: pantalla roja y alarma.

// Cuánto lleva sin oírse el sonido actual, con el reloj inyectado (en milisegundos). La pantalla
// le dice cuándo empieza y deja de oírse, y reset() con cada conexión nueva (que empieza sin oírse).
public class AudioWatch(private val now: () -> Long) {
    public companion object {
        public const val AUDIO_LOST_MS: Long = 5_000

        // El silencio solo se olvida tras este tiempo seguido oyéndose: un sonido que va y viene no
        // puede reiniciar la cuenta de AUDIO_LOST_MS.
        public const val AUDIO_OK_MS: Long = 2_000
    }

    private var silentSince: Long? = now()
    private var audibleSince: Long? = null

    public fun reset() {
        silentSince = now()
        audibleSince = null
    }

    public fun audible(on: Boolean) {
        val t = now()
        settle(t)
        if (on) {
            if (audibleSince == null) audibleSince = t
        } else {
            audibleSince = null
            if (silentSince == null) silentSince = t
        }
    }

    public fun silentMs(): Long {
        val t = now()
        settle(t)
        return silentSince.let { if (it == null) 0 else t - it }
    }

    // Oyéndose AUDIO_OK_MS seguidos: el silencio anterior ya no cuenta.
    private fun settle(t: Long) {
        if (audibleSince.let { it != null && t - it >= AUDIO_OK_MS }) silentSince = null
    }
}

// La línea de estado del espectador. Las palabras las pone la app.
public enum class StatusText {
    NONE,

    // "Buscando la cámara…"
    SEARCHING,

    // "En directo"
    LIVE,

    // "Sin sonido en este dispositivo · reintentando…"
    NO_SOUND,
}

public data class LiveInput(
    val state: SignalState,
    val reason: LostReason?,
    // Hay vídeo y sonido de la cámara elegida.
    val hasStream: Boolean,
    // El sonido de esa conexión ha llegado a sonar alguna vez.
    val started: Boolean,
    // Se oye ahora.
    val audible: Boolean,
    // AudioWatch.silentMs()
    val silentMs: Long,
    val searchingTooLong: Boolean,
    // Buscando, y la cámara encontrada dice que no emite.
    val cameraStopped: Boolean,
)

public data class LiveView(
    val status: StatusText,
    // Aviso rojo, y su motivo.
    val lost: Boolean,
    val reason: LostReason?,
    val alarm: Boolean,
    // Consejo de wifi tras buscar mucho.
    val longSearch: Boolean,
    // Aviso informativo mientras se busca (sin alarma).
    val info: LostReason?,
)

public fun liveStatus(input: LiveInput): LiveView {
    val audible = input.hasStream && input.audible
    if (input.state == SignalState.LOST) {
        return LiveView(StatusText.NONE, lost = true, reason = input.reason, alarm = true, longSearch = false, info = null)
    }
    if (input.state == SignalState.SEARCHING) {
        // Si la cámara está y dice que no emite, el problema no es la wifi: se dice eso, sin alarma.
        val info = if (input.cameraStopped) LostReason.CAMERA_STOPPED else null
        val longSearch = input.searchingTooLong && !input.cameraStopped
        return LiveView(StatusText.SEARCHING, lost = false, reason = null, alarm = false, longSearch = longSearch, info = info)
    }
    if (input.hasStream && input.silentMs >= AudioWatch.AUDIO_LOST_MS) {
        return LiveView(StatusText.NONE, lost = true, reason = LostReason.SOUND_STOPPED, alarm = true, longSearch = false, info = null)
    }
    // Aún no es pérdida: si el sistema paró el sonido, se dice (no "Buscando la cámara…": la cámara
    // está); si aún no ha empezado a sonar, se sigue buscando.
    val status = when {
        audible -> StatusText.LIVE
        input.started -> StatusText.NO_SOUND
        else -> StatusText.SEARCHING
    }
    return LiveView(status, lost = false, reason = null, alarm = false, longSearch = false, info = null)
}

// La alarma de un episodio rojo. Cada motivo nuevo (también dentro del mismo episodio) vuelve a
// sonar aunque se hubiera silenciado el anterior. "Silenciar alarma" calla solo el motivo actual.
public class AlarmLatch {
    private var key: LostReason? = null

    public var silenced: Boolean = false
        private set

    // `key`: el motivo del aviso rojo, o null sin aviso. Devuelve si la alarma debe sonar.
    public fun update(key: LostReason?): Boolean {
        if (key != this.key) {
            this.key = key
            silenced = false
        }
        return key != null && !silenced
    }

    public fun silence() {
        silenced = true
    }
}
