// ¿Hay señal de la cámara? Máquina de estados pura: sin DOM ni temporizadores, con el reloj inyectado.
// Una señal perdida nunca debe parecer "el bebé duerme": desde `en-directo`, cualquier duda es `sin-senal`.

export const BEAT_TIMEOUT_MS = 8000
export const SEARCH_TIMEOUT_MS = 30000
// Un tick() que llega más de RESUME_GAP_MS después del anterior es una reanudación: la página estuvo
// congelada o frenada (iPhone bloqueado) y los latidos en cola pueden llegar justo después.
export const RESUME_GAP_MS = 3000
export const RESUME_GRACE_MS = 5000

export type SignalState = 'buscando' | 'en-directo' | 'sin-senal'
export type LostReason = 'sin-latido' | 'camara-parada' | 'camara-salio'

type Handler = (state: SignalState, reason: LostReason | null) => void

export class SignalMonitor {
  private readonly now: () => number
  private readonly since: number // inicio de la búsqueda
  private _state: SignalState = 'buscando'
  private _reason: LostReason | null = null
  private _searchingTooLong = false
  private camera: string | null = null
  // Cámaras que saludaron, en orden, y no se han ido: si la elegida se va, la siguiente la sustituye
  // (no volverá a saludar).
  private readonly cameras: string[] = []
  // Pares de los que llegó un stream: puede llegar antes que su saludo.
  private readonly streams = new Set<string>()
  private lastBeat: { at: number; captureOk: boolean } | null = null
  private lastTick: number
  // Prórroga de "sin latido" al reanudar: se gasta al usarla y solo la rearma un latido nuevo,
  // para que unos ticks muy espaciados sin latidos nunca la alarguen sin fin.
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

  // Mientras se busca: la cámara elegida ya ha dicho en su último latido que no graba.
  get cameraStopped(): boolean {
    return this._state === 'buscando' && this.lastBeat !== null && !this.lastBeat.captureOk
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
      // La salida se avisa aunque haya otra cámara: esa tiene que demostrar con un latido que está viva.
      if (this._state !== 'buscando') this.set('sin-senal', 'camara-salio')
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
    if (resumed && this.graceArmed && this._state === 'en-directo' && this.beatExpired(t)) {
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
    this.lastBeat = null // los latidos de otra cámara no cuentan
    this.graceUntil = null
  }

  // Por qué no hay directo ahora mismo, o null si lo hay.
  private missing(): LostReason | null {
    if (this.camera === null || !this.streams.has(this.camera)) return 'camara-salio'
    if (this.lastBeat === null) return 'sin-latido'
    const t = this.now()
    const postponed = this.graceUntil !== null && t < this.graceUntil
    if (this.beatExpired(t) && !postponed) return 'sin-latido'
    if (!this.lastBeat.captureOk) return 'camara-parada'
    return null
  }

  private evaluate() {
    const missing = this.missing()
    if (missing === null) this.set('en-directo', null)
    else if (this._state === 'buscando') this._searchingTooLong = this.now() - this.since >= SEARCH_TIMEOUT_MS
    // Tras irse la cámara, el motivo sigue siendo ese hasta volver a estar en directo.
    else if (this._reason !== 'camara-salio') this.set('sin-senal', missing)
    if (this._state !== 'buscando') this._searchingTooLong = false
  }

  private set(state: SignalState, reason: LostReason | null) {
    if (state === this._state && reason === this._reason) return
    this._state = state
    this._reason = reason
    for (const h of this.handlers) h(state, reason)
  }
}
