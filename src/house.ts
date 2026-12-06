// Pairing code (the "house"): the shared secret that pairs the camera with its viewers.
// It travels only in the URL fragment (#house=…&mode=view), never in the query string.
// Links made by earlier versions use Spanish names (#casa=…&modo=ver). They are printed as QR codes and
// shared as links, so they are still accepted when reading; only the English names are generated.
// (Imports carry the extension: vite.config.ts loads this file too, through src/landing/page.ts.)
import { readMigrating } from './storage.ts'

export const CODE_LENGTH = 20
export const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789' // no i, l, o, 0, 1
export const STORAGE_KEY = 'bm.house'
// Where earlier versions stored the code: read as a fallback and moved to STORAGE_KEY, so that devices
// paired before the rename stay paired.
export const LEGACY_STORAGE_KEY = 'bm.casa'

export type CodeStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const CODE_PARAM = 'house'
const MODE_PARAM = 'mode'
const VIEW_MODE = 'view'
// The same parameters in links from earlier versions.
const LEGACY_CODE_PARAM = 'casa'
const LEGACY_MODE_PARAM = 'modo'
const LEGACY_VIEW_MODE = 'ver'
export type Mode = 'view'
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

// The fragment read as parameters: `#house=…`, `#house=…&mode=view`, `#mode=view&house=…` (or the
// legacy `#casa=…&modo=ver`).
function hashParams(hash: string): URLSearchParams {
  return new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : '')
}

export function codeFromHash(hash: string): string | null {
  const params = hashParams(hash)
  for (const name of [CODE_PARAM, LEGACY_CODE_PARAM]) {
    const code = params.get(name)
    if (isValidCode(code)) return code
  }
  return null
}

// The code in something pasted by hand: the whole QR link (with or without `mode`), just its fragment
// (with or without `#`), or the bare code; surrounding spaces ignored. Never from the query string.
export function codeFromText(text: string): string | null {
  const trimmed = text.trim()
  const hashAt = trimmed.indexOf('#')
  if (hashAt < 0 && isValidCode(trimmed)) return trimmed
  return codeFromHash(hashAt >= 0 ? trimmed.slice(hashAt) : `#${trimmed}`)
}

// 'view' when the link asks to open the viewer directly (the QR link does).
export function modeFromHash(hash: string): Mode | null {
  const params = hashParams(hash)
  return params.get(MODE_PARAM) === VIEW_MODE || params.get(LEGACY_MODE_PARAM) === LEGACY_VIEW_MODE ? 'view' : null
}

export function shareUrl(pageUrl: string, code: string): string {
  const url = new URL(pageUrl)
  url.search = ''
  url.hash = `${CODE_PARAM}=${code}&${MODE_PARAM}=${VIEW_MODE}`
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
  return storedCode(store)
}

// The stored code. One stored only under the legacy key is moved to the new one.
function storedCode(store: CodeStore): string | null {
  return readMigrating(store, STORAGE_KEY, LEGACY_STORAGE_KEY, isValidCode)
}

export function saveCode(store: CodeStore, code: string): void {
  store.setItem(STORAGE_KEY, code)
  store.removeItem(LEGACY_STORAGE_KEY)
}

// Under both keys: a code left under the legacy one would pair the device again on the next load.
export function forgetCode(store: CodeStore): void {
  store.removeItem(STORAGE_KEY)
  store.removeItem(LEGACY_STORAGE_KEY)
}
