import { test, expect } from 'vitest'
import {
  ATTACK_S,
  CYCLE_S,
  GAP_S,
  NOTE1_HZ,
  NOTE1_S,
  NOTE2_HZ,
  NOTE2_S,
  PEAK_GAIN,
  createAlarm,
  gateSamples,
  pitchSamples,
} from '../src/viewer/alarm'

// AudioContext falso: apunta qué nodos se crean, arrancan y paran.
function fakeContext(state: AudioContextState = 'running') {
  const log = { started: 0, stopped: 0, resumed: 0, sources: [] as { running: boolean }[] }
  const param = () => ({ value: 1 })
  const node = () => ({ connect() {}, disconnect() {} })
  const source = <T extends object>(extra: T) => {
    const s = {
      ...node(),
      ...extra,
      running: false,
      startedAt: NaN,
      target: null as unknown,
      connect(to: unknown) {
        s.target = to
      },
      start(when = 0) {
        s.running = true
        s.startedAt = when
        log.started++
      },
      stop() {
        if (!s.running) throw new Error('InvalidStateError')
        s.running = false
        log.stopped++
      },
    }
    log.sources.push(s)
    return s
  }
  const ctx = {
    state,
    sampleRate: 1000,
    currentTime: 5,
    destination: node(),
    resume() {
      log.resumed++
      return Promise.resolve()
    },
    createOscillator: () => source({ type: 'square', frequency: param() }),
    createGain: () => ({ ...node(), gain: param() }),
    createBufferSource: () => source({ buffer: null as unknown, loop: false }),
    createBuffer: (_channels: number, length: number) => {
      const data = new Float32Array(length)
      return { length, getChannelData: () => data }
    },
  }
  return { ctx: ctx as unknown as AudioContext, log }
}

const RATE = 48_000
const at = (s: number) => Math.round(s * RATE) // la muestra del segundo `s`
const N1 = at(NOTE1_S)
const N2_START = at(NOTE1_S + GAP_S)
const N2_END = N2_START + at(NOTE2_S)

type FakeSource = { running: boolean; loop: boolean; buffer: { length: number; getChannelData(): Float32Array } }

test('las constantes del timbre: dos notas en un ciclo de 4 s, suave', () => {
  expect(CYCLE_S).toBe(4)
  expect([NOTE1_HZ, NOTE1_S, GAP_S, NOTE2_HZ, NOTE2_S]).toEqual([660, 0.18, 0.06, 880, 0.3])
  expect(PEAK_GAIN).toBe(0.35)
  expect(ATTACK_S).toBeCloseTo(0.02)
})

test('la ganancia: un ciclo de 4 s, silencio fuera de las notas y cada nota de 0 a 0', () => {
  const gate = gateSamples(RATE)
  expect(gate.length).toBe(at(CYCLE_S))
  // Silencio en el hueco entre notas y hasta el final del ciclo.
  expect(gate.subarray(N1, N2_START).every((v) => v === 0)).toBe(true)
  expect(gate.subarray(N2_END).every((v) => v === 0)).toBe(true)
  // Cada nota empieza y acaba en 0, sin borde.
  for (const [start, end] of [
    [0, N1],
    [N2_START, N2_END],
  ]) {
    expect(gate[start]).toBe(0)
    expect(gate[end - 1]).toBe(0)
    const note = gate.subarray(start, end)
    const peak = Math.max(...note)
    expect(peak).toBeLessThanOrEqual(PEAK_GAIN + 1e-6)
    expect(peak).toBeCloseTo(PEAK_GAIN, 3)
    // Sube en unos 20 ms y luego solo baja: el pico está al final de la subida.
    const top = note.indexOf(peak)
    expect(Math.abs(top - at(ATTACK_S))).toBeLessThanOrEqual(1)
    for (let i = 1; i <= top; i++) expect(note[i]).toBeGreaterThanOrEqual(note[i - 1])
    for (let i = top + 1; i < note.length; i++) expect(note[i]).toBeLessThanOrEqual(note[i - 1])
    // Sin saltos: ninguna muestra cambia más de lo que sube en la rampa de entrada.
    const maxStep = PEAK_GAIN / at(ATTACK_S) + 1e-6
    for (let i = 1; i < note.length; i++) expect(Math.abs(note[i] - note[i - 1])).toBeLessThanOrEqual(maxStep)
  }
})

