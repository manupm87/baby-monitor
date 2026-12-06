// Is there a signal from the camera? A pure state machine: no DOM or timers, with the clock injected.
// A lost signal must never look like "the baby is asleep": from `live`, any doubt is `no-signal`.

export const BEAT_TIMEOUT_MS = 8000
export const SEARCH_TIMEOUT_MS = 30000
// A tick() arriving more than RESUME_GAP_MS after the previous one is a resume: the page was frozen or
// throttled (iPhone locked) and queued beats may arrive right after.
export const RESUME_GAP_MS = 3000
export const RESUME_GRACE_MS = 5000

export type SignalState = 'searching' | 'live' | 'no-signal'
export type LostReason = 'no-beat' | 'camera-stopped' | 'camera-left'

type Handler = (state: SignalState, reason: LostReason | null) => void

export class SignalMonitor {
  private readonly now: () => number
  private readonly since: number // start of the search
  private _state: SignalState = 'searching'
  private _reason: LostReason | null = null
  private _searchingTooLong = false
  private camera: string | null = null
  // Cameras that said hello, in order, and haven't left: if the chosen one leaves, the next one replaces
  // it (it won't say hello again).
  private readonly cameras: string[] = []
  // Peers a stream arrived from: it may arrive before their hello.
  private readonly streams = new Set<string>()
  private lastBeat: { at: number; captureOk: boolean } | null = null
  private lastTick: number
  // Grace period for "no beat" on resume: used up once used, and only a new beat re-arms it, so that
  // widely spaced ticks without beats never extend it endlessly.
  private graceArmed = true
  private graceUntil: number | null = null
  private handlers: Handler[] = []

  constructor(now: () => number) {
    this.now = now
    this.since = now()
    this.lastTick = this.since
  }

  get state(): SignalState {
    return this._state
  }

  get reason(): LostReason | null {
    return this._reason
  }

  get cameraId(): string | null {
    return this.camera
  }

  get searchingTooLong(): boolean {
    return this._searchingTooLong
  }

  // While searching: the chosen camera has already said in its last beat that it isn't streaming.
  get cameraStopped(): boolean {
    return this._state === 'searching' && this.lastBeat !== null && !this.lastBeat.captureOk
  }

  onChange(h: Handler): void {
    this.handlers.push(h)
  }

  cameraJoined(peerId: string): void {
    if (!this.cameras.includes(peerId)) this.cameras.push(peerId)
    if (this.camera === null) this.choose(peerId)
    this.evaluate()
  }

  peerLeft(peerId: string): void {
    this.streams.delete(peerId)
    const i = this.cameras.indexOf(peerId)
    if (i >= 0) this.cameras.splice(i, 1)
    if (peerId === this.camera) {
      // The departure is reported even if there is another camera: that one has to prove with a beat
      // that it is alive.
      if (this._state !== 'searching') this.set('no-signal', 'camera-left')
      this.choose(this.cameras[0] ?? null)
    }
    this.evaluate()
  }

  streamArrived(peerId: string): boolean {
    this.streams.add(peerId)
    this.evaluate()
    return peerId === this.camera
  }

  beat(peerId: string, beat: { captureOk: boolean }): void {
    if (peerId !== this.camera) return
    this.lastBeat = { at: this.now(), captureOk: beat.captureOk }
    this.graceArmed = true
    this.graceUntil = null
    this.evaluate()
  }

  tick(): void {
    const t = this.now()
    const resumed = t - this.lastTick > RESUME_GAP_MS
    this.lastTick = t
    if (resumed && this.graceArmed && this._state === 'live' && this.beatExpired(t)) {
      this.graceArmed = false
      this.graceUntil = t + RESUME_GRACE_MS
    }
    this.evaluate()
  }

  private beatExpired(t: number): boolean {
    return this.lastBeat === null || t - this.lastBeat.at >= BEAT_TIMEOUT_MS
  }

  private choose(peerId: string | null) {
    this.camera = peerId
    this.lastBeat = null // another camera's beats don't count
    this.graceUntil = null
  }

  // Why there is no live feed right now, or null if there is.
  private missing(): LostReason | null {
    if (this.camera === null || !this.streams.has(this.camera)) return 'camera-left'
    if (this.lastBeat === null) return 'no-beat'
    const t = this.now()
    const postponed = this.graceUntil !== null && t < this.graceUntil
    if (this.beatExpired(t) && !postponed) return 'no-beat'
    if (!this.lastBeat.captureOk) return 'camera-stopped'
    return null
  }

  private evaluate() {
    const missing = this.missing()
    if (missing === null) this.set('live', null)
    else if (this._state === 'searching') this._searchingTooLong = this.now() - this.since >= SEARCH_TIMEOUT_MS
    // After the camera leaves, that stays the reason until it is live again.
    else if (this._reason !== 'camera-left') this.set('no-signal', missing)
    if (this._state !== 'searching') this._searchingTooLong = false
  }

  private set(state: SignalState, reason: LostReason | null) {
    if (state === this._state && reason === this._reason) return
    this._state = state
    this._reason = reason
    for (const h of this.handlers) h(state, reason)
  }
}
