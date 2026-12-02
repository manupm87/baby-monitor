import { test, expect } from 'vitest'
import { BRIGHTNESS_MAX, BRIGHTNESS_MIN, LevelHistory, parseBrightness, rmsLevel, videoFilter } from '../src/viewer/meter'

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

test('el historial empieza vacío: 24 ceros salvo la última ranura', () => {
  const history = new LevelHistory()
  const bars = history.push(0.4, 1000)
  expect(bars).toHaveLength(24)
  expect(bars.slice(0, 23)).toEqual(Array(23).fill(0))
  expect(bars[23]).toBe(0.4)
})

test('dos muestras en la misma ranura dejan el máximo', () => {
  const history = new LevelHistory()
  history.push(0.3, 1000)
  expect(history.push(0.5, 1100).at(-1)).toBe(0.5)
  expect(history.push(0.2, 1200).at(-1)).toBe(0.5)
})

test('una muestra 500 ms después cae en la ranura siguiente', () => {
  const history = new LevelHistory()
  history.push(0.3, 1000)
  const bars = history.push(0.1, 1500)
  expect(bars.at(-1)).toBe(0.1)
  expect(bars.at(-2)).toBe(0.3)
  expect(bars.slice(0, 22)).toEqual(Array(22).fill(0))
})

test('tras 12 s sin muestras, lo anterior ya no está', () => {
  const history = new LevelHistory()
  history.push(0.9, 0)
  history.push(0.8, 400)
  const bars = history.push(0.1, 12_400)
  expect(bars.slice(0, 23)).toEqual(Array(23).fill(0))
  expect(bars[23]).toBe(0.1)
  // Un hueco sin muestras desplaza el historial: las ranuras van pegadas a `now`.
  const gap = new LevelHistory()
  gap.push(0.7, 0)
  expect(gap.push(0.2, 3000).slice(-7)).toEqual([0.7, 0, 0, 0, 0, 0, 0.2])
})

test('el número de ranuras y su duración se respetan', () => {
  const history = new LevelHistory(4, 100)
  history.push(0.5, 0)
  history.push(0.6, 100)
  history.push(0.7, 250)
  expect(history.push(0.8, 300)).toEqual([0.5, 0.6, 0, 0.8])
  expect(history.push(0.1, 500)).toEqual([0, 0.8, 0, 0.1])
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
