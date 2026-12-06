import { test, expect } from 'vitest'
import {
  CODE_ALPHABET,
  LEGACY_STORAGE_KEY,
  STORAGE_KEY,
  codeFromHash,
  codeFromText,
  forgetCode,
  generateCode,
  isValidCode,
  modeFromHash,
  resolveCode,
  shareUrl,
} from '../src/house'

const mem = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init))
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}
const A = 'abcdefghjkmnpqrstuvw', B = 'xyz23456789abcdefghj'   // two valid 20-character codes

test('generateCode: 20 characters from the alphabet, different every time', () => {
  const a = generateCode(), b = generateCode()
  expect(a).toHaveLength(20)
  expect([...a].every(c => CODE_ALPHABET.includes(c))).toBe(true)
  expect(a).not.toBe(b)
})
test('isValidCode rejects wrong length, upper case and ambiguous characters', () => {
  expect(isValidCode(A)).toBe(true)
  expect(isValidCode(A.slice(1))).toBe(false)
  expect(isValidCode(A.toUpperCase())).toBe(false)
  expect(isValidCode('l'.repeat(20))).toBe(false)
  expect(isValidCode(null)).toBe(false)
})
test('codeFromHash', () => {
  expect(codeFromHash(`#house=${A}`)).toBe(A)
  expect(codeFromHash('')).toBeNull()
  expect(codeFromHash('#house=<script>alert(1)</script>')).toBeNull()
  expect(codeFromHash(`#other=${A}`)).toBeNull()
})
test('codeFromHash accepts the mode after or before the code', () => {
  expect(codeFromHash(`#house=${A}&mode=view`)).toBe(A)
  expect(codeFromHash(`#mode=view&house=${A}`)).toBe(A)
})
test('codeFromHash: an invalid code with a mode is still null', () => {
  expect(codeFromHash('#house=nope&mode=view')).toBeNull()
  expect(codeFromHash('#mode=view')).toBeNull()
})
test('codeFromHash: links from earlier versions (#casa=…&modo=ver) still work', () => {
  expect(codeFromHash(`#casa=${A}`)).toBe(A)
  expect(codeFromHash(`#casa=${A}&modo=ver`)).toBe(A)
  expect(codeFromHash(`#modo=ver&casa=${A}`)).toBe(A)
  expect(codeFromHash('#casa=<script>alert(1)</script>')).toBeNull()
  // The new name wins; an invalid one doesn't hide a valid legacy one.
  expect(codeFromHash(`#house=${A}&casa=${B}`)).toBe(A)
  expect(codeFromHash(`#house=nope&casa=${B}`)).toBe(B)
})
test('modeFromHash: "view" only with mode=view (or the legacy modo=ver)', () => {
  expect(modeFromHash(`#house=${A}&mode=view`)).toBe('view')
  expect(modeFromHash(`#casa=${A}&modo=ver`)).toBe('view')
  expect(modeFromHash(`#modo=ver&casa=${A}`)).toBe('view')
  expect(modeFromHash(`#house=${A}`)).toBeNull()
  expect(modeFromHash(`#mode=other&house=${A}`)).toBeNull()
  // The value goes with its own parameter's language.
  expect(modeFromHash(`#house=${A}&mode=ver`)).toBeNull()
  expect(modeFromHash(`#house=${A}&modo=view`)).toBeNull()
  expect(modeFromHash('')).toBeNull()
})
test('shareUrl uses the fragment with the English names, opens the viewer and drops any previous query and fragment', () => {
  expect(shareUrl('https://x.github.io/baby-monitor/?a=1#old', A)).toBe(`https://x.github.io/baby-monitor/#house=${A}&mode=view`)
})
test('resolveCode: with no fragment and nothing stored it returns null', () => {
  expect(resolveCode('', mem())).toBeNull()
})
test('resolveCode: a valid fragment wins and is stored', () => {
  const s = mem({ [STORAGE_KEY]: B })
  expect(resolveCode(`#house=${A}`, s)).toBe(A)
  expect(s.getItem(STORAGE_KEY)).toBe(A)
})
test('resolveCode: a code from a legacy link is stored under the new key', () => {
  const s = mem({ [LEGACY_STORAGE_KEY]: B })
  expect(resolveCode(`#casa=${A}&modo=ver`, s)).toBe(A)
  expect(s.getItem(STORAGE_KEY)).toBe(A)
  expect(s.getItem(LEGACY_STORAGE_KEY)).toBeNull()
})
test('resolveCode: an invalid fragment does not overwrite the stored code', () => {
  const s = mem({ [STORAGE_KEY]: B })
  expect(resolveCode('#house=nope', s)).toBe(B)
  expect(s.getItem(STORAGE_KEY)).toBe(B)
})
test('resolveCode: a corrupt stored value is treated as absent', () => {
  expect(resolveCode('', mem({ [STORAGE_KEY]: 'x' }))).toBeNull()
})
test('the storage keys: bm.house, and bm.casa from earlier versions', () => {
  expect(STORAGE_KEY).toBe('bm.house')
  expect(LEGACY_STORAGE_KEY).toBe('bm.casa')
})
test('resolveCode: a code stored by an earlier version (bm.casa) is kept and moved to the new key', () => {
  const s = mem({ [LEGACY_STORAGE_KEY]: A })
  expect(resolveCode('', s)).toBe(A)
  expect(s.getItem(STORAGE_KEY)).toBe(A)
  expect(s.getItem(LEGACY_STORAGE_KEY)).toBeNull()
  // And the next time it comes from the new key.
  expect(resolveCode('', s)).toBe(A)
})
test('resolveCode: the new key wins over the legacy one; a corrupt one falls back to the legacy one', () => {
  expect(resolveCode('', mem({ [STORAGE_KEY]: A, [LEGACY_STORAGE_KEY]: B }))).toBe(A)
  const s = mem({ [STORAGE_KEY]: 'x', [LEGACY_STORAGE_KEY]: B })
  expect(resolveCode('', s)).toBe(B)
  expect(s.getItem(STORAGE_KEY)).toBe(B)
})
test('resolveCode: an invalid legacy value is ignored and left alone', () => {
  const s = mem({ [LEGACY_STORAGE_KEY]: 'x' })
  expect(resolveCode('', s)).toBeNull()
  expect(s.getItem(STORAGE_KEY)).toBeNull()
  expect(s.getItem(LEGACY_STORAGE_KEY)).toBe('x')
})
test('resolveCode: if moving fails (storage full), the legacy code is still used', () => {
  const s = mem({ [LEGACY_STORAGE_KEY]: A })
  const full = { ...s, setItem: () => { throw new Error('QuotaExceededError') } }
  expect(resolveCode('', full)).toBe(A)
  expect(s.getItem(LEGACY_STORAGE_KEY)).toBe(A)
})
test('forgetCode deletes', () => {
  const s = mem({ [STORAGE_KEY]: A }); forgetCode(s)
  expect(resolveCode('', s)).toBeNull()
})
test('forgetCode also deletes a code under the legacy key (otherwise it would pair the device again)', () => {
  const s = mem({ [STORAGE_KEY]: A, [LEGACY_STORAGE_KEY]: B }); forgetCode(s)
  expect(resolveCode('', s)).toBeNull()
  expect(s.getItem(LEGACY_STORAGE_KEY)).toBeNull()
})
test('codeFromText: the whole QR link, with or without the mode, and with surrounding spaces', () => {
  expect(codeFromText(`https://x.github.io/baby-monitor/#house=${A}&mode=view`)).toBe(A)
  expect(codeFromText(`https://x.github.io/baby-monitor/#house=${A}`)).toBe(A)
  expect(codeFromText(`  https://x.github.io/baby-monitor/#mode=view&house=${A}
`)).toBe(A)
  expect(codeFromText(shareUrl('https://x.github.io/baby-monitor/', B))).toBe(B)
  // A link copied from an earlier version.
  expect(codeFromText(`https://x.github.io/baby-monitor/#casa=${A}&modo=ver`)).toBe(A)
})
test('codeFromText: just the fragment, or just the code', () => {
  expect(codeFromText(`#house=${A}&mode=view`)).toBe(A)
  expect(codeFromText(`house=${A}&mode=view`)).toBe(A)
  expect(codeFromText(`house=${A}`)).toBe(A)
  expect(codeFromText(`casa=${A}`)).toBe(A)
  expect(codeFromText(A)).toBe(A)
  expect(codeFromText(` ${A}  `)).toBe(A)
})
test('codeFromText: anything without a valid code is null', () => {
  expect(codeFromText('')).toBeNull()
  expect(codeFromText('   ')).toBeNull()
  expect(codeFromText('hello')).toBeNull()
  expect(codeFromText('https://x.github.io/baby-monitor/')).toBeNull()
  expect(codeFromText('https://x.github.io/baby-monitor/#house=nope&mode=view')).toBeNull()
  expect(codeFromText(`https://x.github.io/baby-monitor/?house=${A}`)).toBeNull() // never in the query
  expect(codeFromText(`https://x.github.io/baby-monitor/?casa=${A}`)).toBeNull()
  expect(codeFromText(A.toUpperCase())).toBeNull()
  expect(codeFromText(A.slice(1))).toBeNull()
})
