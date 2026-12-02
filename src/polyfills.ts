// Lo que Trystero 0.27 usa sin comprobar y que Safari no trae hasta después de iOS 16.4:
// Promise.withResolvers (Safari 17.4), AbortSignal.any (17.4) y Set.prototype.difference (17.0).
// Versiones pequeñas, escritas a mano; solo se ponen si faltan. Se importa lo primero en main.ts.
// (Lo demás que usa su código empaquetado o ya está en Safari 16.4 o lo comprueba antes de usarlo:
// Uint8Array toBase64/fromBase64/toHex.)

const define = (owner: object, name: string, value: unknown) => {
  if (name in owner) return
  Object.defineProperty(owner, name, { value, writable: true, configurable: true, enumerable: false })
}

function withResolvers<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function any(signals: Iterable<AbortSignal>): AbortSignal {
  const controller = new AbortController()
  const list = [...signals]
  const aborted = list.find((s) => s.aborted)
  if (aborted) {
    controller.abort(aborted.reason)
    return controller.signal
  }
  const stop = new AbortController() // suelta los listeners de las demás al abortar
  for (const s of list)
    s.addEventListener(
      'abort',
      () => {
        controller.abort(s.reason)
        stop.abort()
      },
      { once: true, signal: stop.signal },
    )
  return controller.signal
}

type SetLike<T> = { has(value: T): boolean }

function difference<T>(this: Set<T>, other: SetLike<T>): Set<T> {
  const result = new Set<T>()
  for (const value of this) if (!other.has(value)) result.add(value)
  return result
}

export function installPolyfills(): void {
  define(Promise, 'withResolvers', withResolvers)
  define(AbortSignal, 'any', any)
  define(Set.prototype, 'difference', difference)
}

installPolyfills()
