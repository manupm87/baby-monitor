import { test, expect } from 'vitest'
import { T } from '../src/texts'
import { AUDIO_LOST_MS, AUDIO_OK_MS, AlarmLatch, AudioWatch, liveStatus, type LiveInput } from '../src/viewer/status'

const live: LiveInput = {
  state: 'live',
  reason: null,
  hasStream: true,
  started: true,
  audible: true,
  silentMs: 0,
  needsTap: false,
  searchingTooLong: false,
  cameraStopped: false,
}
const AUDIO_REASON = T['reason sound-stopped']

test('the text of the new reason', () => {
  expect(AUDIO_LOST_MS).toBe(5000)
  expect(AUDIO_REASON).toBe('El sonido se ha detenido en este dispositivo')
})

test('live and playing: "En directo", no alert or alarm', () => {
  expect(liveStatus(live)).toEqual({ status: T['viewer live'], lost: false, reason: null, tap: false, alarm: false, longSearch: false, info: null })
})

test('the system pauses the audio: 4999 ms is not a loss yet, and it says neither "Buscando…" nor "En directo"', () => {
  const v = liveStatus({ ...live, audible: false, silentMs: AUDIO_LOST_MS - 1 })
  expect(v.lost).toBe(false)
  expect(v.alarm).toBe(false)
  expect(v.status).toBe(T['viewer no sound'])
  expect(v.status).not.toBe(T['viewer searching'])
  expect(v.status).not.toBe(T['viewer live'])
})

