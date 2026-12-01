// Nivel de ruido del audio que llega, y el brillo del vídeo. Las decisiones son puras; attachMeter
// es la única parte con Web Audio.

export const BRIGHTNESS_MIN = 100 // porcentaje
export const BRIGHTNESS_MAX = 300
export const PEAK_WINDOW_MS = 10_000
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

// El máximo de los niveles de la última ventana (por defecto, 10 s).
export class PeakHold {
  private samples: { at: number; level: number }[] = []

  constructor(private readonly windowMs = PEAK_WINDOW_MS) {}

  push(level: number, now: number): number {
    this.samples.push({ at: now, level })
    this.samples = this.samples.filter((s) => now - s.at <= this.windowMs)
    return Math.max(...this.samples.map((s) => s.level))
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
