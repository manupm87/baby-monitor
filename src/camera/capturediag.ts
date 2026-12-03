// Línea de diagnóstico de la captura en la pantalla de la cámara: qué ve el vigilante cada segundo
// y por qué reinició la captura. Es salida técnica, para averiguar fallos que solo pasan en un iPhone.

import { T, fill } from '../texts'

// Los motivos son códigos internos (en español, como las claves de T); su texto es 'reinicio <motivo>'.
export type TrackInfo = { kind: string; readyState: string; muted: boolean; enabled: boolean }
export type RestartReason = 'pista terminada' | 'pista silenciada' | 'sin avance de imagen' | 'falta una pista'
export type CaptureDiag = {
  time: number // preview.currentTime
  paused: boolean // preview.paused
  videoReady: number // preview.readyState (0–4)
  tracks: readonly TrackInfo[]
  watchdogOk: boolean
  restarts: number // reinicios automáticos desde que se montó la pantalla (no los cambios de cámara)
  lastReason: RestartReason | null
  lastError: string | null // nombre del último error de getUserMedia en un reinicio
  visible: boolean // document.visibilityState === 'visible'
}

// Por qué el vigilante pide un reinicio, con las pistas tal como estaban antes de pararlas.
// Mismo orden de comprobación que tracksAlive (watchdog.ts); si las pistas están bien, es que
// el tiempo de la vista previa no avanzó.
export function restartReason(tracks: readonly TrackInfo[]): RestartReason {
  const has = (kind: string) => tracks.some((t) => t.kind === kind)
  if (!has('video') || !has('audio')) return 'falta una pista'
  if (tracks.some((t) => t.readyState !== 'live')) return 'pista terminada'
  if (tracks.some((t) => t.muted)) return 'pista silenciada'
  return 'sin avance de imagen'
}

// Las palabras salen del diccionario (T); el estado de la pista (`live`, `ended`) va tal cual lo da el navegador.
const kindName = (kind: 'video' | 'audio') => T[kind === 'video' ? 'diag pista vídeo' : 'diag pista audio']

const describeTracks = (tracks: readonly TrackInfo[], kind: 'video' | 'audio'): string[] => {
  const mine = tracks.filter((t) => t.kind === kind)
  if (mine.length === 0) return [fill(T['diag sin pista'], { pista: kindName(kind) })]
  return mine.map((t) =>
    [`${kindName(kind)} ${t.readyState}`, ...(t.muted ? [T['diag silenciada']] : []), ...(t.enabled ? [] : [T['diag desactivada']])].join(', '),
  )
}

export function describeCapture(d: CaptureDiag): string {
  let restarts = fill(T['diag reinicios'], { n: d.restarts })
  if (d.restarts > 0) {
    const last = fill(T['diag último'], { motivo: d.lastReason ? T[`reinicio ${d.lastReason}`] : '?' })
    restarts += ` (${last}${d.lastError ? `, ${fill(T['diag error'], { nombre: d.lastError })}` : ''})`
  }
  const parts = [
    fill(T['diag captura'], { t: d.time.toFixed(1) }),
    fill(T[d.paused ? 'diag vista previa en pausa' : 'diag vista previa reproduciendo'], { n: d.videoReady }),
    ...describeTracks(d.tracks, 'video'),
    ...describeTracks(d.tracks, 'audio'),
    T[d.watchdogOk ? 'diag vigilante ok' : 'diag vigilante parado'],
    restarts,
  ]
  if (!d.visible) parts.push(T['diag segundo plano'])
  return parts.join(' · ')
}
