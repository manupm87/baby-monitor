// Decides whether the capture is still alive: the preview's time has to change
// at least once every STALL_MS, and no track may have ended.
export const STALL_MS = 5000

export class CaptureWatchdog {
  private lastTime: number | null = null
  private lastChangeAt: number
  private ended = false

  constructor(private readonly now: () => number) {
    this.lastChangeAt = now()
  }

  // Called every second with the preview's video.currentTime.
  // Any change counts as progress, not just an increase: after a new getUserMedia
  // the time starts again near zero.
  frame(mediaTime: number): void {
    if (mediaTime !== this.lastTime) {
      this.lastTime = mediaTime
      this.lastChangeAt = this.now()
    }
  }

  trackEnded(): void {
    this.ended = true
  }

  // After a new getUserMedia: start counting from zero with the new stream.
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

// The capture is only alive with a video track and an audio track, neither ended nor muted.
// iOS mutes the tracks during a call, Siri or the Camera app, without ending them; and a monitor
// that sends picture without sound also fails silently.

export function tracksAlive(tracks: readonly TrackState[]): boolean {
  const usable = (kind: string) => tracks.some((t) => t.kind === kind)
  return usable('video') && usable('audio') && tracks.every((t) => t.readyState === 'live' && !t.muted)
}
