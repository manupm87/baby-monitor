import { test, expect } from 'vitest'
import { NIGHT_CONFIRM_MS, NightView } from '../src/viewer/nightview'

const clock = () => {
  let t = 0
  return { now: () => t, advance: (ms: number) => void (t += ms) }
}

test('el estado sale de los latidos, no de lo pedido', () => {
  const c = clock()
  const v = new NightView(c.now)
  expect(v.on).toBe(false)
  expect(v.ask()).toBe(true)
  expect(v.on).toBe(false)
  v.beat(true)
  expect(v.on).toBe(true)
  expect(v.ask()).toBe(false)
  v.beat(false)
  expect(v.on).toBe(false)
})

test('si a los 6 s los latidos no lo muestran, no se admite hasta la próxima petición', () => {
  const c = clock()
  const v = new NightView(c.now)
  v.ask()
  v.beat(false)
  c.advance(NIGHT_CONFIRM_MS - 1)
  expect(v.unsupported).toBe(false)
  c.advance(1)
  expect(v.unsupported).toBe(true)
  v.beat(false)
  expect(v.unsupported).toBe(true)
  v.ask() // otra petición: vuelve a esperar
  expect(v.unsupported).toBe(false)
})

test('confirmado a tiempo, no hay aviso', () => {
  const c = clock()
  const v = new NightView(c.now)
  v.ask()
  c.advance(2000)
  v.beat(true)
  c.advance(10_000)
  expect(v.unsupported).toBe(false)
})

test('un latido tardío que lo confirma quita el aviso', () => {
  const c = clock()
  const v = new NightView(c.now)
  v.ask()
  c.advance(NIGHT_CONFIRM_MS + 1000)
  expect(v.unsupported).toBe(true)
  v.beat(true)
  expect(v.unsupported).toBe(false)
})
