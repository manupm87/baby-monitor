import { test, expect, beforeEach } from 'vitest'
import { CaptureWatchdog } from '../src/camera/watchdog'

let t = 0
const now = () => t
beforeEach(() => {
  t = 0
})

test('ok mientras el tiempo de vídeo avanza', () => {
  const w = new CaptureWatchdog(now)
  w.frame(0.0)
  t = 1000
  w.frame(0.9)
  t = 6000
  w.frame(5.8)
  expect(w.ok).toBe(true)
})

test('parada si el tiempo de vídeo no avanza en 5 s', () => {
  const w = new CaptureWatchdog(now)
  w.frame(3.0)
  t = 4999
  w.frame(3.0)
  expect(w.ok).toBe(true)
  t = 5000
  w.frame(3.0)
  expect(w.ok).toBe(false)
})

test('se recupera cuando vuelve a avanzar', () => {
  const w = new CaptureWatchdog(now)
  w.frame(3.0)
  t = 6000
  w.frame(3.0)
  expect(w.ok).toBe(false)
  t = 7000
  w.frame(3.5)
  expect(w.ok).toBe(true)
})

test('una pista terminada es parada hasta restarted()', () => {
  const w = new CaptureWatchdog(now)
  w.frame(1)
  w.trackEnded()
  expect(w.ok).toBe(false)
  t = 100
  w.frame(2)
  expect(w.ok).toBe(false)
  w.restarted()
  t = 200
  w.frame(0.1)
  expect(w.ok).toBe(true)
})

test('recién creado, sin fotogramas, aún es ok durante 5 s', () => {
  const w = new CaptureWatchdog(now)
  t = 4999
  expect(w.ok).toBe(true)
  t = 5000
  expect(w.ok).toBe(false)
})

test('tras restarted(), un tiempo menor que el anterior cuenta como avance', () => {
  const w = new CaptureWatchdog(now)
  w.frame(120)
  t = 1000
  w.frame(121)
  w.restarted()
  t = 2000
  w.frame(0.1)
  t = 6900
  w.frame(4.9)
  expect(w.ok).toBe(true)
})
