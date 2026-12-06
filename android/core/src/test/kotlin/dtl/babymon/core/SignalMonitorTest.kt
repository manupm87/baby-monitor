package dtl.babymon.core

import kotlin.test.Test
import kotlin.test.assertEquals

// tests/monitor.test.ts caso a caso, con los mismos nombres, tiempos y resultados.
class SignalMonitorTest {
    private var t = 0L
    private val now = { t }

    private fun live(m: SignalMonitor) {
        m.cameraJoined("cam")
        m.streamArrived("cam")
        m.beat("cam", streaming = true)
        m.tick()
    }

    @Test
    fun `empieza buscando`() {
        val m = SignalMonitor(now)
        assertEquals(SignalState.SEARCHING, m.state)
        assertEquals(null, m.reason)
    }

    @Test
    fun `en directo con cámara, stream y latido`() {
        val m = SignalMonitor(now)
        live(m)
        assertEquals(SignalState.LIVE, m.state)
        assertEquals(null, m.reason)
        assertEquals("cam", m.cameraId)
    }

    @Test
    fun `sin stream no hay directo`() {
        val m = SignalMonitor(now)
        m.cameraJoined("cam")
        m.beat("cam", streaming = true)
        m.tick()
        assertEquals(SignalState.SEARCHING, m.state)
    }

    @Test
    fun `sin latidos durante 8 s`() {
        val m = SignalMonitor(now)
        live(m)
        t = 7999
        m.tick()
        assertEquals(SignalState.LIVE, m.state)
        t = 8000
        m.tick()
        assertEquals(SignalState.LOST, m.state)
        assertEquals(LostReason.NO_BEAT, m.reason)
    }

    @Test
    fun `la cámara avisa de que no emite`() {
        val m = SignalMonitor(now)
        live(m)
        m.beat("cam", streaming = false)
        m.tick()
        assertEquals(SignalState.LOST, m.state)
        assertEquals(LostReason.CAMERA_STOPPED, m.reason)
    }

    @Test
    fun `la cámara se va`() {
        val m = SignalMonitor(now)
        live(m)
        m.peerLeft("cam")
        assertEquals(SignalState.LOST, m.state)
        assertEquals(LostReason.CAMERA_LEFT, m.reason)
        assertEquals(null, m.cameraId)
    }

    @Test
    fun `se recupera al volver los latidos`() {
        val m = SignalMonitor(now)
        live(m)
        t = 7999
        m.tick()
        t = 8000
        m.tick()
        assertEquals(LostReason.NO_BEAT, m.reason)
        t = 20000
        m.beat("cam", streaming = true)
        m.tick()
        assertEquals(SignalState.LIVE, m.state)
        assertEquals(null, m.reason)
    }

    @Test
    fun `tras irse la cámara hace falta stream nuevo`() {
        val m = SignalMonitor(now)
        live(m)
        m.peerLeft("cam")
        m.cameraJoined("cam2")
        m.beat("cam2", streaming = true)
        m.tick()
        assertEquals(SignalState.LOST, m.state)
        assertEquals(true, m.streamArrived("cam2"))
        m.tick()
        assertEquals(SignalState.LIVE, m.state)
        assertEquals("cam2", m.cameraId)
    }

    @Test
    fun `ignora una segunda cámara`() {
        val m = SignalMonitor(now)
        live(m)
        m.cameraJoined("otra")
        assertEquals(false, m.streamArrived("otra"))
        m.beat("otra", streaming = false)
        m.tick()
        assertEquals(SignalState.LIVE, m.state)
        assertEquals("cam", m.cameraId)
    }

    @Test
    fun `que se vaya un espectador no afecta`() {
        val m = SignalMonitor(now)
        live(m)
        m.peerLeft("visor")
        assertEquals(SignalState.LIVE, m.state)
    }

    @Test
    fun `búsqueda larga`() {
        val m = SignalMonitor(now)
        t = 29999
        m.tick()
        assertEquals(false, m.searchingTooLong)
        t = 30000
        m.tick()
        assertEquals(true, m.searchingTooLong)
        assertEquals(SignalState.SEARCHING, m.state)
    }

    @Test
    fun `onChange solo avisa en los cambios`() {
        val m = SignalMonitor(now)
        val calls = ArrayList<Pair<SignalState, LostReason?>>()
        m.onChange { state, reason -> calls.add(state to reason) }
        live(m)
        m.tick()
        m.tick()
        m.tick()
        assertEquals(listOf<Pair<SignalState, LostReason?>>(SignalState.LIVE to null), calls)
    }

    // Secuencias que la lista del plan no recoge.

    @Test
    fun `buscando nunca pasa a sin señal`() {
        val m = SignalMonitor(now)
        m.cameraJoined("cam")
        m.beat("cam", streaming = false)
        m.tick()
        t = 60000
        m.tick()
        m.peerLeft("cam")
        assertEquals(SignalState.SEARCHING, m.state)
        assertEquals(null, m.cameraId)
        assertEquals(true, m.searchingTooLong)
    }

    @Test
    fun `un latido antes del saludo no cuenta`() {
        val m = SignalMonitor(now)
        m.beat("cam", streaming = true)
        m.cameraJoined("cam")
        m.streamArrived("cam")
        m.tick()
        assertEquals(SignalState.SEARCHING, m.state)
        t = 2000
        m.beat("cam", streaming = true)
        assertEquals(SignalState.LIVE, m.state)
    }

    @Test
    fun `un stream que llega antes del saludo cuenta cuando saluda`() {
        val m = SignalMonitor(now)
        assertEquals(false, m.streamArrived("cam")) // aún no es la cámara elegida
        m.cameraJoined("cam")
        m.beat("cam", streaming = true)
        assertEquals(SignalState.LIVE, m.state)
    }

