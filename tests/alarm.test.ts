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

// Fake AudioContext: records which nodes are created, started and stopped.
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
const at = (s: number) => Math.round(s * RATE) // the sample at second `s`
const N1 = at(NOTE1_S)
const N2_START = at(NOTE1_S + GAP_S)
const N2_END = N2_START + at(NOTE2_S)

type FakeSource = { running: boolean; loop: boolean; buffer: { length: number; getChannelData(): Float32Array } }

test('the chime constants: two notes in a 4 s cycle, gentle', () => {
  expect(CYCLE_S).toBe(4)
  expect([NOTE1_HZ, NOTE1_S, GAP_S, NOTE2_HZ, NOTE2_S]).toEqual([660, 0.18, 0.06, 880, 0.3])
  expect(PEAK_GAIN).toBe(0.35)
  expect(ATTACK_S).toBeCloseTo(0.02)
})

test('the gain: a 4 s cycle, silence outside the notes and each note from 0 to 0', () => {
  const gate = gateSamples(RATE)
  expect(gate.length).toBe(at(CYCLE_S))
  // Silence in the gap between notes and until the end of the cycle.
  expect(gate.subarray(N1, N2_START).every((v) => v === 0)).toBe(true)
  expect(gate.subarray(N2_END).every((v) => v === 0)).toBe(true)
  // Each note starts and ends at 0, with no edge.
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
    // Rises in about 20 ms and then only falls: the peak is at the end of the rise.
    const top = note.indexOf(peak)
    expect(Math.abs(top - at(ATTACK_S))).toBeLessThanOrEqual(1)
    for (let i = 1; i <= top; i++) expect(note[i]).toBeGreaterThanOrEqual(note[i - 1])
    for (let i = top + 1; i < note.length; i++) expect(note[i]).toBeLessThanOrEqual(note[i - 1])
    // No jumps: no sample changes more than the attack ramp rises.
    const maxStep = PEAK_GAIN / at(ATTACK_S) + 1e-6
    for (let i = 1; i < note.length; i++) expect(Math.abs(note[i] - note[i - 1])).toBeLessThanOrEqual(maxStep)
  }
})

test('the pitch: 660 Hz during the first note and 880 Hz during the second', () => {
  const pitch = pitchSamples(RATE)
  expect(pitch.length).toBe(at(CYCLE_S))
  expect(pitch.subarray(0, N1).every((v) => v === NOTE1_HZ)).toBe(true)
  expect(pitch.subarray(N2_START, N2_END).every((v) => v === NOTE2_HZ)).toBe(true)
  // Never 0 Hz: outside the notes it stays at a pitch (the gain is at 0).
  expect(pitch.every((v) => v === NOTE1_HZ || v === NOTE2_HZ)).toBe(true)
})

test('plays with a single sine oscillator that follows the pitch, with gain and pitch looping in step', () => {
  const { ctx, log } = fakeContext()
  const alarm = createAlarm(ctx)
  alarm.start()
  expect(alarm.sounding).toBe(true)
  const [osc, ...buffers] = log.sources as unknown as [
    { type: string; frequency: { value: number }; startedAt: number },
    ...(FakeSource & { startedAt: number; target: unknown })[],
  ]
  expect(log.sources).toHaveLength(3) // the oscillator, the looping gain and the looping pitch
  expect(osc.type).toBe('sine')
  // The oscillator is already at the first note on its own (if the pitch buffer weren't applied, it would
  // still sound); the buffer only adds the difference for the second.
  expect(osc.frequency.value).toBe(NOTE1_HZ)
  const pitch = buffers.find((b) => b.target === osc.frequency)!
  expect(pitch.buffer.getChannelData()[100]).toBe(0) // first note: nothing to add
  expect(pitch.buffer.getChannelData()[300]).toBe(NOTE2_HZ - NOTE1_HZ) // second note (starts at 0.24 s)
  expect(buffers.every((b) => b.loop)).toBe(true)
  expect(buffers.every((b) => b.buffer.length === CYCLE_S * 1000)).toBe(true) // at 1000 samples/s
  // Everything starts at the same instant of the audio clock: the first note plays right away and they
  // stay in step.
  expect([osc, ...buffers].map((s) => s.startedAt)).toEqual([5, 5, 5])
  const targets = buffers.map((b) => b.target)
  expect(targets).toContain(osc.frequency)
  const gate = buffers.find((b) => b.target !== osc.frequency)!
  expect(gate.buffer.getChannelData()[100]).toBeGreaterThan(0) // at 0.1 s, inside the first note
})

test('start() twice does not create another oscillator', () => {
  const { ctx, log } = fakeContext()
  const alarm = createAlarm(ctx)
  alarm.start()
  alarm.start()
  expect(log.started).toBe(3) // oscillator, gain and pitch, only once
})

test('stop() while not sounding does not fail, and after stop() nothing keeps sounding', () => {
  const { ctx, log } = fakeContext()
  const alarm = createAlarm(ctx)
  alarm.stop()
  alarm.start()
  alarm.stop()
  alarm.stop()
  expect(alarm.sounding).toBe(false)
  expect(log.sources.every((s) => !s.running)).toBe(true)
})

test('sounds again after stop()', () => {
  const { ctx, log } = fakeContext()
  const alarm = createAlarm(ctx)
  alarm.start()
  alarm.stop()
  alarm.start()
  expect(alarm.sounding).toBe(true)
  expect(log.sources.filter((s) => s.running)).toHaveLength(3)
})

test('with the context suspended it tries to resume it', () => {
  const { ctx, log } = fakeContext('suspended')
  createAlarm(ctx).start()
  expect(log.resumed).toBe(1)
})
