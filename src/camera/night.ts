// Modo noche (experimental): en una habitación oscura lo único que ayuda de verdad es exponer más
// cada fotograma, y la cámara solo puede hacerlo con menos fotogramas por segundo. Puro.

import { T, fill } from '../texts'

export const NIGHT_FPS = 5
export const DAY_FPS = 15

type Range = { min: number; max: number }

// Capacidades que los tipos del DOM aún no conocen (Image Capture y similares). Solo en este módulo.
type Caps = {
  frameRate?: unknown
  exposureCompensation?: unknown
  exposureMode?: unknown
  exposureTime?: unknown
  iso?: unknown
  torch?: unknown
  zoom?: unknown
  focusMode?: unknown
  whiteBalanceMode?: unknown
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null

const range = (x: unknown): Range | null =>
  isRecord(x) && Number.isFinite(x.min) && Number.isFinite(x.max) && (x.min as number) <= (x.max as number)
    ? { min: x.min as number, max: x.max as number }
    : null

const clamp = (value: number, r: Range | null) => (r ? Math.min(r.max, Math.max(r.min, value)) : value)

const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : [])

export function nightConstraints(caps: MediaTrackCapabilities | undefined, on: boolean): MediaTrackConstraints {
  const c: Caps = caps ?? {}
  const compensation = range(c.exposureCompensation)
  const advanced: Record<string, unknown>[] = []
  if (on) {
    if (strings(c.exposureMode).includes('continuous')) advanced.push({ exposureMode: 'continuous' })
    if (compensation) advanced.push({ exposureCompensation: compensation.max })
  } else if (compensation) {
    advanced.push({ exposureCompensation: clamp(0, compensation) })
  }
  const constraints: MediaTrackConstraints = { frameRate: clamp(on ? NIGHT_FPS : DAY_FPS, range(c.frameRate)) }
  // Cada conjunto de `advanced` se aplica entero o se ignora: si uno no se admite, los demás siguen.
  if (advanced.length > 0) constraints.advanced = advanced as MediaTrackConstraintSet[]
  return constraints
}

// Que applyConstraints resuelva no basta: Chrome, p. ej., resuelve e ignora frameRate si en la misma
// llamada van restricciones de exposición. Si la pista informa de sus fps, tienen que ser los pedidos
// (con un margen para redondeos); si no informa, vale lo que resolvió.
export function frameRateReached(settings: MediaTrackSettings, constraints: MediaTrackConstraints): boolean {
  const target = constraints.frameRate
  const actual = settings.frameRate
  if (typeof target !== 'number' || typeof actual !== 'number') return true
  return Math.abs(actual - target) < 1
}

export type NightDisplay = { pressed: boolean; label: 'noche activado' | 'noche desactivado'; warn: boolean }

// Lo que enseña la pantalla de la cámara: el botón y la línea siguen a lo aplicado de verdad (lo mismo
// que dicen los latidos). El aviso sale solo si se quiere, el último intento ya terminó y no se consiguió.
export function nightDisplay(s: { wanted: boolean; on: boolean; settled: boolean }): NightDisplay {
  return { pressed: s.on, label: s.on ? 'noche activado' : 'noche desactivado', warn: s.wanted && !s.on && s.settled }
}

const CONTROLS = ['frameRate', 'exposureCompensation', 'exposureMode', 'exposureTime', 'iso', 'torch', 'zoom', 'focusMode', 'whiteBalanceMode'] as const

const round = (n: number) => String(Math.round(n * 10) / 10)

const offered = (value: unknown): boolean =>
  Array.isArray(value) ? value.length > 0 : typeof value === 'boolean' ? value : isRecord(value)

// Una línea para ver en el iPhone qué controles ofrece su cámara.
export function describeControls(caps: MediaTrackCapabilities | undefined): string {
  const c: Caps = caps ?? {}
  const names = CONTROLS.filter((name) => offered(c[name])).map((name) => {
    const r = name === 'frameRate' ? range(c.frameRate) : null
    return r ? `${name} ${round(r.min)}–${round(r.max)}` : name
  })
  return fill(T['controles cámara'], { lista: names.length > 0 ? names.join(', ') : T['controles ninguno'] })
}
