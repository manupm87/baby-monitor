// Night mode as seen from the viewer. The state always comes from the camera's beats (what it actually
// applied), never from what was requested. Pure: the clock is injected.

export const NIGHT_CONFIRM_MS = 6000

export class NightView {
  private shown = false
  private request: { on: boolean; at: number } | null = null

  constructor(private readonly now: () => number) {}

  // What the camera's last beat says.
  get on(): boolean {
    return this.shown
  }

  // A press of the button: asks for the opposite of what is shown. Returns what was requested.
  ask(): boolean {
    const on = !this.shown
    this.request = { on, at: this.now() }
    return on
  }

  // true if this beat confirms a request from this viewer (only the first time).
  beat(night: boolean): boolean {
    this.shown = night
    // What was requested is now shown: stop waiting (and clear the warning if it had appeared).
    if (!this.request || this.request.on !== night) return false
    this.request = null
    return true
  }

  // Another camera (or none): off and with nothing pending, until its first beat.
  reset(): void {
    this.shown = false
    this.request = null
  }

  // NIGHT_CONFIRM_MS after the request, the beats still don't show what was requested.
  get unsupported(): boolean {
    return this.request !== null && this.now() - this.request.at >= NIGHT_CONFIRM_MS
  }
}

// The brightness raised by this viewer's night mode, and the previous one to return to. Pure.
// raise(): the brightness to use when the night mode requested here is confirmed (at least `night`); if it
// raises it, it remembers the previous one (the first, if it rises twice without ending). end(): night mode
// ended; the brightness to return to, only once, or null if it wasn't raised.
export class NightBoost {
  private before: number | null = null

  constructor(private readonly night: number) {}

  raise(current: number): number {
    if (current >= this.night) return current
    this.before ??= current
    return this.night
  }

  end(): number | null {
    const before = this.before
    this.before = null
    return before
  }
}
