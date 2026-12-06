package dtl.babymon.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class CameraArbiterTest {
    private val a = "a000000000000000"
    private val b = "b000000000000000"

    private fun camera(id: String, streaming: Boolean) = Hello(Role.CAMERA, id, streaming = streaming)

    @Test
    fun `si una emite y la otra no, cede la que no emite, tenga el id que tenga`() {
        assertTrue(CameraArbiter.mustYield(me = camera(a, false), other = camera(b, true)))
        assertFalse(CameraArbiter.mustYield(me = camera(b, true), other = camera(a, false)))
        assertTrue(CameraArbiter.mustYield(me = camera(b, false), other = camera(a, true)))
        assertFalse(CameraArbiter.mustYield(me = camera(a, true), other = camera(b, false)))
    }

    @Test
    fun `si las dos emiten, o ninguna, cede la de id mayor`() {
        for (streaming in listOf(true, false)) {
            assertTrue(CameraArbiter.mustYield(me = camera(b, streaming), other = camera(a, streaming)))
            assertFalse(CameraArbiter.mustYield(me = camera(a, streaming), other = camera(b, streaming)))
        }
    }

    @Test
    fun `los id se comparan como texto, que en hex es compararlos como números`() {
        assertTrue(CameraArbiter.mustYield(me = camera("00000000000000a0", true), other = camera("000000000000009f", true)))
        assertTrue(CameraArbiter.mustYield(me = camera("fedcba9876543210", true), other = camera("0123456789abcdef", true)))
    }

    @Test
    fun `las dos llegan siempre a la misma conclusión, cede exactamente una`() {
        val cameras = listOf(camera(a, true), camera(a, false), camera(b, true), camera(b, false))
        for (x in cameras) for (y in cameras) {
            if (x.id == y.id) continue
            assertEquals(1, listOf(CameraArbiter.mustYield(x, y), CameraArbiter.mustYield(y, x)).count { it }, "$x, $y")
        }
    }

    @Test
    fun `la regla es entre dos cámaras`() {
        val viewer = Hello(Role.VIEWER, a)
        assertFailsWith<IllegalArgumentException> { CameraArbiter.mustYield(camera(b, true), viewer) }
        assertFailsWith<IllegalArgumentException> { CameraArbiter.mustYield(viewer, camera(b, true)) }
    }
}
