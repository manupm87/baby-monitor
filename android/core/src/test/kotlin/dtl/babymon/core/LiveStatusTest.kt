package dtl.babymon.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

// tests/status.test.ts caso a caso. Quedan fuera los cuatro que dependen del botón "Toca para
// ver", que en la app no existe: "en pausa y con el reintento rechazado…", "el primer play()
// rechazado…", "el botón «Toca para ver» solo sale…" y "un rechazo tardío de otro play()…".
class LiveStatusTest {
    private val live = LiveInput(
        state = SignalState.LIVE,
        reason = null,
        hasStream = true,
        started = true,
        audible = true,
        silentMs = 0,
        searchingTooLong = false,
        cameraStopped = false,
    )
    private val lostAfter = AudioWatch.AUDIO_LOST_MS
    private val okAfter = AudioWatch.AUDIO_OK_MS

    private class Clock {
        var t = 0L
        val now = { t }
    }

    @Test
    fun `el motivo nuevo`() {
        assertEquals(5000, lostAfter)
        assertEquals(LostReason.SOUND_STOPPED, liveStatus(live.copy(audible = false, silentMs = lostAfter)).reason)
    }

    @Test
    fun `en directo y sonando, «En directo», sin aviso ni alarma`() {
        assertEquals(LiveView(StatusText.LIVE, lost = false, reason = null, alarm = false, longSearch = false, info = null), liveStatus(live))
    }

    @Test
    fun `el sistema pausa el audio, 4999 ms aún no es pérdida, y no dice «Buscando…» ni «En directo»`() {
        val v = liveStatus(live.copy(audible = false, silentMs = lostAfter - 1))
        assertFalse(v.lost)
        assertFalse(v.alarm)
        assertEquals(StatusText.NO_SOUND, v.status)
    }

    @Test
    fun `5000 ms en pausa, pantalla roja con el motivo nuevo y alarma`() {
        assertEquals(
            LiveView(StatusText.NONE, lost = true, reason = LostReason.SOUND_STOPPED, alarm = true, longSearch = false, info = null),
            liveStatus(live.copy(audible = false, silentMs = lostAfter)),
        )
    }

    @Test
    fun `un sonido que nunca empieza también acaba en alarma`() {
        val pending = live.copy(started = false, audible = false)
        val early = liveStatus(pending.copy(silentMs = 1000))
        assertEquals(StatusText.SEARCHING, early.status)
        assertFalse(early.lost || early.alarm)
        val late = liveStatus(pending.copy(silentMs = lostAfter))
        assertTrue(late.lost && late.alarm)
        assertEquals(LostReason.SOUND_STOPPED, late.reason)
    }

    @Test
    fun `sin señal gana al motivo del sonido`() {
        val v = liveStatus(live.copy(state = SignalState.LOST, reason = LostReason.NO_BEAT, audible = false, silentMs = 60_000))
        assertEquals(LiveView(StatusText.NONE, lost = true, reason = LostReason.NO_BEAT, alarm = true, longSearch = false, info = null), v)
        assertEquals(LostReason.CAMERA_LEFT, liveStatus(live.copy(state = SignalState.LOST, reason = LostReason.CAMERA_LEFT, hasStream = false)).reason)
    }

    @Test
    fun `buscando nunca da la alarma, ni con el sonido parado`() {
        for (audible in listOf(true, false)) {
            val v = liveStatus(live.copy(state = SignalState.SEARCHING, audible = audible, silentMs = 60_000, searchingTooLong = true))
            assertEquals(StatusText.SEARCHING, v.status)
            assertFalse(v.lost || v.alarm)
            assertTrue(v.longSearch)
        }
        assertFalse(liveStatus(live.copy(state = SignalState.SEARCHING, hasStream = false, started = false)).longSearch)
    }

    @Test
    fun `cámara encontrada que no emite, mientras se busca, aviso informativo, sin consejo de wifi ni alarma`() {
        val v = liveStatus(live.copy(state = SignalState.SEARCHING, hasStream = false, started = false, searchingTooLong = true, cameraStopped = true))
        assertEquals(LiveView(StatusText.SEARCHING, lost = false, reason = null, alarm = false, longSearch = false, info = LostReason.CAMERA_STOPPED), v)
        // En directo o sin señal no se usa: ahí manda el monitor.
        assertNull(liveStatus(live.copy(cameraStopped = true)).info)
    }

    // --- AudioWatch: el reloj del silencio ---

