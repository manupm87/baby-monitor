// Storage keys renamed from Spanish to English: the value under the old key is read as a fallback and
// moved to the new one, so that what a device remembered before the rename is kept.

export type KeyStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

// The value under `key`; if there is none, the one under `legacyKey`, moved to `key` (only if `accept`
// takes it: an invalid legacy value is left alone and ignored, like an invalid current one).
export function readMigrating(
  store: KeyStore,
  key: string,
  legacyKey: string,
  accept: (value: string) => boolean = () => true,
): string | null {
  const current = store.getItem(key)
  if (current !== null && accept(current)) return current
  const legacy = store.getItem(legacyKey)
  if (legacy === null || !accept(legacy)) return null
  try {
    store.setItem(key, legacy)
    store.removeItem(legacyKey)
  } catch {
    // Not moved (storage full or blocked): it is read from the legacy key again next time.
  }
  return legacy
}
