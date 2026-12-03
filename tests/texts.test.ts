import { test, expect } from 'vitest'
import { DICTIONARIES, LANG, T, errorText, pickLanguage } from '../src/texts'
import { en } from '../src/texts/en'
import { es } from '../src/texts/es'

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

test('español e inglés tienen las mismas claves', () => {
  expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort())
  expect(DICTIONARIES).toEqual({ es, en })
})

test('en cada clave, los dos idiomas llevan los mismos {marcadores}', () => {
  for (const key of Object.keys(es) as (keyof typeof es)[]) expect([key, placeholders(en[key])]).toEqual([key, placeholders(es[key])])
})

test('ningún texto está vacío ni sin traducir por descuido', () => {
  for (const dict of [es, en]) for (const text of Object.values(dict)) expect(text.trim()).not.toBe('')
  // Los títulos y botones en inglés no son la palabra española (salvo las que coinciden de verdad).
  const same = (Object.keys(es) as (keyof typeof es)[]).filter((k) => es[k] === en[k])
  expect(same.sort()).toEqual(['diag error', 'diag pista audio'])
})

test('el inglés sigue el glosario: sin "phone", sin exclamaciones, "Wi-Fi" así escrito', () => {
  for (const text of Object.values(en)) {
    expect(text).not.toMatch(/\b(i)?phones?\b/i) // "microphone" sí
    expect(text).not.toContain('!')
    expect(text).not.toMatch(/\bwifi\b|WiFi|Wi-fi|wi-fi|Wifi/)
  }
})

test('el idioma: el primero de la lista que sea español o inglés; si no hay, inglés', () => {
  expect(pickLanguage(['es-ES'])).toBe('es')
  expect(pickLanguage(['en-GB'])).toBe('en')
  expect(pickLanguage(['ca', 'es'])).toBe('es')
  expect(pickLanguage(['fr', 'de'])).toBe('en')
  expect(pickLanguage([])).toBe('en')
  // Más casos: el orden manda, y "est" (estonio en algunas listas) o "eu" no cuentan como español.
  expect(pickLanguage(['en-US', 'es-ES'])).toBe('en')
  expect(pickLanguage(['ES-mx'])).toBe('es')
  expect(pickLanguage(['et', 'eu', 'es-419'])).toBe('es')
})

test('las pruebas de unidad van en español, sea cual sea el idioma de la máquina (tests/setup.ts)', () => {
  expect(LANG).toBe('es')
  expect(T).toBe(es)
})

test('errorText traduce los errores conocidos del enlace', () => {
  expect(errorText('relay-failed')).toBe(T['relay-failed'])
  expect(errorText('peer-connect-failed')).toBe(T['peer-connect-failed'])
})

test('errorText da un texto genérico en español para un código desconocido', () => {
  expect(errorText('ice-gremlins')).toBe(T['otro error de conexión'])
  expect(errorText('volver')).toBe(T['otro error de conexión']) // otras claves de la tabla no son errores
})

test('errorText no devuelve propiedades heredadas de Object', () => {
  for (const code of ['constructor', 'toString', '__proto__', 'hasOwnProperty'])
    expect(errorText(code)).toBe(T['otro error de conexión'])
})

test('decrypt-failed tiene su texto', () => {
  expect(errorText('decrypt-failed')).toBe('El emparejamiento no coincide. Vuelve a escanear el QR.')
})

test('ningún texto de la interfaz habla de "casa"', () => {
  expect(Object.values(T).filter((text) => /casa/i.test(text))).toEqual([])
})
