// Nivel de ruido del audio que llega, y el brillo del vídeo. Las decisiones son puras; attachMeter
// es la única parte con Web Audio.

export const BRIGHTNESS_MIN = 100 // porcentaje
export const BRIGHTNESS_MAX = 300
export const HISTORY_SLOTS = 24 // barras de sonido: 24 × 500 ms = 12 s
export const HISTORY_SLOT_MS = 500
const FFT_SIZE = 2048
const SAMPLE_EVERY_MS = 100 // 10 veces por segundo
const FLOOR_DB = -60
// 0..1: -60 dBFS (o menos) es 0 y 0 dBFS es 1, en escala de decibelios.
export function rmsLevel(samples: Float32Array): number {
  if (samples.length === 0) return 0
  let sum = 0
  for (const s of samples) sum += s * s
  const rms = Math.sqrt(sum / samples.length)
  if (rms === 0) return 0
  const level = (20 * Math.log10(rms) - FLOOR_DB) / -FLOOR_DB
  return Math.min(1, Math.max(0, level))
}

// Mide el stream con un AnalyserNode sin conectarlo a la salida (el sonido ya sale por el <audio>).
// Llamarla con el <audio> ya sonando: en Chrome, una fuente de un stream remoto creada antes se queda
// en silencio. Devuelve la función que lo suelta todo.
export function attachMeter(ctx: AudioContext, stream: MediaStream, onLevel: (level: number) => void): () => void {
  const source = ctx.createMediaStreamSource(stream)
  const analyser = ctx.createAnalyser()
  analyser.fftSize = FFT_SIZE
  source.connect(analyser)
  const samples = new Float32Array(analyser.fftSize)
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples)
    onLevel(rmsLevel(samples))
  }, SAMPLE_EVERY_MS)
  return () => {
    clearInterval(timer)
    source.disconnect()
    analyser.disconnect()
  }
}

// Historial corto del nivel para las barras: `slots` ranuras de `slotMs` (por defecto 24 × 500 ms = 12 s),
// de la más antigua a la actual, cada una con el máximo de su ventana (0 si no hubo muestras). Las
// ventanas van pegadas a `now`: la última es (now - slotMs, now]; un hueco sin muestras desplaza el
// historial.
export class LevelHistory {
  private samples: { at: number; level: number }[] = []

  constructor(
    private readonly slots = HISTORY_SLOTS,
    private readonly slotMs = HISTORY_SLOT_MS,
  ) {}

  push(level: number, now: number): readonly number[] {
    this.samples.push({ at: now, level })
    this.samples = this.samples.filter((s) => s.at <= now && now - s.at < this.slots * this.slotMs)
    const bars: number[] = Array(this.slots).fill(0)
    for (const s of this.samples) {
      const i = this.slots - 1 - Math.floor((now - s.at) / this.slotMs)
      bars[i] = Math.max(bars[i], s.level)
    }
    return bars
  }
}

// El brillo guardado en localStorage, dentro del rango; el mínimo (sin cambio) si no hay o no vale.
export function parseBrightness(raw: string | null): number {
  const n = raw === null || raw.trim() === '' ? NaN : Number(raw)
  if (!Number.isFinite(n)) return BRIGHTNESS_MIN
  return Math.min(BRIGHTNESS_MAX, Math.max(BRIGHTNESS_MIN, Math.round(n)))
}

// Con el modo noche de la cámara, además más contraste: la imagen oscura sale muy plana.
export function videoFilter(brightness: number, night: boolean): string {
  return night ? `brightness(${brightness}%) contrast(130%)` : `brightness(${brightness}%)`
}
