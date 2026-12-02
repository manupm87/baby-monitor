import { test, expect } from 'vitest'
import { NIGHT_CONFIRM_MS, NightBoost, NightView } from '../src/viewer/nightview'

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

test('beat() dice si confirma una petición de este espectador, y solo la primera vez', () => {
  const v = new NightView(() => 0)
  expect(v.beat(true)).toBe(false) // lo encendió otro espectador
  v.beat(false)
  v.ask()
  expect(v.beat(false)).toBe(false) // aún no
  expect(v.beat(true)).toBe(true)
  expect(v.beat(true)).toBe(false)
  v.ask() // pedir apagarlo
  expect(v.beat(false)).toBe(true)
})

test('reset() lo deja apagado y sin petición pendiente', () => {
  const v = new NightView(() => 0)
  v.ask()
  v.beat(true)
  v.ask()
  v.reset()
  expect(v.on).toBe(false)
  expect(v.unsupported).toBe(false)
  expect(v.beat(false)).toBe(false)
})

test('NightBoost: sube el brillo hasta el del modo noche y recuerda el de antes', () => {
  const boost = new NightBoost(200)
  expect(boost.raise(120)).toBe(200)
  expect(boost.end()).toBe(120)
})

test('NightBoost: si ya estaba por encima, no sube ni recuerda nada', () => {
  const boost = new NightBoost(200)
  expect(boost.raise(250)).toBe(250)
  expect(boost.end()).toBeNull()
  expect(boost.raise(200)).toBe(200) // justo en el mínimo tampoco
  expect(boost.end()).toBeNull()
})

test('NightBoost: end() devuelve lo recordado una sola vez', () => {
  const boost = new NightBoost(200)
  boost.raise(80)
  expect(boost.end()).toBe(80)
  expect(boost.end()).toBeNull()
})

test('NightBoost: dos subidas sin final guardan el primer "antes"', () => {
  const boost = new NightBoost(200)
  expect(boost.raise(120)).toBe(200)
  expect(boost.raise(150)).toBe(200)
  expect(boost.end()).toBe(120)
  expect(boost.end()).toBeNull()
})