    @Test
    fun `con dos cámaras, si se va la elegida, sin señal y luego la otra`() {
        val m = SignalMonitor(now)
        live(m)
        m.cameraJoined("otra")
        m.streamArrived("otra")
        m.beat("otra", streaming = true)
        m.peerLeft("cam")
        assertEquals(SignalState.LOST, m.state)
        assertEquals(LostReason.CAMERA_LEFT, m.reason)
        assertEquals("otra", m.cameraId)
        t = 2000
        m.beat("otra", streaming = true)
        assertEquals(SignalState.LIVE, m.state)
    }

    @Test
    fun `el motivo se actualiza dentro de sin señal y avisa del cambio`() {
        val m = SignalMonitor(now)
        val calls = ArrayList<Pair<SignalState, LostReason?>>()
        m.onChange { state, reason -> calls.add(state to reason) }
        live(m)
        t = 7999
        m.tick()
        t = 8000
        m.tick()
        t = 9000
        m.beat("cam", streaming = false)
        assertEquals(LostReason.CAMERA_STOPPED, m.reason)
        assertEquals(listOf(SignalState.LIVE to null, SignalState.LOST to LostReason.NO_BEAT, SignalState.LOST to LostReason.CAMERA_STOPPED), calls)
    }

    @Test
    fun `un saludo repetido de la cámara elegida no reinicia nada`() {
        val m = SignalMonitor(now)
        live(m)
        m.cameraJoined("cam")
        m.tick()
        assertEquals(SignalState.LIVE, m.state)
    }

    // Al reanudarse la página tras estar congelada (iPhone bloqueado), los latidos en cola pueden
    // llegar después del primer tick(): una prórroga, una sola vez, hasta el siguiente latido.

    @Test
    fun `reanudar tras congelarse con latidos en cola no alarma`() {
        val m = SignalMonitor(now)
        live(m)
        t = 60000
        m.tick()
        assertEquals(SignalState.LIVE, m.state)
        m.beat("cam", streaming = true)
        m.tick()
        assertEquals(SignalState.LIVE, m.state)
    }

    @Test
    fun `reanudar sin latidos alarma al agotar la prórroga`() {
        val m = SignalMonitor(now)
        live(m)
        t = 60000
        m.tick()
        assertEquals(SignalState.LIVE, m.state)
        t = 64999
        m.tick()
        assertEquals(SignalState.LIVE, m.state)
        t = 65000
        m.tick()
        assertEquals(SignalState.LOST, m.state)
        assertEquals(LostReason.NO_BEAT, m.reason)
    }

    @Test
    fun `ticks muy espaciados sin latidos no posponen indefinidamente`() {
        val m = SignalMonitor(now)
        live(m)
        t = 60000
        m.tick()
        assertEquals(SignalState.LIVE, m.state)
        t = 120000
        m.tick()
        assertEquals(SignalState.LOST, m.state)
        assertEquals(LostReason.NO_BEAT, m.reason)
    }

    @Test
    fun `la prórroga se rearma con un latido`() {
        val m = SignalMonitor(now)
        live(m)
        t = 60000
        m.tick()
        m.beat("cam", streaming = true)
        t = 120000
        m.tick()
        assertEquals(SignalState.LIVE, m.state)
        t = 125000
        m.tick()
        assertEquals(SignalState.LOST, m.state)
        assertEquals(LostReason.NO_BEAT, m.reason)
    }

    @Test
    fun `la prórroga no retrasa que la cámara se vaya`() {
        val m = SignalMonitor(now)
        live(m)
        t = 60000
        m.tick()
        m.peerLeft("cam")
        assertEquals(SignalState.LOST, m.state)
        assertEquals(LostReason.CAMERA_LEFT, m.reason)
    }

    @Test
    fun `la prórroga no retrasa un latido de cámara parada`() {
        val m = SignalMonitor(now)
        live(m)
        t = 60000
        m.tick()
        m.beat("cam", streaming = false)
        m.tick()
        assertEquals(SignalState.LOST, m.state)
        assertEquals(LostReason.CAMERA_STOPPED, m.reason)
    }

    @Test
    fun `sin reanudar no hay prórroga, con ticks cada segundo, alarma a los 8 s`() {
        val m = SignalMonitor(now)
        live(m)
        for (at in 1000L until 8000L step 1000L) { t = at; m.tick() }
        assertEquals(SignalState.LIVE, m.state)
        t = 8000
        m.tick()
        assertEquals(SignalState.LOST, m.state)
        assertEquals(LostReason.NO_BEAT, m.reason)
    }

    @Test
    fun `en sin señal no hay prórroga al reanudar`() {
        val m = SignalMonitor(now)
        live(m)
        m.beat("cam", streaming = false)
        t = 60000
        m.tick()
        assertEquals(SignalState.LOST, m.state)
        assertEquals(LostReason.NO_BEAT, m.reason)
    }

    @Test
    fun `cameraStopped, la cámara encontrada dice que no emite mientras se busca`() {
        val m = SignalMonitor(now)
        assertEquals(false, m.cameraStopped)
        m.cameraJoined("cam")
        m.beat("cam", streaming = false)
        m.tick()
        assertEquals(SignalState.SEARCHING, m.state)
        assertEquals(true, m.cameraStopped)
        m.beat("cam", streaming = true)
        assertEquals(false, m.cameraStopped)
        // Fuera de "buscando" no cuenta: ahí lo dice el motivo de "sin señal".
        m.streamArrived("cam")
        m.beat("cam", streaming = false)
        live(m)
        m.beat("cam", streaming = false)
        assertEquals(SignalState.LOST, m.state)
        assertEquals(false, m.cameraStopped)
    }
}
