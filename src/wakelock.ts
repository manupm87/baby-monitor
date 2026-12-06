// Keeps the screen on with Screen Wake Lock. The browser releases the lock when the page goes
// to the background, so it has to be requested again on return.
// Used by the camera and the viewer.

// addEventListener('release') exists on WakeLockSentinel: it fires when the browser releases it.
type Sentinel = { release(): Promise<void>; addEventListener?(type: 'release', listener: () => void): void }
export type WakeDeps = { request: (() => Promise<Sentinel>) | null; isVisible: () => boolean }

export class WakeKeeper {
  private sentinel: Sentinel | null = null
  private wanted = false
  // Goes up every time `sentinel` changes. A failed attempt only drops the lock if it is still the one
  // there was when it started: if another acquire() got one in the meantime, that one stays.
  private generation = 0

  constructor(private readonly deps: WakeDeps) {}

  get supported(): boolean {
    return this.deps.request !== null
  }

  // Whether we hold the lock right now (the browser hasn't released it).
  get held(): boolean {
    return this.sentinel !== null
  }

  // false if unsupported or the browser refuses it; never throws.
  async acquire(): Promise<boolean> {
    const request = this.deps.request
    if (!request) return false
    this.wanted = true
    const startedAt = this.generation
    let fresh: Sentinel
    try {
      fresh = await request()
    } catch {
      // No lock: the previous one, if any, no longer counts (on returning to the foreground the
      // browser released it). Unless another attempt got a new one in the meantime.
      if (this.generation !== startedAt) return false
      const previous = this.sentinel
      this.setSentinel(null)
      if (previous) await quietRelease(previous)
      return false
    }
    if (!this.wanted) {
      // release() came while we were waiting: we don't keep this lock.
      await quietRelease(fresh)
      return false
    }
    fresh.addEventListener?.('release', () => {
      if (this.sentinel === fresh) this.setSentinel(null)
    })
    const previous = this.sentinel
    this.setSentinel(fresh)
    if (previous) await quietRelease(previous)
    return true
  }

  private setSentinel(next: Sentinel | null): void {
    this.sentinel = next
    this.generation++
  }

  async onVisibilityChange(): Promise<void> {
    if (this.wanted && this.deps.isVisible()) await this.acquire()
  }

  async release(): Promise<void> {
    this.wanted = false
    const held = this.sentinel
    this.setSentinel(null)
    if (held) await quietRelease(held)
  }
}

async function quietRelease(sentinel: Sentinel): Promise<void> {
  try {
    await sentinel.release()
  } catch {
    /* already released */

  }
}
