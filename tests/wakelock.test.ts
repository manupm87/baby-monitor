import { test, expect } from 'vitest'
import { WakeKeeper } from '../src/camera/wakelock'

type Sentinel = { release(): Promise<void>; released: boolean }

function fakeLock() {
  const sentinels: Sentinel[] = []
  const request = async () => {
    const s: Sentinel = {
      released: false,
      release: async () => {
        s.released = true
      },
    }
    sentinels.push(s)
    return s
  }
  return { request, sentinels }
}

test('sin soporte: supported es false y acquire devuelve false', async () => {
  const keeper = new WakeKeeper({ request: null, isVisible: () => true })
  expect(keeper.supported).toBe(false)
  expect(await keeper.acquire()).toBe(false)
})

test('acquire pide el bloqueo una vez', async () => {
  const lock = fakeLock()
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  expect(keeper.supported).toBe(true)
  expect(await keeper.acquire()).toBe(true)
  expect(lock.sentinels).toHaveLength(1)
})

test('al volver a primer plano lo pide de nuevo', async () => {
  const lock = fakeLock()
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  await keeper.acquire()
  await keeper.onVisibilityChange()
  expect(lock.sentinels).toHaveLength(2)
})

test('en segundo plano no lo pide', async () => {
  const lock = fakeLock()
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => false })
  await keeper.acquire()
  await keeper.onVisibilityChange()
  expect(lock.sentinels).toHaveLength(1)
})

test('si request rechaza, acquire devuelve false y no lanza', async () => {
  const keeper = new WakeKeeper({ request: () => Promise.reject(new Error('NotAllowedError')), isVisible: () => true })
  expect(await keeper.acquire()).toBe(false)
})

test('tras release no vuelve a pedirlo al volver a primer plano, y suelta el que tenía', async () => {
  const lock = fakeLock()
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  await keeper.acquire()
  await keeper.release()
  await keeper.onVisibilityChange()
  expect(lock.sentinels).toHaveLength(1)
  expect(lock.sentinels[0].released).toBe(true)
})

test('si release llega antes de que request responda, suelta el bloqueo que llega tarde', async () => {
  const lock = fakeLock()
  let resolve!: () => void
  const gate = new Promise<void>((r) => (resolve = r))
  const keeper = new WakeKeeper({
    request: async () => {
      await gate
      return lock.request()
    },
    isVisible: () => true,
  })
  const acquired = keeper.acquire()
  await keeper.release()
  resolve()
  expect(await acquired).toBe(false)
  expect(lock.sentinels[0].released).toBe(true)
})
