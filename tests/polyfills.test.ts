import { test, expect, afterEach } from 'vitest'
import { installPolyfills } from '../src/polyfills'

// Each test removes the native version, installs ours and checks it against the definition.
type Anyish = Record<string, unknown>
const saved: [Anyish, string, PropertyDescriptor | undefined][] = []
const remove = (owner: object, name: string) => {
  const o = owner as Anyish
  saved.push([o, name, Object.getOwnPropertyDescriptor(o, name)])
  delete o[name]
  expect(name in o).toBe(false)
}
afterEach(() => {
  for (const [o, name, d] of saved.splice(0).reverse()) {
    delete o[name]
    if (d) Object.defineProperty(o, name, d)
  }
})

type WithResolvers = <T>() => { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void }
type AnySignal = (signals: AbortSignal[]) => AbortSignal
type Difference = <T>(this: Set<T>, other: { has(v: T): boolean; size: number; keys(): Iterator<T> }) => Set<T>

const P = Promise as unknown as { withResolvers: WithResolvers }
const A = AbortSignal as unknown as { any: AnySignal }
const S = Set.prototype as unknown as { difference: Difference }

test('Promise.withResolvers: resolve and reject from outside', async () => {
  const native = P.withResolvers
  remove(Promise, 'withResolvers')
  installPolyfills()
  expect(P.withResolvers).not.toBe(native)
  const ok = P.withResolvers<number>()
  expect(ok.promise).toBeInstanceOf(Promise)
  ok.resolve(7)
  expect(await ok.promise).toBe(7)
  const ko = P.withResolvers<number>()
  ko.reject(new Error('no'))
  await expect(ko.promise).rejects.toThrow('no')
  // Not enumerable, like the native one.
  expect(Object.keys(Promise)).not.toContain('withResolvers')
})

test('AbortSignal.any: aborts with the reason of the first aborted signal', () => {
  remove(AbortSignal, 'any')
  installPolyfills()
  const a = new AbortController()
  const b = new AbortController()
  const any = A.any([a.signal, b.signal])
  expect(any.aborted).toBe(false)
  let events = 0
  any.addEventListener('abort', () => events++)
  b.abort('b')
  expect(any.aborted).toBe(true)
  expect(any.reason).toBe('b')
  a.abort('a')
  expect(any.reason).toBe('b')
  expect(events).toBe(1)
})

test('AbortSignal.any: already aborted from the start if any one is', () => {
  remove(AbortSignal, 'any')
  installPolyfills()
  const a = new AbortController()
  a.abort('already')
  const any = A.any([new AbortController().signal, a.signal])
  expect(any.aborted).toBe(true)
  expect(any.reason).toBe('already')
  expect(A.any([]).aborted).toBe(false)
})

test('Set.prototype.difference: the items of this set not in the other, in order', () => {
  remove(Set.prototype, 'difference')
  installPolyfills()
  const a = new Set([1, 2, 3, 4])
  const d = S.difference.call(a, new Set([2, 4, 9]))
  expect([...d]).toEqual([1, 3])
  expect(d).not.toBe(a)
  expect([...a]).toEqual([1, 2, 3, 4])
  // Any "set-like" object (size, has, keys) works, e.g. a Map.
  expect([...S.difference.call(a, new Map([[1, 'x']]))]).toEqual([2, 3, 4])
  expect(Object.keys(Set.prototype)).not.toContain('difference')
})

test('does not touch what already exists', () => {
  const nativeWR = P.withResolvers
  const nativeAny = A.any
  const nativeDiff = S.difference
  installPolyfills()
  expect(P.withResolvers).toBe(nativeWR)
  expect(A.any).toBe(nativeAny)
  expect(S.difference).toBe(nativeDiff)
})
