// Textos de la interfaz, en el idioma del navegador: español (src/texts/es.ts, con el glosario) o inglés
// (src/texts/en.ts). Los dos diccionarios tienen las mismas claves; el resto del código solo usa `T`.
// Los textos con {marcadores} se completan con fill().
// (Las dos importaciones llevan la extensión porque este archivo lo carga también vite.config.ts.)
import { en } from './texts/en.ts'
import { es, type TextKey } from './texts/es.ts'

export type { TextKey }
export type Lang = 'es' | 'en'

// El primero de la lista que sea español o inglés (de cualquier región) decide; si no hay ninguno, inglés.
export function pickLanguage(languages: readonly string[]): Lang {
  for (const tag of languages) {
    const match = /^(es|en)(?:-|$)/i.exec(tag.trim())
    if (match) return match[1].toLowerCase() as Lang
  }
  return 'en'
}

// Las preferencias del navegador (Safari 16.4 tiene `languages`; si faltara, `language`).
function browserLanguages(): readonly string[] {
  const nav = (globalThis as { navigator?: { languages?: readonly string[]; language?: string } }).navigator
  if (nav?.languages?.length) return nav.languages
  return nav?.language ? [nav.language] : []
}

// Se decide una vez, al cargar. Sin selector manual.
export const LANG: Lang = pickLanguage(browserLanguages())

export const DICTIONARIES: Readonly<Record<Lang, Readonly<Record<TextKey, string>>>> = { es, en }

export const T: Readonly<Record<TextKey, string>> = DICTIONARIES[LANG]

export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match))
}

const LINK_ERRORS: Partial<Record<string, string>> = {
  'peer-connect-failed': T['peer-connect-failed'],
  'relay-failed': T['relay-failed'],
  'decrypt-failed': T['decrypt-failed'],
}

// Texto para un código de error del enlace (p. ej. 'relay-failed'); uno genérico si no está en la tabla.
export function errorText(code: string): string {
  // Solo claves propias: un código como 'constructor' no debe encontrar lo heredado de Object.
  return (Object.hasOwn(LINK_ERRORS, code) ? LINK_ERRORS[code] : undefined) ?? T['otro error de conexión']
}
