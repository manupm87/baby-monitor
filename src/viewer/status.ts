// Qué enseña la pantalla del espectador y si suena la alarma. Pura: la pantalla le pasa lo que sabe
// y la llama en cada render().
// Una señal perdida nunca debe parecer "el bebé duerme": además de lo que dice el monitor, si el
// sonido de este móvil lleva AUDIO_LOST_MS sin oírse mientras la cámara está en directo (llamada,
// otra app, Siri), también es una pérdida: pantalla roja y alarma.

import { T } from '../texts'
import type { LostReason, SignalState } from './monitor'

export const AUDIO_LOST_MS = 5000

export type LiveInput = {
  state: SignalState
  reason: LostReason | null
  hasStream: boolean // hay un stream de la cámara elegida en el <audio>
  started: boolean // play() del <audio> resolvió con ese stream
  paused: boolean // el <audio> está en pausa
  silentMs: number // cuánto lleva ese stream sin sonar (0 si suena)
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
  const sounding = i.hasStream && i.started && !i.paused
  const tap = i.hasStream && i.needsTap
  const base = { tap, longSearch: false, info: null }
  if (i.state === 'sin-senal')
    return { ...base, status: '', lost: true, reason: i.reason ? T[`motivo ${i.reason}`] : null, alarm: true }
  if (i.state === 'buscando') {
    // Si la cámara está y dice que no graba, el problema no es la wifi: se dice eso, sin alarma.
    const info = i.cameraStopped ? T['motivo camara-parada'] : null
    const longSearch = i.searchingTooLong && !i.cameraStopped
    return { ...base, status: T['ver buscando'], lost: false, reason: null, alarm: false, longSearch, info }
  }
  if (sounding) return { ...base, status: T['ver directo'], lost: false, reason: null, alarm: false }
  if (i.hasStream && i.silentMs >= AUDIO_LOST_MS)
    return { ...base, status: '', lost: true, reason: T['motivo sonido-parado'], alarm: true }
  // Aún no es pérdida: con el botón a la vista no hace falta texto; si el sistema lo paró, se dice
  // (no "Buscando la cámara…": la cámara está); si aún no ha empezado a sonar, se sigue buscando.
  const status = tap ? '' : i.started ? T['ver sin sonido'] : T['ver buscando']
  return { ...base, status, lost: false, reason: null, alarm: false }
}
