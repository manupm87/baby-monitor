import { test, expect } from 'vitest'
import { readMigrating } from '../src/storage'

const mem = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init))
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}

test('readMigrating: the new key wins', () => {
  const s = mem({ 'bm.brightness': '180', 'bm.brillo': '250' })
  expect(readMigrating(s, 'bm.brightness', 'bm.brillo')).toBe('180')
  expect(s.m.get('bm.brillo')).toBe('250') // untouched
})

test('readMigrating: a value only under the legacy key (bm.brillo) is returned and moved', () => {
  const s = mem({ 'bm.brillo': '250' })
  expect(readMigrating(s, 'bm.brightness', 'bm.brillo')).toBe('250')
  expect(Object.fromEntries(s.m)).toEqual({ 'bm.brightness': '250' })
})

test('readMigrating: nothing under either key is null', () => {
  expect(readMigrating(mem(), 'bm.brightness', 'bm.brillo')).toBeNull()
})

test('readMigrating: with `accept`, invalid values are ignored and an invalid legacy one is not moved', () => {
  const ok = (v: string) => /^\d+$/.test(v)
  const s = mem({ 'bm.brightness': 'abc', 'bm.brillo': 'xyz' })
  expect(readMigrating(s, 'bm.brightness', 'bm.brillo', ok)).toBeNull()
  expect(Object.fromEntries(s.m)).toEqual({ 'bm.brightness': 'abc', 'bm.brillo': 'xyz' })
})
