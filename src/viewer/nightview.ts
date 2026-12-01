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

  beat(night: boolean): void {
    this.shown = night
    // Ya se ve lo pedido: deja de esperar (y quita el aviso si había salido).
    if (this.request && this.request.on === night) this.request = null
  }

  // Pasados NIGHT_CONFIRM_MS desde la petición, los latidos aún no muestran lo pedido.
  get unsupported(): boolean {
    return this.request !== null && this.now() - this.request.at >= NIGHT_CONFIRM_MS
  }
}
