import { test, expect } from 'vitest'
import { NIGHT_CONFIRM_MS, NightBoost, NightView } from '../src/viewer/nightview'

const clock = () => {
  let t = 0
  return { now: () => t, advance: (ms: number) => void (t += ms) }
}

test('the state comes from the beats, not from what was requested', () => {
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

test('if the beats do not show it after 6 s, it is unsupported until the next request', () => {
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
  v.ask() // another request: waits again
  expect(v.unsupported).toBe(false)
})

test('confirmed in time, no warning', () => {
  const c = clock()
  const v = new NightView(c.now)
  v.ask()
  c.advance(2000)
  v.beat(true)
  c.advance(10_000)
  expect(v.unsupported).toBe(false)
})

test('a late beat that confirms it clears the warning', () => {
  const c = clock()
  const v = new NightView(c.now)
  v.ask()
  c.advance(NIGHT_CONFIRM_MS + 1000)
  expect(v.unsupported).toBe(true)
  v.beat(true)
  expect(v.unsupported).toBe(false)
})

test('beat() says whether it confirms a request from this viewer, and only the first time', () => {
  const v = new NightView(() => 0)
  expect(v.beat(true)).toBe(false) // another viewer turned it on
  v.beat(false)
  v.ask()
  expect(v.beat(false)).toBe(false) // not yet
  expect(v.beat(true)).toBe(true)
  expect(v.beat(true)).toBe(false)
  v.ask() // ask to turn it off
  expect(v.beat(false)).toBe(true)
})

test('reset() leaves it off with no pending request', () => {
  const v = new NightView(() => 0)
  v.ask()
  v.beat(true)
  v.ask()
  v.reset()
  expect(v.on).toBe(false)
  expect(v.unsupported).toBe(false)
  expect(v.beat(false)).toBe(false)
})

test('NightBoost: raises brightness to the night mode level and remembers the previous one', () => {
  const boost = new NightBoost(200)
  expect(boost.raise(120)).toBe(200)
  expect(boost.end()).toBe(120)
})

test('NightBoost: if it was already above, it neither raises nor remembers anything', () => {
  const boost = new NightBoost(200)
  expect(boost.raise(250)).toBe(250)
  expect(boost.end()).toBeNull()
  expect(boost.raise(200)).toBe(200) // exactly at the minimum, neither
  expect(boost.end()).toBeNull()
})

test('NightBoost: end() returns what it remembered only once', () => {
  const boost = new NightBoost(200)
  boost.raise(80)
  expect(boost.end()).toBe(80)
  expect(boost.end()).toBeNull()
})

test('NightBoost: two raises without an end keep the first "before"', () => {
  const boost = new NightBoost(200)
  expect(boost.raise(120)).toBe(200)
  expect(boost.raise(150)).toBe(200)
  expect(boost.end()).toBe(120)
  expect(boost.end()).toBeNull()
})
