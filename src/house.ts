// "Código de casa": the shared secret that pairs the camera phone with its viewers.
// It travels only in the URL fragment (#casa=…), never in the query string.

export const CODE_LENGTH = 20
export const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789' // sin i, l, o, 0, 1
export const STORAGE_KEY = 'bm.casa'

export type CodeStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const HASH_PREFIX = '#casa='
// Largest multiple of the alphabet size that fits in a byte (8 * 31 = 248):
// bytes at or above it are rejected so that `byte % 31` stays uniform.
const BYTE_LIMIT = 256 - (256 % CODE_ALPHABET.length)

export function generateCode(): string {
  let code = ''
  const bytes = new Uint8Array(CODE_LENGTH * 2)
  while (code.length < CODE_LENGTH) {
    crypto.getRandomValues(bytes)
    for (const byte of bytes) {
      if (byte >= BYTE_LIMIT) continue
      code += CODE_ALPHABET[byte % CODE_ALPHABET.length]
      if (code.length === CODE_LENGTH) break
    }
  }
  return code
}

export function isValidCode(s: unknown): s is string {
  return (
    typeof s === 'string' &&
    s.length === CODE_LENGTH &&
    [...s].every((c) => CODE_ALPHABET.includes(c))
  )
}

export function codeFromHash(hash: string): string | null {
  if (!hash.startsWith(HASH_PREFIX)) return null
  const code = hash.slice(HASH_PREFIX.length)
  return isValidCode(code) ? code : null
}

export function shareUrl(pageUrl: string, code: string): string {
  const url = new URL(pageUrl)
  url.search = ''
  url.hash = HASH_PREFIX.slice(1) + code
  return url.href
}

// A valid code in the fragment wins and is remembered; otherwise fall back to the
// stored code, ignoring anything stored that is not a valid code.
export function resolveCode(hash: string, store: CodeStore): string | null {
  const fromHash = codeFromHash(hash)
  if (fromHash) {
    saveCode(store, fromHash)
    return fromHash
  }
  const stored = store.getItem(STORAGE_KEY)
  return isValidCode(stored) ? stored : null
}

export function saveCode(store: CodeStore, code: string): void {
  store.setItem(STORAGE_KEY, code)
}

export function forgetCode(store: CodeStore): void {
  store.removeItem(STORAGE_KEY)
}
