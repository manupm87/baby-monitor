// Capture diagnostic line on the camera screen: what the watchdog sees every second and why it
// restarted the capture. Technical output, to track down failures that only happen on an iPhone.

import { T, fill } from '../texts'

// The reasons are internal codes (like the keys of T); their text is 'restart <reason>'.
export type TrackInfo = { kind: string; readyState: string; muted: boolean; enabled: boolean }
export type RestartReason = 'track ended' | 'track muted' | 'no new frames' | 'missing track'
export type CaptureDiag = {
  time: number // preview.currentTime
  paused: boolean // preview.paused
  videoReady: number // preview.readyState (0–4)
  tracks: readonly TrackInfo[]
  watchdogOk: boolean
  restarts: number // automatic restarts since the screen was mounted (not camera switches)
  lastReason: RestartReason | null
  lastError: string | null // name of the last getUserMedia error in a restart
  visible: boolean // document.visibilityState === 'visible'
}

// Why the watchdog asks for a restart, given the tracks as they were before stopping them.
// Same order of checks as tracksAlive (watchdog.ts); if the tracks are fine, the preview's time
// didn't move forward.
export function restartReason(tracks: readonly TrackInfo[]): RestartReason {
  const has = (kind: string) => tracks.some((t) => t.kind === kind)
  if (!has('video') || !has('audio')) return 'missing track'
  if (tracks.some((t) => t.readyState !== 'live')) return 'track ended'
  if (tracks.some((t) => t.muted)) return 'track muted'
  return 'no new frames'
}

// The words come from the dictionary (T); the track state (`live`, `ended`) goes as the browser gives it.

const kindName = (kind: 'video' | 'audio') => T[kind === 'video' ? 'diag track video' : 'diag track audio']

const describeTracks = (tracks: readonly TrackInfo[], kind: 'video' | 'audio'): string[] => {
  const mine = tracks.filter((t) => t.kind === kind)
  if (mine.length === 0) return [fill(T['diag no track'], { track: kindName(kind) })]
  return mine.map((t) =>
    [`${kindName(kind)} ${t.readyState}`, ...(t.muted ? [T['diag muted']] : []), ...(t.enabled ? [] : [T['diag disabled']])].join(', '),
  )
}

export function describeCapture(d: CaptureDiag): string {
  let restarts = fill(T['diag restarts'], { n: d.restarts })
  if (d.restarts > 0) {
    const last = fill(T['diag last'], { reason: d.lastReason ? T[`restart ${d.lastReason}`] : '?' })
    restarts += ` (${last}${d.lastError ? `, ${fill(T['diag error'], { name: d.lastError })}` : ''})`
  }
  const parts = [
    fill(T['diag capture'], { t: d.time.toFixed(1) }),
    fill(T[d.paused ? 'diag preview paused' : 'diag preview playing'], { n: d.videoReady }),
    ...describeTracks(d.tracks, 'video'),
    ...describeTracks(d.tracks, 'audio'),
    T[d.watchdogOk ? 'diag watchdog ok' : 'diag watchdog stopped'],
    restarts,
  ]
  if (!d.visible) parts.push(T['diag background'])
  return parts.join(' · ')
}
