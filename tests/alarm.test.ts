import { test, expect } from 'vitest'
import { createAlarm } from '../src/viewer/alarm'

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
      start() {
        s.running = true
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
    createOscillator: () => source({ frequency: param() }),
    createGain: () => ({ ...node(), gain: param() }),
    createBufferSource: () => source({ buffer: null as unknown, loop: false }),
    createBuffer: (_channels: number, length: number) => {
      const data = new Float32Array(length)
      return { length, getChannelData: () => data }
    },
  }
  return { ctx: ctx as unknown as AudioContext, log }
}

test('suena con un oscilador de 880 Hz y una envolvente en bucle de 600 ms a 0.6', () => {
  const { ctx, log } = fakeContext()
  const alarm = createAlarm(ctx)
  alarm.start()
  expect(alarm.sounding).toBe(true)
  const [osc, gate] = log.sources as unknown as [
    { frequency: { value: number } },
    { loop: boolean; buffer: { length: number; getChannelData(): Float32Array } },
  ]
  expect(osc.frequency.value).toBe(880)
  expect(gate.loop).toBe(true)
  expect(gate.buffer.length).toBe(600) // a 1000 muestras/s
  const data = gate.buffer.getChannelData()
  expect(data[150]).toBeCloseTo(0.6)
  expect(data[450]).toBe(0)
})

test('start() dos veces no crea otro oscilador', () => {
  const { ctx, log } = fakeContext()
  const alarm = createAlarm(ctx)
  alarm.start()
  alarm.start()
  expect(log.started).toBe(2) // oscilador y envolvente, una sola vez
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
  expect(log.sources.filter((s) => s.running)).toHaveLength(2)
})

test('con el contexto suspendido intenta reanudarlo', () => {
  const { ctx, log } = fakeContext('suspended')
  createAlarm(ctx).start()
  expect(log.resumed).toBe(1)
})
