// Pairing code ("casa" internally): the shared secret that pairs the camera phone with its viewers.
// It travels only in the URL fragment (#casa=…&modo=ver), never in the query string.

export const CODE_LENGTH = 20
export const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789' // sin i, l, o, 0, 1
export const STORAGE_KEY = 'bm.casa'

export type CodeStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const CODE_PARAM = 'casa'
const MODE_PARAM = 'modo'
export type Mode = 'ver'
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

// The fragment read as parameters: `#casa=…`, `#casa=…&modo=ver`, `#modo=ver&casa=…`.
function hashParams(hash: string): URLSearchParams {
  return new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : '')
}

export function codeFromHash(hash: string): string | null {
  const code = hashParams(hash).get(CODE_PARAM)
  return isValidCode(code) ? code : null
}

// The code in something pasted by hand: the whole QR link (with or without `modo`), just its fragment
// (with or without `#`), or the bare code; surrounding spaces ignored. Never from the query string.
export function codeFromText(text: string): string | null {
  const trimmed = text.trim()
  const hashAt = trimmed.indexOf('#')
  if (hashAt < 0 && isValidCode(trimmed)) return trimmed
  return codeFromHash(hashAt >= 0 ? trimmed.slice(hashAt) : `#${trimmed}`)
}

// 'ver' when the link asks to open the viewer directly (the QR link does).
export function modeFromHash(hash: string): Mode | null {
  return hashParams(hash).get(MODE_PARAM) === 'ver' ? 'ver' : null
}

export function shareUrl(pageUrl: string, code: string): string {
  const url = new URL(pageUrl)
  url.search = ''
  url.hash = `${CODE_PARAM}=${code}&${MODE_PARAM}=ver`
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
