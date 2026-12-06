import { test, expect } from 'vitest'
import { BRIGHTNESS_MAX, BRIGHTNESS_MIN, LevelHistory, parseBrightness, rmsLevel, videoFilter } from '../src/viewer/meter'

const sine = (amp: number) => Float32Array.from({ length: 2048 }, (_, i) => amp * Math.sin((2 * Math.PI * i) / 64))
test('silence is 0', () => {
  expect(rmsLevel(new Float32Array(2048))).toBe(0)
})
test('full-scale sine ≈ 0.95', () => {
  expect(rmsLevel(sine(1))).toBeCloseTo(0.95, 2)
})
test('sine at -40 dB peak ≈ 0.28', () => {
  expect(rmsLevel(sine(0.01))).toBeCloseTo(0.283, 2)
})
test('below -60 dB is 0', () => {
  expect(rmsLevel(sine(0.0005))).toBe(0)
})
test('an empty array is 0', () => {
  expect(rmsLevel(new Float32Array(0))).toBe(0)
})
test('a signal above full scale does not exceed 1', () => {
  expect(rmsLevel(Float32Array.from({ length: 64 }, () => 4))).toBe(1)
})

test('the history starts empty: 24 zeros except the last slot', () => {
  const history = new LevelHistory()
  const bars = history.push(0.4, 1000)
  expect(bars).toHaveLength(24)
  expect(bars.slice(0, 23)).toEqual(Array(23).fill(0))
  expect(bars[23]).toBe(0.4)
})

test('two samples in the same slot keep the maximum', () => {
  const history = new LevelHistory()
  history.push(0.3, 1000)
  expect(history.push(0.5, 1100).at(-1)).toBe(0.5)
  expect(history.push(0.2, 1200).at(-1)).toBe(0.5)
})

test('a sample 500 ms later falls into the next slot', () => {
  const history = new LevelHistory()
  history.push(0.3, 1000)
  const bars = history.push(0.1, 1500)
  expect(bars.at(-1)).toBe(0.1)
  expect(bars.at(-2)).toBe(0.3)
  expect(bars.slice(0, 22)).toEqual(Array(22).fill(0))
})

test('after 12 s without samples, the earlier ones are gone', () => {
  const history = new LevelHistory()
  history.push(0.9, 0)
  history.push(0.8, 400)
  const bars = history.push(0.1, 12_400)
  expect(bars.slice(0, 23)).toEqual(Array(23).fill(0))
  expect(bars[23]).toBe(0.1)
  // A gap without samples shifts the history: the slots are anchored to `now`.
  const gap = new LevelHistory()
  gap.push(0.7, 0)
  expect(gap.push(0.2, 3000).slice(-7)).toEqual([0.7, 0, 0, 0, 0, 0, 0.2])
})

test('the number of slots and their duration are respected', () => {
  const history = new LevelHistory(4, 100)
  history.push(0.5, 0)
  history.push(0.6, 100)
  history.push(0.7, 250)
  expect(history.push(0.8, 300)).toEqual([0.5, 0.6, 0, 0.8])
  expect(history.push(0.1, 500)).toEqual([0, 0.8, 0, 0.1])
})

test('the stored brightness is read within the range, and defaults to the minimum', () => {
  expect([BRIGHTNESS_MIN, BRIGHTNESS_MAX]).toEqual([100, 300])
  expect(parseBrightness(null)).toBe(100)
  expect(parseBrightness('180')).toBe(180)
  expect(parseBrightness('9000')).toBe(300)
  expect(parseBrightness('20')).toBe(100)
  expect(parseBrightness('abc')).toBe(100)
  expect(parseBrightness('')).toBe(100)
})

test('the video filter: brightness, plus contrast with night mode', () => {
  expect(videoFilter(150, false)).toBe('brightness(150%)')
  expect(videoFilter(220, true)).toBe('brightness(220%) contrast(130%)')
})
