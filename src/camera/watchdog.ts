// Decide si la captura sigue viva: el tiempo de la vista previa tiene que cambiar
// al menos una vez cada STALL_MS, y ninguna pista puede haber terminado.
export const STALL_MS = 5000

export class CaptureWatchdog {
  private lastTime: number | null = null
  private lastChangeAt: number
  private ended = false

  constructor(private readonly now: () => number) {
    this.lastChangeAt = now()
  }

  // Se llama cada segundo con video.currentTime de la vista previa.
  // Cuenta como avance cualquier cambio, no solo una subida: tras un getUserMedia nuevo
  // el tiempo vuelve a empezar cerca de cero.
  frame(mediaTime: number): void {
    if (mediaTime !== this.lastTime) {
      this.lastTime = mediaTime
      this.lastChangeAt = this.now()
    }
  }

  trackEnded(): void {
    this.ended = true
  }

  // Tras un getUserMedia nuevo: empieza a contar de cero con el stream nuevo.
  restarted(): void {
    this.ended = false
    this.lastTime = null
    this.lastChangeAt = this.now()
  }

  get ok(): boolean {
    return !this.ended && this.now() - this.lastChangeAt < STALL_MS
  }
}

export type TrackState = { kind: string; readyState: string; muted: boolean }

// La captura solo está viva con una pista de vídeo y otra de audio, ninguna terminada ni
// silenciada. iOS silencia (mute) las pistas durante una llamada, Siri o la app Cámara, sin
// terminarlas; y un monitor que envía imagen sin sonido también falla en silencio.
export function tracksAlive(tracks: readonly TrackState[]): boolean {
  const usable = (kind: string) => tracks.some((t) => t.kind === kind)
  return usable('video') && usable('audio') && tracks.every((t) => t.readyState === 'live' && !t.muted)
}
