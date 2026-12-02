// Qué enseña la pantalla del espectador y si suena la alarma. Pura: la pantalla le pasa lo que sabe
// y la llama en cada render().
// Una señal perdida nunca debe parecer "el bebé duerme": además de lo que dice el monitor, si el
// sonido de este móvil lleva AUDIO_LOST_MS sin oírse mientras la cámara está en directo (llamada,
// otra app, Siri), también es una pérdida: pantalla roja y alarma.

import { T } from '../texts'
import type { LostReason, SignalState } from './monitor'

export const AUDIO_LOST_MS = 5000
// El silencio solo se olvida tras este tiempo seguido oyéndose: un sonido que va y viene (play() que
// se acepta y el sistema vuelve a pausar) no puede reiniciar la cuenta de AUDIO_LOST_MS.
export const AUDIO_OK_MS = 2000

// Cuánto lleva el stream actual sin oírse, con el reloj inyectado. La pantalla le dice cuándo
// empieza y deja de oírse (play() resuelto o evento `playing`; evento `pause`), y reset() con
// cada stream nuevo (que empieza sin oírse).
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

  // Oyéndose AUDIO_OK_MS seguidos: el silencio anterior ya no cuenta.
  private settle(t: number): void {
    if (this.audibleSince !== null && t - this.audibleSince >= AUDIO_OK_MS) this.silentSince = null
  }
}

export type LiveInput = {
  state: SignalState
  reason: LostReason | null
  hasStream: boolean // hay un stream de la cámara elegida en el <audio>
  started: boolean // play() del <audio> resolvió alguna vez con ese stream
  audible: boolean // se oye ahora (play() resuelto o `playing`, y sin `pause` después)
  silentMs: number // AudioWatch.silentMs()
  needsTap: boolean // play() fue rechazado: hace falta un toque
  searchingTooLong: boolean
  cameraStopped: boolean // buscando, y la cámara encontrada dice que no graba
}

export type LiveView = {
  status: string
  lost: boolean // aviso rojo
  reason: string | null // motivo del aviso rojo
  tap: boolean // botón "Toca para ver"
  alarm: boolean
  longSearch: boolean // consejo de wifi tras buscar mucho
  info: string | null // aviso informativo mientras se busca (sin alarma)
}

export function liveStatus(i: LiveInput): LiveView {
  const audible = i.hasStream && i.audible
  // Oyéndose, el botón no hace falta (un rechazo tardío de otro play() no cuenta).
  const tap = i.hasStream && i.needsTap && !audible
  const base = { tap, longSearch: false, info: null }
  if (i.state === 'sin-senal')
    return { ...base, status: '', lost: true, reason: i.reason ? T[`motivo ${i.reason}`] : null, alarm: true }
  if (i.state === 'buscando') {
    // Si la cámara está y dice que no graba, el problema no es la wifi: se dice eso, sin alarma.
    const info = i.cameraStopped ? T['motivo camara-parada'] : null
    const longSearch = i.searchingTooLong && !i.cameraStopped
    return { ...base, status: T['ver buscando'], lost: false, reason: null, alarm: false, longSearch, info }
  }
  if (i.hasStream && i.silentMs >= AUDIO_LOST_MS)
    return { ...base, status: '', lost: true, reason: T['motivo sonido-parado'], alarm: true }
  if (audible) return { ...base, status: T['ver directo'], lost: false, reason: null, alarm: false }
  // Aún no es pérdida: con el botón a la vista no hace falta texto; si el sistema lo paró, se dice
  // (no "Buscando la cámara…": la cámara está); si aún no ha empezado a sonar, se sigue buscando.
  const status = tap ? '' : i.started ? T['ver sin sonido'] : T['ver buscando']
  return { ...base, status, lost: false, reason: null, alarm: false }
}

// La alarma de un episodio rojo. Cada motivo nuevo (también dentro del mismo episodio) vuelve a
// sonar aunque se hubiera silenciado el anterior. "Silenciar alarma" calla solo el motivo actual.
export class AlarmLatch {
  private key: string | null = null
  private quiet = false

  // `key`: el motivo del aviso rojo, o null sin aviso. Devuelve si la alarma debe sonar.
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
