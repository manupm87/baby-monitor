import { test, expect } from 'vitest'
import {
  CODE_ALPHABET,
  STORAGE_KEY,
  codeFromHash,
  forgetCode,
  generateCode,
  isValidCode,
  resolveCode,
  shareUrl,
} from '../src/house'

const mem = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init))
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}
const A = 'abcdefghjkmnpqrstuvw', B = 'xyz23456789abcdefghj'   // dos códigos válidos de 20

test('generateCode: 20 caracteres del alfabeto y distinto cada vez', () => {
  const a = generateCode(), b = generateCode()
  expect(a).toHaveLength(20)
  expect([...a].every(c => CODE_ALPHABET.includes(c))).toBe(true)
  expect(a).not.toBe(b)
})
test('isValidCode rechaza longitud, mayúsculas y caracteres ambiguos', () => {
  expect(isValidCode(A)).toBe(true)
  expect(isValidCode(A.slice(1))).toBe(false)
  expect(isValidCode(A.toUpperCase())).toBe(false)
  expect(isValidCode('l'.repeat(20))).toBe(false)
  expect(isValidCode(null)).toBe(false)
})
test('codeFromHash', () => {
  expect(codeFromHash(`#casa=${A}`)).toBe(A)
  expect(codeFromHash('')).toBeNull()
  expect(codeFromHash('#casa=<script>alert(1)</script>')).toBeNull()
  expect(codeFromHash(`#otra=${A}`)).toBeNull()
})
test('shareUrl usa fragmento y descarta query y fragmento previos', () => {
  expect(shareUrl('https://x.github.io/baby-monitor/?a=1#viejo', A)).toBe(`https://x.github.io/baby-monitor/#casa=${A}`)
})
test('resolveCode: sin fragmento ni guardado devuelve null', () => {
  expect(resolveCode('', mem())).toBeNull()
})
test('resolveCode: el fragmento válido gana y se guarda', () => {
  const s = mem({ [STORAGE_KEY]: B })
  expect(resolveCode(`#casa=${A}`, s)).toBe(A)
  expect(s.getItem(STORAGE_KEY)).toBe(A)
})
test('resolveCode: un fragmento inválido no pisa el guardado', () => {
  const s = mem({ [STORAGE_KEY]: B })
  expect(resolveCode('#casa=nope', s)).toBe(B)
  expect(s.getItem(STORAGE_KEY)).toBe(B)
})
test('resolveCode: un valor guardado corrupto se trata como ausente', () => {
  expect(resolveCode('', mem({ [STORAGE_KEY]: 'x' }))).toBeNull()
})
test('forgetCode borra', () => {
  const s = mem({ [STORAGE_KEY]: A }); forgetCode(s)
  expect(resolveCode('', s)).toBeNull()
})
