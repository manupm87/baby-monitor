package dtl.babymon.core

// Dos cámaras con el mismo código (docs/protocolo-apps.md, sección 10): con los dos `hola`, cada
// una decide lo mismo sobre cuál cede.
public object CameraArbiter {
    // Si `me` debe ceder ante `other`: cede la que no emite; si las dos emiten o ninguna, la de
    // `id` mayor, comparados como texto.
    public fun mustYield(me: Hello, other: Hello): Boolean {
        require(me.role == Role.CAMERA && other.role == Role.CAMERA) { "la regla es entre dos cámaras" }
        return if (me.streaming != other.streaming) me.streaming == false else me.id > other.id
    }
}
