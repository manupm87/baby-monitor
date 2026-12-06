// Night mode (experimental): in a dark room the only thing that really helps is exposing each frame
// for longer, and the camera can only do that with fewer frames per second. Pure.

import { T, fill } from '../texts'

export const NIGHT_FPS = 5
export const DAY_FPS = 15

type Range = { min: number; max: number }

// Capabilities the DOM types don't know yet (Image Capture and the like). Only in this module.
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
  // Each `advanced` set is applied whole or ignored: if one isn't supported, the others still apply.
  if (advanced.length > 0) constraints.advanced = advanced as MediaTrackConstraintSet[]
  return constraints
}

// applyConstraints resolving isn't enough: Chrome, for example, resolves and ignores frameRate if the
// same call carries exposure constraints. If the track reports its fps, they must be the ones asked for
// (with a margin for rounding); if it doesn't report them, the resolution is taken as is.
export function frameRateReached(settings: MediaTrackSettings, constraints: MediaTrackConstraints): boolean {
  const target = constraints.frameRate
  const actual = settings.frameRate
  if (typeof target !== 'number' || typeof actual !== 'number') return true
  return Math.abs(actual - target) < 1
}

export type NightDisplay = { pressed: boolean; label: 'night on' | 'night off'; warn: boolean }

// What the camera screen shows: the button and the line follow what is actually applied (the same as
// the beats say). The warning shows only if it is wanted, the last attempt has finished and it failed.
export function nightDisplay(s: { wanted: boolean; on: boolean; settled: boolean }): NightDisplay {
  return { pressed: s.on, label: s.on ? 'night on' : 'night off', warn: s.wanted && !s.on && s.settled }
}

const CONTROLS = ['frameRate', 'exposureCompensation', 'exposureMode', 'exposureTime', 'iso', 'torch', 'zoom', 'focusMode', 'whiteBalanceMode'] as const

const round = (n: number) => String(Math.round(n * 10) / 10)

const offered = (value: unknown): boolean =>
  Array.isArray(value) ? value.length > 0 : typeof value === 'boolean' ? value : isRecord(value)

// A line to see on the iPhone which controls its camera offers.

export function describeControls(caps: MediaTrackCapabilities | undefined): string {
  const c: Caps = caps ?? {}
  const names = CONTROLS.filter((name) => offered(c[name])).map((name) => {
    const r = name === 'frameRate' ? range(c.frameRate) : null
    return r ? `${name} ${round(r.min)}–${round(r.max)}` : name
  })
  return fill(T['camera controls'], { list: names.length > 0 ? names.join(', ') : T['controls none'] })
}
