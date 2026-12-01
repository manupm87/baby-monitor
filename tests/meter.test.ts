import { test, expect } from 'vitest'
import { BRIGHTNESS_MAX, BRIGHTNESS_MIN, PeakHold, parseBrightness, rmsLevel, videoFilter } from '../src/viewer/meter'

const sine = (amp: number) => Float32Array.from({ length: 2048 }, (_, i) => amp * Math.sin((2 * Math.PI * i) / 64))
test('silencio es 0', () => {
  expect(rmsLevel(new Float32Array(2048))).toBe(0)
})
test('seno a escala completa ≈ 0.95', () => {
  expect(rmsLevel(sine(1))).toBeCloseTo(0.95, 2)
})
test('seno a -40 dB de pico ≈ 0.28', () => {
  expect(rmsLevel(sine(0.01))).toBeCloseTo(0.283, 2)
})
test('por debajo de -60 dB es 0', () => {
  expect(rmsLevel(sine(0.0005))).toBe(0)
})
test('un array vacío es 0', () => {
  expect(rmsLevel(new Float32Array(0))).toBe(0)
})
test('una señal por encima de escala completa no pasa de 1', () => {
  expect(rmsLevel(Float32Array.from({ length: 64 }, () => 4))).toBe(1)
})

test('el pico es el máximo de los últimos 10 s', () => {
  const peak = new PeakHold(10_000)
  expect(peak.push(0.2, 0)).toBe(0.2)
  expect(peak.push(0.8, 1000)).toBe(0.8)
  expect(peak.push(0.1, 5000)).toBe(0.8)
  expect(peak.push(0.1, 10_999)).toBe(0.8)
  expect(peak.push(0.3, 11_001)).toBe(0.3) // el 0.8 de t=1000 ya tiene más de 10 s
})

test('el brillo guardado se lee dentro del rango, y por defecto es el mínimo', () => {
  expect([BRIGHTNESS_MIN, BRIGHTNESS_MAX]).toEqual([100, 300])
  expect(parseBrightness(null)).toBe(100)
  expect(parseBrightness('180')).toBe(180)
  expect(parseBrightness('9000')).toBe(300)
  expect(parseBrightness('20')).toBe(100)
  expect(parseBrightness('abc')).toBe(100)
  expect(parseBrightness('')).toBe(100)
})

test('el filtro del vídeo: brillo, y además contraste con el modo noche', () => {
  expect(videoFilter(150, false)).toBe('brightness(150%)')
  expect(videoFilter(220, true)).toBe('brightness(220%) contrast(130%)')
})
