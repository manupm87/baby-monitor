import { test, expect } from 'vitest'
import { T } from '../src/texts'
import { AUDIO_LOST_MS, liveStatus, type LiveInput } from '../src/viewer/status'

const live: LiveInput = {
  state: 'en-directo',
  reason: null,
  hasStream: true,
  started: true,
  paused: false,
  silentMs: 0,
  needsTap: false,
  searchingTooLong: false,
  cameraStopped: false,
}
const AUDIO_REASON = T['motivo sonido-parado']

test('el texto del motivo nuevo', () => {
  expect(AUDIO_LOST_MS).toBe(5000)
  expect(AUDIO_REASON).toBe('El sonido se ha parado en este móvil')
})

test('en directo y sonando: "En directo", sin aviso ni alarma', () => {
  expect(liveStatus(live)).toEqual({ status: T['ver directo'], lost: false, reason: null, tap: false, alarm: false, longSearch: false, info: null })
})

test('el sistema pausa el audio: 4999 ms aún no es pérdida, y no dice "Buscando…" ni "En directo"', () => {
  const v = liveStatus({ ...live, paused: true, silentMs: AUDIO_LOST_MS - 1 })
  expect(v.lost).toBe(false)
  expect(v.alarm).toBe(false)
  expect(v.status).toBe(T['ver sin sonido'])
  expect(v.status).not.toBe(T['ver buscando'])
  expect(v.status).not.toBe(T['ver directo'])
})

test('5000 ms en pausa: pantalla roja con el motivo nuevo y alarma', () => {
  expect(liveStatus({ ...live, paused: true, silentMs: AUDIO_LOST_MS })).toEqual({
    status: '',
    lost: true,
    reason: AUDIO_REASON,
    tap: false,
    alarm: true,
    longSearch: false,
    info: null,
  })
})

test('en pausa y con el reintento rechazado: el botón sale, y a los 5 s también la alarma', () => {
  const early = liveStatus({ ...live, paused: true, needsTap: true, silentMs: 1000 })
  expect(early).toMatchObject({ tap: true, lost: false, alarm: false, status: '' })
  const late = liveStatus({ ...live, paused: true, needsTap: true, silentMs: AUDIO_LOST_MS })
  expect(late).toMatchObject({ tap: true, lost: true, reason: AUDIO_REASON, alarm: true })
})

test('play() que nunca empieza (ni resuelve ni rechaza) también acaba en alarma', () => {
  const pending = { ...live, started: false, paused: true }
  expect(liveStatus({ ...pending, silentMs: 1000 })).toMatchObject({ status: T['ver buscando'], lost: false, alarm: false })
  expect(liveStatus({ ...pending, silentMs: AUDIO_LOST_MS })).toMatchObject({ lost: true, reason: AUDIO_REASON, alarm: true })
})

test('el primer play() rechazado (iOS sin toque): botón "Toca para ver", sin "En directo"', () => {
  const v = liveStatus({ ...live, started: false, paused: true, needsTap: true, silentMs: 100 })
  expect(v).toMatchObject({ status: '', tap: true, lost: false, alarm: false })
})

test('sin señal gana al motivo del sonido', () => {
  const v = liveStatus({ ...live, state: 'sin-senal', reason: 'sin-latido', paused: true, silentMs: 60_000 })
  expect(v).toEqual({ status: '', lost: true, reason: T['motivo sin-latido'], tap: false, alarm: true, longSearch: false, info: null })
  expect(liveStatus({ ...live, state: 'sin-senal', reason: 'camara-salio', hasStream: false }).reason).toBe(T['motivo camara-salio'])
})

test('buscando nunca da la alarma, ni con el sonido parado', () => {
  for (const paused of [false, true]) {
    const v = liveStatus({ ...live, state: 'buscando', paused, silentMs: 60_000, searchingTooLong: true })
    expect(v).toMatchObject({ status: T['ver buscando'], lost: false, alarm: false, longSearch: true })
  }
  expect(liveStatus({ ...live, state: 'buscando', hasStream: false, started: false }).longSearch).toBe(false)
})

test('el botón "Toca para ver" solo sale con un stream que necesita el toque', () => {
  expect(liveStatus({ ...live, hasStream: false, needsTap: true, state: 'buscando' }).tap).toBe(false)
  expect(liveStatus({ ...live, state: 'sin-senal', reason: 'sin-latido', needsTap: true }).tap).toBe(true)
})

test('cámara encontrada que no graba, mientras se busca: aviso informativo, sin consejo de wifi ni alarma', () => {
  const v = liveStatus({ ...live, state: 'buscando', hasStream: false, started: false, searchingTooLong: true, cameraStopped: true })
  expect(v).toEqual({
    status: T['ver buscando'],
    lost: false,
    reason: null,
    tap: false,
    alarm: false,
    longSearch: false,
    info: T['motivo camara-parada'],
  })
  // En directo o sin señal no se usa: ahí manda el monitor.
  expect(liveStatus({ ...live, cameraStopped: true }).info).toBeNull()
})
