// What the viewer screen shows and whether the alarm sounds. Pure: the screen passes in what it knows
// and calls it on every render().
// A lost signal must never look like "the baby is asleep": besides what the monitor says, if this
// phone's sound has been inaudible for AUDIO_LOST_MS while the camera is live (a call, another app,
// Siri), that is a loss too: red screen and alarm.

import { T } from '../texts'
import type { LostReason, SignalState } from './monitor'

export const AUDIO_LOST_MS = 5000
// Silence is only forgotten after being audible for this long without a break: sound that comes and goes
// (play() accepted and then paused again by the system) can't reset the AUDIO_LOST_MS count.
export const AUDIO_OK_MS = 2000

// How long the current stream has been inaudible, with the clock injected. The screen tells it when it
// starts and stops being audible (play() resolved or the `playing` event; the `pause` event), and calls
// reset() with every new stream (which starts inaudible).
export class AudioWatch {
  private silentSince: number | null
  private audibleSince: number | null = null

  constructor(private readonly now: () => number) {
    this.silentSince = now()
  }

  reset(): void {
    this.silentSince = this.now()
    this.audibleSince = null
  }

  audible(on: boolean): void {
    const t = this.now()
    this.settle(t)
    if (on) this.audibleSince ??= t
    else {
      this.audibleSince = null
      this.silentSince ??= t
    }
  }

  silentMs(): number {
    const t = this.now()
    this.settle(t)
    return this.silentSince === null ? 0 : t - this.silentSince
  }

  // Audible for AUDIO_OK_MS without a break: the earlier silence no longer counts.
  private settle(t: number): void {
    if (this.audibleSince !== null && t - this.audibleSince >= AUDIO_OK_MS) this.silentSince = null
  }
}

export type LiveInput = {
  state: SignalState
  reason: LostReason | null
  hasStream: boolean // there is a stream from the chosen camera in the <audio>
  started: boolean // the <audio>'s play() resolved at some point with that stream
  audible: boolean // audible now (play() resolved or `playing`, and no `pause` since)
  silentMs: number // AudioWatch.silentMs()
  needsTap: boolean // play() was rejected: a tap is needed
  searchingTooLong: boolean
  cameraStopped: boolean // searching, and the camera found says it isn't streaming
}

export type LiveView = {
  status: string
  lost: boolean // red alert
  reason: string | null // reason for the red alert
  tap: boolean // "Tap to view" button
  alarm: boolean
  longSearch: boolean // Wi-Fi advice after searching for a long time
  info: string | null // informational notice while searching (no alarm)
}

export function liveStatus(i: LiveInput): LiveView {
  const audible = i.hasStream && i.audible
  // While audible, the button isn't needed (a late rejection of another play() doesn't count).
  const tap = i.hasStream && i.needsTap && !audible
  const base = { tap, longSearch: false, info: null }
  if (i.state === 'no-signal')
    return { ...base, status: '', lost: true, reason: i.reason ? T[`reason ${i.reason}`] : null, alarm: true }
  if (i.state === 'searching') {
    // If the camera is there and says it isn't streaming, the problem isn't the Wi-Fi: say so, with no alarm.
    const info = i.cameraStopped ? T['reason camera-stopped'] : null
    const longSearch = i.searchingTooLong && !i.cameraStopped
    return { ...base, status: T['viewer searching'], lost: false, reason: null, alarm: false, longSearch, info }
  }
  if (i.hasStream && i.silentMs >= AUDIO_LOST_MS)
    return { ...base, status: '', lost: true, reason: T['reason sound-stopped'], alarm: true }
  if (audible) return { ...base, status: T['viewer live'], lost: false, reason: null, alarm: false }
  // Not a loss yet: with the button showing, no text is needed; if the system stopped it, say so
  // (not "Looking for the camera…": the camera is there); if it hasn't started playing yet, keep searching.
  const status = tap ? '' : i.started ? T['viewer no sound'] : T['viewer searching']
  return { ...base, status, lost: false, reason: null, alarm: false }
}

// The alarm for a red episode. Every new reason (also within the same episode) sounds again even if the
// previous one was silenced. "Silence alarm" only silences the current reason.
export class AlarmLatch {
  private key: string | null = null
  private quiet = false

  // `key`: the reason for the red alert, or null with no alert. Returns whether the alarm should sound.
  update(key: string | null): boolean {
    if (key !== this.key) {
      this.key = key
      this.quiet = false
    }
    return key !== null && !this.quiet
  }

  silence(): void {
    this.quiet = true
  }

  get silenced(): boolean {
    return this.quiet
  }
}
