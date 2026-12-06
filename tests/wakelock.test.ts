import { test, expect } from 'vitest'
import { WakeKeeper } from '../src/wakelock'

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

test('unsupported: supported is false and acquire returns false', async () => {
  const keeper = new WakeKeeper({ request: null, isVisible: () => true })
  expect(keeper.supported).toBe(false)
  expect(await keeper.acquire()).toBe(false)
})

test('acquire requests the lock once', async () => {
  const lock = fakeLock()
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  expect(keeper.supported).toBe(true)
  expect(await keeper.acquire()).toBe(true)
  expect(lock.sentinels).toHaveLength(1)
})

test('on returning to the foreground it requests it again', async () => {
  const lock = fakeLock()
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  await keeper.acquire()
  await keeper.onVisibilityChange()
  expect(lock.sentinels).toHaveLength(2)
})

test('in the background it does not request it', async () => {
  const lock = fakeLock()
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => false })
  await keeper.acquire()
  await keeper.onVisibilityChange()
  expect(lock.sentinels).toHaveLength(1)
})

test('if request rejects, acquire returns false and does not throw', async () => {
  const keeper = new WakeKeeper({ request: () => Promise.reject(new Error('NotAllowedError')), isVisible: () => true })
  expect(await keeper.acquire()).toBe(false)
})

test('after release it does not request it again on returning to the foreground, and releases the one it had', async () => {
  const lock = fakeLock()
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  await keeper.acquire()
  await keeper.release()
  await keeper.onVisibilityChange()
  expect(lock.sentinels).toHaveLength(1)
  expect(lock.sentinels[0].released).toBe(true)
})

test('if release comes before request answers, it releases the lock that arrives late', async () => {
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

// A lock the browser can release on its own ('release' event).
function releasableLock(results: boolean[]) {
  const sentinels: { fire(): void }[] = []
  const request = async () => {
    if (results.shift() === false) throw new Error('NotAllowedError')
    const listeners: (() => void)[] = []
    const s = {
      release: async () => listeners.forEach((l) => l()),
      addEventListener: (_type: 'release', l: () => void) => void listeners.push(l),
      fire: () => listeners.forEach((l) => l()),
    }
    sentinels.push(s)
    return s
  }
  return { request, sentinels }
}

test('held: yes after a successful acquire', async () => {
  const lock = releasableLock([true])
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  expect(keeper.held).toBe(false)
  await keeper.acquire()
  expect(keeper.held).toBe(true)
})

test('held: no when the browser releases the lock', async () => {
  const lock = releasableLock([true])
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  await keeper.acquire()
  lock.sentinels[0].fire()
  expect(keeper.held).toBe(false)
})

test('held: no when the new request fails on returning to the foreground', async () => {
  const lock = releasableLock([true, false])
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  await keeper.acquire()
  await keeper.onVisibilityChange()
  expect(keeper.held).toBe(false)
})

test('held: yes again after a later successful acquire', async () => {
  const lock = releasableLock([true, false, true])
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  await keeper.acquire()
  await keeper.onVisibilityChange()
  expect(await keeper.acquire()).toBe(true)
  expect(keeper.held).toBe(true)
})

test('held: releasing the previous lock when renewing it does not leave held false', async () => {
  const lock = releasableLock([true, true])
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  await keeper.acquire()
  await keeper.onVisibilityChange()
  expect(keeper.held).toBe(true)
})

test('held: no after release()', async () => {
  const lock = releasableLock([true])
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  await keeper.acquire()
  await keeper.release()
  expect(keeper.held).toBe(false)
})

// Two acquire() at once (on mount and on a tap, or on returning to the foreground): one fails late.
function gatedLock() {
  const sentinels: { released: boolean }[] = []
  const gates: { ok: boolean; open: () => void }[] = []
  const request = () =>
    new Promise<{ release(): Promise<void> }>((resolve, reject) => {
      const gate = {
        ok: true,
        open: () => {
          if (!gate.ok) return reject(new Error('NotAllowedError'))
          const s = { released: false, release: async () => void (s.released = true) }
          sentinels.push(s)
          resolve(s)
        },
      }
      gates.push(gate)
    })
  return { request, sentinels, gates }
}

test('overlapping acquire(): the one failing late does not release the lock the other got', async () => {
  const lock = gatedLock()
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  const first = keeper.acquire()
  const second = keeper.acquire()
  lock.gates[0].ok = false
  lock.gates[1].open() // the second arrives first and succeeds
  expect(await second).toBe(true)
  lock.gates[0].open() // the first fails afterwards
  expect(await first).toBe(false)
  expect(keeper.held).toBe(true)
  expect(lock.sentinels[0].released).toBe(false)
})

test('overlapping acquire(): the one arriving late and succeeding replaces the previous one and releases it', async () => {
  const lock = gatedLock()
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  const first = keeper.acquire()
  const second = keeper.acquire()
  lock.gates[1].open()
  lock.gates[0].open()
  expect(await second).toBe(true)
  expect(await first).toBe(true)
  expect(keeper.held).toBe(true)
  expect(lock.sentinels.filter((s) => s.released)).toHaveLength(1)
})

test('a failure does release the lock there was when that attempt started', async () => {
  const lock = gatedLock()
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  const first = keeper.acquire()
  lock.gates[0].open()
  await first
  const again = keeper.acquire() // on returning to the foreground: the browser released the previous one
  lock.gates[1].ok = false
  lock.gates[1].open()
  expect(await again).toBe(false)
  expect(keeper.held).toBe(false)
  expect(lock.sentinels[0].released).toBe(true)
})