test('el tono: 660 Hz durante la primera nota y 880 Hz durante la segunda', () => {
  const pitch = pitchSamples(RATE)
  expect(pitch.length).toBe(at(CYCLE_S))
  expect(pitch.subarray(0, N1).every((v) => v === NOTE1_HZ)).toBe(true)
  expect(pitch.subarray(N2_START, N2_END).every((v) => v === NOTE2_HZ)).toBe(true)
  // Nunca 0 Hz: fuera de las notas sigue en un tono (la ganancia está a 0).
  expect(pitch.every((v) => v === NOTE1_HZ || v === NOTE2_HZ)).toBe(true)
})

test('suena con un solo oscilador senoidal que sigue al tono, y ganancia y tono en bucle a la vez', () => {
  const { ctx, log } = fakeContext()
  const alarm = createAlarm(ctx)
  alarm.start()
  expect(alarm.sounding).toBe(true)
  const [osc, ...buffers] = log.sources as unknown as [
    { type: string; frequency: { value: number }; startedAt: number },
    ...(FakeSource & { startedAt: number; target: unknown })[],
  ]
  expect(log.sources).toHaveLength(3) // el oscilador, la ganancia en bucle y el tono en bucle
  expect(osc.type).toBe('sine')
  // El oscilador ya va a la primera nota por sí mismo (si el búfer del tono no se aplicara, sonaría igual);
  // el búfer solo suma la diferencia para la segunda.
  expect(osc.frequency.value).toBe(NOTE1_HZ)
  const pitch = buffers.find((b) => b.target === osc.frequency)!
  expect(pitch.buffer.getChannelData()[100]).toBe(0) // primera nota: nada que sumar
  expect(pitch.buffer.getChannelData()[300]).toBe(NOTE2_HZ - NOTE1_HZ) // segunda nota (empieza a 0,24 s)
  expect(buffers.every((b) => b.loop)).toBe(true)
  expect(buffers.every((b) => b.buffer.length === CYCLE_S * 1000)).toBe(true) // a 1000 muestras/s
  // Todo arranca en el mismo instante del reloj de audio: la primera nota suena ya y siguen a la par.
  expect([osc, ...buffers].map((s) => s.startedAt)).toEqual([5, 5, 5])
  const targets = buffers.map((b) => b.target)
  expect(targets).toContain(osc.frequency)
  const gate = buffers.find((b) => b.target !== osc.frequency)!
  expect(gate.buffer.getChannelData()[100]).toBeGreaterThan(0) // a 0,1 s, dentro de la primera nota
})

test('start() dos veces no crea otro oscilador', () => {
  const { ctx, log } = fakeContext()
  const alarm = createAlarm(ctx)
  alarm.start()
  alarm.start()
  expect(log.started).toBe(3) // oscilador, ganancia y tono, una sola vez
})

test('stop() sin sonar no falla, y tras stop() no queda nada sonando', () => {
  const { ctx, log } = fakeContext()
  const alarm = createAlarm(ctx)
  alarm.stop()
  alarm.start()
  alarm.stop()
  alarm.stop()
  expect(alarm.sounding).toBe(false)
  expect(log.sources.every((s) => !s.running)).toBe(true)
})

test('vuelve a sonar tras stop()', () => {
  const { ctx, log } = fakeContext()
  const alarm = createAlarm(ctx)
  alarm.start()
  alarm.stop()
  alarm.start()
  expect(alarm.sounding).toBe(true)
  expect(log.sources.filter((s) => s.running)).toHaveLength(3)
})

test('con el contexto suspendido intenta reanudarlo', () => {
  const { ctx, log } = fakeContext('suspended')
  createAlarm(ctx).start()
  expect(log.resumed).toBe(1)
})