    @Test
    fun `se oye, pausa, a los 5000 ms es pérdida`() {
        val c = Clock()
        val w = AudioWatch(c.now)
        w.audible(true)
        c.t = 10_000
        assertEquals(0, w.silentMs())
        w.audible(false)
        c.t = 10_000 + lostAfter - 1
        assertEquals(lostAfter - 1, w.silentMs())
        c.t = 10_000 + lostAfter
        assertEquals(lostAfter, w.silentMs())
        val v = liveStatus(live.copy(audible = false, silentMs = w.silentMs()))
        assertTrue(v.lost && v.alarm)
    }

    @Test
    fun `pausa, se oye 1999 ms, pausa otra vez, la cuenta sigue desde la primera pausa`() {
        val c = Clock()
        val w = AudioWatch(c.now)
        w.audible(true)
        c.t = 3000
        w.audible(false) // primera pausa en 3000
        c.t = 4000
        w.audible(true)
        c.t = 4000 + okAfter - 1
        w.audible(false)
        c.t = 8000
        assertEquals(5000, w.silentMs())
    }

    @Test
    fun `pausa, se oye 2000 ms seguidos, la cuenta se borra`() {
        val c = Clock()
        val w = AudioWatch(c.now)
        w.audible(true)
        c.t = 3000
        w.audible(false)
        c.t = 4000
        w.audible(true)
        c.t = 4000 + okAfter
        w.audible(false) // sin preguntar antes: también se borra
        c.t = 4000 + okAfter + 100
        assertEquals(100, w.silentMs())
    }

    @Test
    fun `mientras se oye pero aún no 2000 ms, la pérdida sigue, no vuelve «En directo»`() {
        val c = Clock()
        val w = AudioWatch(c.now)
        c.t = 6000 // nunca se oyó: pérdida
        w.audible(true)
        c.t = 6000 + okAfter - 1
        val v = liveStatus(live.copy(audible = true, silentMs = w.silentMs()))
        assertTrue(v.lost)
        assertEquals(StatusText.NONE, v.status)
        c.t = 6000 + okAfter
        val after = liveStatus(live.copy(audible = true, silentMs = w.silentMs()))
        assertFalse(after.lost)
        assertEquals(StatusText.LIVE, after.status)
    }

    @Test
    fun `nunca se oyó desde que llegó el sonido, pérdida a los 5000 ms`() {
        val c = Clock()
        val w = AudioWatch(c.now)
        c.t = 1000
        w.reset() // llega la conexión
        c.t = 1000 + lostAfter - 1
        assertTrue(w.silentMs() < lostAfter)
        c.t = 1000 + lostAfter
        assertEquals(lostAfter, w.silentMs())
    }

    @Test
    fun `sonido que va y viene, 300 ms sí y 700 ms no, pérdida a los 5000 ms de la primera pausa`() {
        val c = Clock()
        val w = AudioWatch(c.now)
        w.audible(true) // se oye bien un buen rato
        c.t = 3000
        w.audible(false) // primera pausa
        var t = 3000L
        var lostAt: Long? = null
        while (t < 20_000 && lostAt == null) {
            t += 700
            c.t = t
            if (w.silentMs() >= lostAfter) lostAt = t
            w.audible(true)
            for (step in listOf(100L, 200L, 300L)) {
                c.t = t + step
                if (lostAt == null && w.silentMs() >= lostAfter) lostAt = t + step
            }
            t += 300
            c.t = t
            w.audible(false)
        }
        assertNotNull(lostAt)
        assertTrue(lostAt >= 3000 + lostAfter)
        assertTrue(lostAt <= 3000 + lostAfter + 700)
    }

    // --- La alarma por motivo ---

    @Test
    fun `silenciar calla el motivo actual, y un motivo nuevo en el mismo episodio vuelve a sonar`() {
        val a = AlarmLatch()
        assertFalse(a.update(null))
        assertTrue(a.update(LostReason.SOUND_STOPPED))
        a.silence()
        assertTrue(a.silenced)
        assertFalse(a.update(LostReason.SOUND_STOPPED))
        assertTrue(a.update(LostReason.CAMERA_LEFT)) // la cámara se va: suena otra vez
        assertFalse(a.silenced)
        a.silence()
        assertFalse(a.update(null)) // fin del episodio
        assertTrue(a.update(LostReason.CAMERA_LEFT)) // otro episodio, aunque sea el mismo motivo
    }
}
