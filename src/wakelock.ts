// Mantiene la pantalla encendida con Screen Wake Lock. El navegador suelta el bloqueo
// cuando la página pasa a segundo plano, así que hay que pedirlo otra vez al volver.
// Lo usan la cámara y el espectador.

// addEventListener('release') existe en WakeLockSentinel: avisa cuando el navegador lo suelta.
type Sentinel = { release(): Promise<void>; addEventListener?(type: 'release', listener: () => void): void }
export type WakeDeps = { request: (() => Promise<Sentinel>) | null; isVisible: () => boolean }

export class WakeKeeper {
  private sentinel: Sentinel | null = null
  private wanted = false
  // Sube cada vez que cambia `sentinel`. Un intento que falla solo suelta el bloqueo si sigue siendo el
  // que había cuando empezó: si mientras tanto otro acquire() consiguió uno, ese se queda.
  private generation = 0

  constructor(private readonly deps: WakeDeps) {}

  get supported(): boolean {
    return this.deps.request !== null
  }

  // Si ahora mismo tenemos el bloqueo (el navegador no lo ha soltado).
  get held(): boolean {
    return this.sentinel !== null
  }

  // false si no hay soporte o el navegador lo niega; nunca lanza.
  async acquire(): Promise<boolean> {
    const request = this.deps.request
    if (!request) return false
    this.wanted = true
    const startedAt = this.generation
    let fresh: Sentinel
    try {
      fresh = await request()
    } catch {
      // Sin bloqueo: el anterior, si lo había, ya no cuenta (al volver a primer plano el
      // navegador lo soltó). Salvo que otro intento haya conseguido uno nuevo mientras tanto.
      if (this.generation !== startedAt) return false
      const previous = this.sentinel
      this.setSentinel(null)
      if (previous) await quietRelease(previous)
      return false
    }
    if (!this.wanted) {
      // release() llegó mientras esperábamos: no nos quedamos con este bloqueo.
      await quietRelease(fresh)
      return false
    }
    fresh.addEventListener?.('release', () => {
      if (this.sentinel === fresh) this.setSentinel(null)
    })
    const previous = this.sentinel
    this.setSentinel(fresh)
    if (previous) await quietRelease(previous)
    return true
  }

  private setSentinel(next: Sentinel | null): void {
    this.sentinel = next
    this.generation++
  }

  async onVisibilityChange(): Promise<void> {
    if (this.wanted && this.deps.isVisible()) await this.acquire()
  }

  async release(): Promise<void> {
    this.wanted = false
    const held = this.sentinel
    this.setSentinel(null)
    if (held) await quietRelease(held)
  }
}

async function quietRelease(sentinel: Sentinel): Promise<void> {
  try {
    await sentinel.release()
  } catch {
    /* ya estaba suelto */
  }
}
