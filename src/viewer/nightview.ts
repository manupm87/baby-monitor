// Modo noche visto desde el espectador. El estado sale siempre de los latidos de la cámara (lo que
// de verdad aplicó), nunca de lo que se pidió. Pura: el reloj se inyecta.

export const NIGHT_CONFIRM_MS = 6000

export class NightView {
  private shown = false
  private request: { on: boolean; at: number } | null = null

  constructor(private readonly now: () => number) {}

  // Lo que dice el último latido de la cámara.
  get on(): boolean {
    return this.shown
  }

  // Una pulsación del botón: pide lo contrario de lo que se ve. Devuelve lo pedido.
  ask(): boolean {
    const on = !this.shown
    this.request = { on, at: this.now() }
    return on
  }

  // true si este latido confirma una petición de este espectador (solo la primera vez).
  beat(night: boolean): boolean {
    this.shown = night
    // Ya se ve lo pedido: deja de esperar (y quita el aviso si había salido).
    if (!this.request || this.request.on !== night) return false
    this.request = null
    return true
  }

  // Otra cámara (o ninguna): apagado y sin nada pendiente, hasta su primer latido.
  reset(): void {
    this.shown = false
    this.request = null
  }

  // Pasados NIGHT_CONFIRM_MS desde la petición, los latidos aún no muestran lo pedido.
  get unsupported(): boolean {
    return this.request !== null && this.now() - this.request.at >= NIGHT_CONFIRM_MS
  }
}

// El brillo que sube el modo noche de este espectador, y el de antes para volver a él. Pura.
// raise(): el brillo que toca al confirmarse el modo noche pedido aquí (al menos `night`); si lo sube,
// recuerda el de antes (el primero, si sube dos veces sin terminar). end(): el modo noche terminó; el
// brillo al que volver, una sola vez, o null si no se subió.
export class NightBoost {
  private before: number | null = null

  constructor(private readonly night: number) {}

  raise(current: number): number {
    if (current >= this.night) return current
    this.before ??= current
    return this.night
  }

  end(): number | null {
    const before = this.before
    this.before = null
    return before
  }
}
