// What Trystero 0.27 uses without checking and Safari only ships after iOS 16.4:
// Promise.withResolvers (Safari 17.4), AbortSignal.any (17.4) and Set.prototype.difference (17.0).
// Small hand-written versions; only installed if missing. Imported first thing in main.ts.
// (Everything else its bundled code uses is either already in Safari 16.4 or checked before use:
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
  const stop = new AbortController() // drops the listeners on the others when aborting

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
