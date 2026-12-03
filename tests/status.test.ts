import { test, expect } from 'vitest'
import { T } from '../src/texts'
import { AUDIO_LOST_MS, AUDIO_OK_MS, AlarmLatch, AudioWatch, liveStatus, type LiveInput } from '../src/viewer/status'

const live: LiveInput = {
  state: 'en-directo',
  reason: null,
  hasStream: true,
  started: true,
  audible: true,
  silentMs: 0,
  needsTap: false,
  searchingTooLong: false,
  cameraStopped: false,
}
const AUDIO_REASON = T['motivo sonido-parado']

test('el texto del motivo nuevo', () => {
  expect(AUDIO_LOST_MS).toBe(5000)
  expect(AUDIO_REASON).toBe('El sonido se ha detenido en este dispositivo')
})

test('en directo y sonando: "En directo", sin aviso ni alarma', () => {
  expect(liveStatus(live)).toEqual({ status: T['ver directo'], lost: false, reason: null, tap: false, alarm: false, longSearch: false, info: null })
})

test('el sistema pausa el audio: 4999 ms aún no es pérdida, y no dice "Buscando…" ni "En directo"', () => {
  const v = liveStatus({ ...live, audible: false, silentMs: AUDIO_LOST_MS - 1 })
  expect(v.lost).toBe(false)
  expect(v.alarm).toBe(false)
  expect(v.status).toBe(T['ver sin sonido'])
  expect(v.status).not.toBe(T['ver buscando'])
  expect(v.status).not.toBe(T['ver directo'])
})