test('5000 ms paused: red screen with the new reason and alarm', () => {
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

test('paused with the retry rejected: the button shows, and after 5 s the alarm too', () => {
  const early = liveStatus({ ...live, audible: false, needsTap: true, silentMs: 1000 })
  expect(early).toMatchObject({ tap: true, lost: false, alarm: false, status: '' })
  const late = liveStatus({ ...live, audible: false, needsTap: true, silentMs: AUDIO_LOST_MS })
  expect(late).toMatchObject({ tap: true, lost: true, reason: AUDIO_REASON, alarm: true })
})

test('a play() that never starts (neither resolves nor rejects) also ends in an alarm', () => {
  const pending = { ...live, started: false, audible: false }
  expect(liveStatus({ ...pending, silentMs: 1000 })).toMatchObject({ status: T['viewer searching'], lost: false, alarm: false })
  expect(liveStatus({ ...pending, silentMs: AUDIO_LOST_MS })).toMatchObject({ lost: true, reason: AUDIO_REASON, alarm: true })
})

test('the first play() rejected (iOS without a tap): "Toca para ver" button, no "En directo"', () => {
  const v = liveStatus({ ...live, started: false, audible: false, needsTap: true, silentMs: 100 })
  expect(v).toMatchObject({ status: '', tap: true, lost: false, alarm: false })
})

test('no signal wins over the sound reason', () => {
  const v = liveStatus({ ...live, state: 'no-signal', reason: 'no-beat', audible: false, silentMs: 60_000 })
  expect(v).toEqual({ status: '', lost: true, reason: T['reason no-beat'], tap: false, alarm: true, longSearch: false, info: null })
  expect(liveStatus({ ...live, state: 'no-signal', reason: 'camera-left', hasStream: false }).reason).toBe(T['reason camera-left'])
})

test('searching never raises the alarm, not even with the sound stopped', () => {
  for (const audible of [true, false]) {
    const v = liveStatus({ ...live, state: 'searching', audible, silentMs: 60_000, searchingTooLong: true })
    expect(v).toMatchObject({ status: T['viewer searching'], lost: false, alarm: false, longSearch: true })
  }
  expect(liveStatus({ ...live, state: 'searching', hasStream: false, started: false }).longSearch).toBe(false)
})

test('the "Toca para ver" button only shows with a stream that needs the tap', () => {
  expect(liveStatus({ ...live, hasStream: false, needsTap: true, state: 'searching' }).tap).toBe(false)
  expect(liveStatus({ ...live, state: 'no-signal', reason: 'no-beat', needsTap: true, audible: false }).tap).toBe(true)
})

test('camera found but not streaming, while searching: informational notice, no Wi-Fi advice or alarm', () => {
  const v = liveStatus({ ...live, state: 'searching', hasStream: false, started: false, searchingTooLong: true, cameraStopped: true })
  expect(v).toEqual({
    status: T['viewer searching'],
    lost: false,
    reason: null,
    tap: false,
    alarm: false,
    longSearch: false,
    info: T['reason camera-stopped'],
  })
  // Live or no signal, it isn't used: there the monitor decides.
  expect(liveStatus({ ...live, cameraStopped: true }).info).toBeNull()
})

// --- AudioWatch: the silence clock ---

const clock = () => {
  let t = 0
  return { now: () => t, at: (ms: number) => void (t = ms) }
}

test('audible → pause → at 5000 ms it is a loss', () => {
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

test('pause → audible 1999 ms → pause again: the count continues from the first pause', () => {
  const c = clock()
  const w = new AudioWatch(c.now)
  w.audible(true)
  c.at(3000)
  w.audible(false) // first pause at 3000
  c.at(4000)
  w.audible(true)
  c.at(4000 + AUDIO_OK_MS - 1)
  w.audible(false)
  c.at(8000)
  expect(w.silentMs()).toBe(5000)
})

test('pause → audible 2000 ms in a row → the count is cleared', () => {
  const c = clock()
  const w = new AudioWatch(c.now)
  w.audible(true)
  c.at(3000)
  w.audible(false)
  c.at(4000)
  w.audible(true)
  c.at(4000 + AUDIO_OK_MS)
  w.audible(false) // without asking first: also cleared
  c.at(4000 + AUDIO_OK_MS + 100)
  expect(w.silentMs()).toBe(100)
})

test('while audible but not yet 2000 ms, the loss stays (no "En directo" again)', () => {
  const c = clock()
  const w = new AudioWatch(c.now)
  c.at(6000) // never audible: loss
  w.audible(true)
  c.at(6000 + AUDIO_OK_MS - 1)
  const v = liveStatus({ ...live, audible: true, silentMs: w.silentMs() })
  expect(v).toMatchObject({ lost: true, status: '' })
  c.at(6000 + AUDIO_OK_MS)
  expect(liveStatus({ ...live, audible: true, silentMs: w.silentMs() })).toMatchObject({ lost: false, status: T['viewer live'] })
})

test('never audible since the stream arrived → loss at 5000 ms (also a play() that never finishes)', () => {
  const c = clock()
  const w = new AudioWatch(c.now)
  c.at(1000)
  w.reset() // the stream arrives
  c.at(1000 + AUDIO_LOST_MS - 1)
  expect(w.silentMs()).toBeLessThan(AUDIO_LOST_MS)
  c.at(1000 + AUDIO_LOST_MS)
  expect(w.silentMs()).toBe(AUDIO_LOST_MS)
})

test('sound that comes and goes (300 ms on / 700 ms off) → loss 5000 ms after the first pause', () => {
  const c = clock()
  const w = new AudioWatch(c.now)
  w.audible(true) // audible fine for a good while
  c.at(3000)
  w.audible(false) // first pause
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

// --- N4: the button doesn't show while audible ---

test('a late rejection of another play() does not show "Toca para ver" next to "En directo"', () => {
  const v = liveStatus({ ...live, audible: true, needsTap: true })
  expect(v).toMatchObject({ tap: false, status: T['viewer live'] })
  expect(liveStatus({ ...live, audible: false, needsTap: true, silentMs: 100 }).tap).toBe(true)
})

// --- N3: the alarm per reason ---

test('silencing mutes the current reason; a new reason in the same episode sounds again', () => {
  const a = new AlarmLatch()
  expect(a.update(null)).toBe(false)
  expect(a.update(T['reason sound-stopped'])).toBe(true)
  a.silence()
  expect(a.silenced).toBe(true)
  expect(a.update(T['reason sound-stopped'])).toBe(false)
  expect(a.update(T['reason camera-left'])).toBe(true) // the camera leaves: sounds again
  expect(a.silenced).toBe(false)
  a.silence()
  expect(a.update(null)).toBe(false) // end of the episode
  expect(a.update(T['reason camera-left'])).toBe(true) // another episode, even with the same reason
})
