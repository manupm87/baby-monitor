import { test, expect } from 'vitest'
import { DICTIONARIES, LANG, T, errorText, pickLanguage } from '../src/texts'
import { en } from '../src/texts/en'
import { es } from '../src/texts/es'

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

test('Spanish and English have the same keys', () => {
  expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort())
  expect(DICTIONARIES).toEqual({ es, en })
})

test('for every key, both languages carry the same {placeholders}', () => {
  for (const key of Object.keys(en) as (keyof typeof en)[]) expect([key, placeholders(en[key])]).toEqual([key, placeholders(es[key])])
})

test('no text is empty or accidentally left untranslated', () => {
  for (const dict of [es, en]) for (const text of Object.values(dict)) expect(text.trim()).not.toBe('')
  // English titles and buttons aren't the Spanish word (except the ones that really are the same, like the brand).
  const same = (Object.keys(en) as (keyof typeof en)[]).filter((k) => es[k] === en[k])
  expect(same.sort()).toEqual(['diag error', 'diag track audio', 'title'])
})

test('English follows the glossary: no "phone", no exclamation marks, "Wi-Fi" spelt like that', () => {
  for (const text of Object.values(en)) {
    expect(text).not.toMatch(/\b(i)?phones?\b/i) // "microphone" is fine
    expect(text).not.toContain('!')
    expect(text).not.toMatch(/\bwifi\b|WiFi|Wi-fi|wi-fi|Wifi/)
  }
})

test('the language: the first in the list that is Spanish or English; if there is none, English', () => {
  expect(pickLanguage(['es-ES'])).toBe('es')
  expect(pickLanguage(['en-GB'])).toBe('en')
  expect(pickLanguage(['ca', 'es'])).toBe('es')
  expect(pickLanguage(['fr', 'de'])).toBe('en')
  expect(pickLanguage([])).toBe('en')
  // More cases: order decides, and "est" (Estonian in some lists) or "eu" don't count as Spanish.
  expect(pickLanguage(['en-US', 'es-ES'])).toBe('en')
  expect(pickLanguage(['ES-mx'])).toBe('es')
  expect(pickLanguage(['et', 'eu', 'es-419'])).toBe('es')
})

test('unit tests run in Spanish, whatever the machine language (tests/setup.ts)', () => {
  expect(LANG).toBe('es')
  expect(T).toBe(es)
})

test('errorText translates the known link errors', () => {
  expect(errorText('relay-failed')).toBe(T['relay-failed'])
  expect(errorText('peer-connect-failed')).toBe(T['peer-connect-failed'])
})

test('errorText gives a generic Spanish text for an unknown code', () => {
  expect(errorText('ice-gremlins')).toBe(T['other connection error'])
  expect(errorText('back')).toBe(T['other connection error']) // other keys in the table aren't errors
})

test('errorText does not return properties inherited from Object', () => {
  for (const code of ['constructor', 'toString', '__proto__', 'hasOwnProperty'])
    expect(errorText(code)).toBe(T['other connection error'])
})

test('decrypt-failed has its text', () => {
  expect(errorText('decrypt-failed')).toBe('El emparejamiento no coincide. Vuelve a escanear el QR.')
})

test('no UI text mentions "casa" (house)', () => {
  expect(Object.values(T).filter((text) => /casa/i.test(text))).toEqual([])
})
