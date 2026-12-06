import { test, expect, beforeEach } from 'vitest'
import { CaptureWatchdog, tracksAlive } from '../src/camera/watchdog'

let t = 0
const now = () => t
beforeEach(() => {
  t = 0
})

test('ok while the video time moves forward', () => {
  const w = new CaptureWatchdog(now)
  w.frame(0.0)
  t = 1000
  w.frame(0.9)
  t = 6000
  w.frame(5.8)
  expect(w.ok).toBe(true)
})

test('stopped if the video time does not move for 5 s', () => {
  const w = new CaptureWatchdog(now)
  w.frame(3.0)
  t = 4999
  w.frame(3.0)
  expect(w.ok).toBe(true)
  t = 5000
  w.frame(3.0)
  expect(w.ok).toBe(false)
})

test('recovers when it moves forward again', () => {
  const w = new CaptureWatchdog(now)
  w.frame(3.0)
  t = 6000
  w.frame(3.0)
  expect(w.ok).toBe(false)
  t = 7000
  w.frame(3.5)
  expect(w.ok).toBe(true)
})

test('an ended track means stopped until restarted()', () => {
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

test('freshly created, with no frames, is still ok for 5 s', () => {
  const w = new CaptureWatchdog(now)
  t = 4999
  expect(w.ok).toBe(true)
  t = 5000
  expect(w.ok).toBe(false)
})

test('after restarted(), a time lower than the previous one counts as progress', () => {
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

const video = (readyState: 'live' | 'ended' = 'live', muted = false) => ({ kind: 'video', readyState, muted })
const audio = (readyState: 'live' | 'ended' = 'live', muted = false) => ({ kind: 'audio', readyState, muted })

test('tracksAlive: live, unmuted video and audio → alive', () => {
  expect(tracksAlive([video(), audio()])).toBe(true)
})

test('tracksAlive: muted video → not alive', () => {
  expect(tracksAlive([video('live', true), audio()])).toBe(false)
})

test('tracksAlive: ended video → not alive', () => {
  expect(tracksAlive([video('ended'), audio()])).toBe(false)
})

test('tracksAlive: no video track → not alive', () => {
  expect(tracksAlive([audio()])).toBe(false)
})

test('tracksAlive: muted or ended audio → not alive', () => {
  expect(tracksAlive([video(), audio('live', true)])).toBe(false)
  expect(tracksAlive([video(), audio('ended')])).toBe(false)
})

test('tracksAlive: no audio track → not alive', () => {
  expect(tracksAlive([video()])).toBe(false)
})