test('5000 ms en pausa: pantalla roja con el motivo nuevo y alarma', () => {
  expect(liveStatus({ ...live, audible: false, silentMs: AUDIO_LOST_MS })).toEqual({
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
  const early = liveStatus({ ...live, audible: false, needsTap: true, silentMs: 1000 })
  expect(early).toMatchObject({ tap: true, lost: false, alarm: false, status: '' })
  const late = liveStatus({ ...live, audible: false, needsTap: true, silentMs: AUDIO_LOST_MS })
  expect(late).toMatchObject({ tap: true, lost: true, reason: AUDIO_REASON, alarm: true })
})

test('play() que nunca empieza (ni resuelve ni rechaza) también acaba en alarma', () => {
  const pending = { ...live, started: false, audible: false }
  expect(liveStatus({ ...pending, silentMs: 1000 })).toMatchObject({ status: T['ver buscando'], lost: false, alarm: false })
  expect(liveStatus({ ...pending, silentMs: AUDIO_LOST_MS })).toMatchObject({ lost: true, reason: AUDIO_REASON, alarm: true })
})

test('el primer play() rechazado (iOS sin toque): botón "Toca para ver", sin "En directo"', () => {
  const v = liveStatus({ ...live, started: false, audible: false, needsTap: true, silentMs: 100 })
  expect(v).toMatchObject({ status: '', tap: true, lost: false, alarm: false })
})

test('sin señal gana al motivo del sonido', () => {
  const v = liveStatus({ ...live, state: 'sin-senal', reason: 'sin-latido', audible: false, silentMs: 60_000 })
  expect(v).toEqual({ status: '', lost: true, reason: T['motivo sin-latido'], tap: false, alarm: true, longSearch: false, info: null })
  expect(liveStatus({ ...live, state: 'sin-senal', reason: 'camara-salio', hasStream: false }).reason).toBe(T['motivo camara-salio'])
})

test('buscando nunca da la alarma, ni con el sonido parado', () => {
  for (const audible of [true, false]) {
    const v = liveStatus({ ...live, state: 'buscando', audible, silentMs: 60_000, searchingTooLong: true })
    expect(v).toMatchObject({ status: T['ver buscando'], lost: false, alarm: false, longSearch: true })
  }
  expect(liveStatus({ ...live, state: 'buscando', hasStream: false, started: false }).longSearch).toBe(false)
})

test('el botón "Toca para ver" solo sale con un stream que necesita el toque', () => {
  expect(liveStatus({ ...live, hasStream: false, needsTap: true, state: 'buscando' }).tap).toBe(false)
  expect(liveStatus({ ...live, state: 'sin-senal', reason: 'sin-latido', needsTap: true, audible: false }).tap).toBe(true)
})

test('cámara encontrada que no emite, mientras se busca: aviso informativo, sin consejo de wifi ni alarma', () => {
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

// --- AudioWatch: el reloj del silencio ---

const clock = () => {
  let t = 0
  return { now: () => t, at: (ms: number) => void (t = ms) }
}

test('se oye → pausa → a los 5000 ms es pérdida', () => {
  const c = clock()
  const w = new AudioWatch(c.now)
  w.audible(true)
  c.at(10_000)
  expect(w.silentMs()).toBe(0)
  w.audible(false)
  c.at(10_000 + AUDIO_LOST_MS - 1)
  expect(w.silentMs()).toBe(AUDIO_LOST_MS - 1)
  c.at(10_000 + AUDIO_LOST_MS)
  expect(w.silentMs()).toBe(AUDIO_LOST_MS)
  expect(liveStatus({ ...live, audible: false, silentMs: w.silentMs() })).toMatchObject({ lost: true, alarm: true })
})

test('pausa → se oye 1999 ms → pausa otra vez: la cuenta sigue desde la primera pausa', () => {
  const c = clock()
  const w = new AudioWatch(c.now)
  w.audible(true)
  c.at(3000)
  w.audible(false) // primera pausa en 3000
  c.at(4000)
  w.audible(true)
  c.at(4000 + AUDIO_OK_MS - 1)
  w.audible(false)
  c.at(8000)
  expect(w.silentMs()).toBe(5000)
})

test('pausa → se oye 2000 ms seguidos → la cuenta se borra', () => {
  const c = clock()
  const w = new AudioWatch(c.now)
  w.audible(true)
  c.at(3000)
  w.audible(false)
  c.at(4000)
  w.audible(true)
  c.at(4000 + AUDIO_OK_MS)
  w.audible(false) // sin preguntar antes: también se borra
  c.at(4000 + AUDIO_OK_MS + 100)
  expect(w.silentMs()).toBe(100)
})

test('mientras se oye pero aún no 2000 ms, la pérdida sigue (no vuelve "En directo")', () => {
  const c = clock()
  const w = new AudioWatch(c.now)
  c.at(6000) // nunca se oyó: pérdida
  w.audible(true)
  c.at(6000 + AUDIO_OK_MS - 1)
  const v = liveStatus({ ...live, audible: true, silentMs: w.silentMs() })
  expect(v).toMatchObject({ lost: true, status: '' })
  c.at(6000 + AUDIO_OK_MS)
  expect(liveStatus({ ...live, audible: true, silentMs: w.silentMs() })).toMatchObject({ lost: false, status: T['ver directo'] })
})

test('nunca se oyó desde que llegó el stream → pérdida a los 5000 ms (también un play() que nunca termina)', () => {
  const c = clock()
  const w = new AudioWatch(c.now)
  c.at(1000)
  w.reset() // llega el stream
  c.at(1000 + AUDIO_LOST_MS - 1)
  expect(w.silentMs()).toBeLessThan(AUDIO_LOST_MS)
  c.at(1000 + AUDIO_LOST_MS)
  expect(w.silentMs()).toBe(AUDIO_LOST_MS)
})

test('sonido que va y viene (300 ms sí / 700 ms no) → pérdida a los 5000 ms de la primera pausa', () => {
  const c = clock()
  const w = new AudioWatch(c.now)
  w.audible(true) // se oye bien un buen rato
  c.at(3000)
  w.audible(false) // primera pausa
  let t = 3000
  let lostAt: number | null = null
  while (t < 20_000 && lostAt === null) {
    t += 700
    c.at(t)
    if (w.silentMs() >= AUDIO_LOST_MS) lostAt = t
    w.audible(true)
    for (const step of [100, 200, 300]) {
      c.at(t + step)
      if (lostAt === null && w.silentMs() >= AUDIO_LOST_MS) lostAt = t + step
    }
    t += 300
    c.at(t)
    w.audible(false)
  }
  expect(lostAt).not.toBeNull()
  expect(lostAt!).toBeGreaterThanOrEqual(3000 + AUDIO_LOST_MS)
  expect(lostAt!).toBeLessThanOrEqual(3000 + AUDIO_LOST_MS + 700)
})

// --- N4: el botón no sale mientras se oye ---

test('un rechazo tardío de otro play() no enseña "Toca para ver" junto a "En directo"', () => {
  const v = liveStatus({ ...live, audible: true, needsTap: true })
  expect(v).toMatchObject({ tap: false, status: T['ver directo'] })
  expect(liveStatus({ ...live, audible: false, needsTap: true, silentMs: 100 }).tap).toBe(true)
})

// --- N3: la alarma por motivo ---

test('silenciar calla el motivo actual; un motivo nuevo en el mismo episodio vuelve a sonar', () => {
  const a = new AlarmLatch()
  expect(a.update(null)).toBe(false)
  expect(a.update(T['motivo sonido-parado'])).toBe(true)
  a.silence()
  expect(a.silenced).toBe(true)
  expect(a.update(T['motivo sonido-parado'])).toBe(false)
  expect(a.update(T['motivo camara-salio'])).toBe(true) // la cámara se va: suena otra vez
  expect(a.silenced).toBe(false)
  a.silence()
  expect(a.update(null)).toBe(false) // fin del episodio
  expect(a.update(T['motivo camara-salio'])).toBe(true) // otro episodio, aunque sea el mismo motivo
})
