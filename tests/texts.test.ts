import { test, expect } from 'vitest'
import { T, errorText } from '../src/texts'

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
