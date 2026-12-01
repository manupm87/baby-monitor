// ¿Hay señal de la cámara? Máquina de estados pura: sin DOM ni temporizadores, con el reloj inyectado.
// Una señal perdida nunca debe parecer "el bebé duerme": desde `en-directo`, cualquier duda es `sin-senal`.

export const BEAT_TIMEOUT_MS = 8000
export const SEARCH_TIMEOUT_MS = 30000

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
  private handlers: Handler[] = []

  constructor(now: () => number) {
    this.now = now
    this.since = now()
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
    this.evaluate()
  }

  tick(): void {
    this.evaluate()
  }

  private choose(peerId: string | null) {
    this.camera = peerId
    this.lastBeat = null // los latidos de otra cámara no cuentan
  }

  // Por qué no hay directo ahora mismo, o null si lo hay.
  private missing(): LostReason | null {
    if (this.camera === null || !this.streams.has(this.camera)) return 'camara-salio'
    if (this.lastBeat === null || this.now() - this.lastBeat.at >= BEAT_TIMEOUT_MS) return 'sin-latido'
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
