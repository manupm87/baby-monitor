// Línea de diagnóstico de la captura en la pantalla de la cámara: qué ve el vigilante cada segundo
// y por qué reinició la captura. Es salida técnica, para averiguar fallos que solo pasan en un iPhone.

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

const KIND_NAME: Record<'video' | 'audio', string> = { video: 'vídeo', audio: 'audio' }

const describeTracks = (tracks: readonly TrackInfo[], kind: 'video' | 'audio'): string[] => {
  const mine = tracks.filter((t) => t.kind === kind)
  if (mine.length === 0) return [`sin ${KIND_NAME[kind]}`]
  return mine.map(
    (t) => `${KIND_NAME[kind]} ${t.readyState}${t.muted ? ', silenciada' : ''}${t.enabled ? '' : ', desactivada'}`,
  )
}

export function describeCapture(d: CaptureDiag): string {
  let restarts = `reinicios ${d.restarts}`
  if (d.restarts > 0)
    restarts += ` (último: ${d.lastReason ?? '?'}${d.lastError ? `, error ${d.lastError}` : ''})`
  const parts = [
    `Captura: t=${d.time.toFixed(1)} s`,
    `vista previa ${d.paused ? 'en pausa' : 'reproduciendo'} (${d.videoReady})`,
    ...describeTracks(d.tracks, 'video'),
    ...describeTracks(d.tracks, 'audio'),
    `vigilante ${d.watchdogOk ? 'OK' : 'PARADO'}`,
    restarts,
  ]
  if (!d.visible) parts.push('en segundo plano')
  return parts.join(' · ')
}
