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

// Un bloqueo que el navegador puede soltar por su cuenta (evento 'release').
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

test('held: sí tras un acquire que funciona', async () => {
  const lock = releasableLock([true])
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  expect(keeper.held).toBe(false)
  await keeper.acquire()
  expect(keeper.held).toBe(true)
})

test('held: no cuando el navegador suelta el bloqueo', async () => {
  const lock = releasableLock([true])
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  await keeper.acquire()
  lock.sentinels[0].fire()
  expect(keeper.held).toBe(false)
})

test('held: no cuando falla la nueva petición al volver a primer plano', async () => {
  const lock = releasableLock([true, false])
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  await keeper.acquire()
  await keeper.onVisibilityChange()
  expect(keeper.held).toBe(false)
})

test('held: otra vez sí tras un acquire posterior que funciona', async () => {
  const lock = releasableLock([true, false, true])
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  await keeper.acquire()
  await keeper.onVisibilityChange()
  expect(await keeper.acquire()).toBe(true)
  expect(keeper.held).toBe(true)
})

test('held: soltar el bloqueo anterior al renovarlo no deja held en falso', async () => {
  const lock = releasableLock([true, true])
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  await keeper.acquire()
  await keeper.onVisibilityChange()
  expect(keeper.held).toBe(true)
})

test('held: no tras release()', async () => {
  const lock = releasableLock([true])
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  await keeper.acquire()
  await keeper.release()
  expect(keeper.held).toBe(false)
})

// Dos acquire() a la vez (al montar y en un toque, o al volver a primer plano): uno falla tarde.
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

test('acquire() solapados: el que falla tarde no suelta el bloqueo que consiguió el otro', async () => {
  const lock = gatedLock()
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  const first = keeper.acquire()
  const second = keeper.acquire()
  lock.gates[0].ok = false
  lock.gates[1].open() // el segundo llega antes y funciona
  expect(await second).toBe(true)
  lock.gates[0].open() // el primero falla después
  expect(await first).toBe(false)
  expect(keeper.held).toBe(true)
  expect(lock.sentinels[0].released).toBe(false)
})

test('acquire() solapados: el que llega tarde y funciona sustituye al anterior y lo suelta', async () => {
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

test('un fallo sí suelta el bloqueo que había al empezar ese intento', async () => {
  const lock = gatedLock()
  const keeper = new WakeKeeper({ request: lock.request, isVisible: () => true })
  const first = keeper.acquire()
  lock.gates[0].open()
  await first
  const again = keeper.acquire() // al volver a primer plano: el navegador soltó el anterior
  lock.gates[1].ok = false
  lock.gates[1].open()
  expect(await again).toBe(false)
  expect(keeper.held).toBe(false)
  expect(lock.sentinels[0].released).toBe(true)
})
