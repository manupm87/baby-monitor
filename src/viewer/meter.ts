// Noise level of the incoming audio, and the video brightness. The decisions are pure; attachMeter is the
// only part that uses Web Audio.

export const BRIGHTNESS_MIN = 100 // percent
export const BRIGHTNESS_MAX = 300
export const HISTORY_SLOTS = 24 // sound bars: 24 × 500 ms = 12 s
export const HISTORY_SLOT_MS = 500
const FFT_SIZE = 2048
const SAMPLE_EVERY_MS = 100 // 10 times per second
const FLOOR_DB = -60
// 0..1: -60 dBFS (or less) is 0 and 0 dBFS is 1, on a decibel scale.
export function rmsLevel(samples: Float32Array): number {
  if (samples.length === 0) return 0
  let sum = 0
  for (const s of samples) sum += s * s
  const rms = Math.sqrt(sum / samples.length)
  if (rms === 0) return 0
  const level = (20 * Math.log10(rms) - FLOOR_DB) / -FLOOR_DB
  return Math.min(1, Math.max(0, level))
}

// Measures the stream with an AnalyserNode without connecting it to the output (the sound already plays
// through the <audio>). Call it with the <audio> already playing: in Chrome, a source for a remote stream
// created earlier stays silent. Returns the function that releases everything.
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

// Short level history for the bars: `slots` slots of `slotMs` (by default 24 × 500 ms = 12 s), from the
// oldest to the current one, each with the maximum of its window (0 if there were no samples). The windows
// are anchored to `now`: the last one is (now - slotMs, now]; a gap without samples shifts the history.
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

// The brightness stored in localStorage, clamped to the range; the minimum (no change) if absent or invalid.
export function parseBrightness(raw: string | null): number {
  const n = raw === null || raw.trim() === '' ? NaN : Number(raw)
  if (!Number.isFinite(n)) return BRIGHTNESS_MIN
  return Math.min(BRIGHTNESS_MAX, Math.max(BRIGHTNESS_MIN, Math.round(n)))
}

// With the camera's night mode, more contrast as well: the dark image comes out very flat.
export function videoFilter(brightness: number, night: boolean): string {
  return night ? `brightness(${brightness}%) contrast(130%)` : `brightness(${brightness}%)`
}
