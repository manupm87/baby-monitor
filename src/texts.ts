// UI text, in the browser's language: English (src/texts/en.ts, the base that defines the keys) or Spanish
// (src/texts/es.ts, with its style guide). Both dictionaries have the same keys; the rest of the code only
// uses `T`. Texts with {placeholders} are filled in with fill().
// (Both imports carry the extension because vite.config.ts loads this file too.)
import { en, type TextKey } from './texts/en.ts'
import { es } from './texts/es.ts'

export type { TextKey }
export type Lang = 'es' | 'en'

// The first entry in the list that is Spanish or English (any region) decides; if there is none, English.
export function pickLanguage(languages: readonly string[]): Lang {
  for (const tag of languages) {
    const match = /^(es|en)(?:-|$)/i.exec(tag.trim())
    if (match) return match[1].toLowerCase() as Lang
  }
  return 'en'
}

// The browser's preferences (Safari 16.4 has `languages`; if it were missing, `language`).
function browserLanguages(): readonly string[] {
  const nav = (globalThis as { navigator?: { languages?: readonly string[]; language?: string } }).navigator
  if (nav?.languages?.length) return nav.languages
  return nav?.language ? [nav.language] : []
}

// Decided once, on load. No manual picker.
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

// Text for a link error code (e.g. 'relay-failed'); a generic one if it isn't in the table.
export function errorText(code: string): string {
  // Own keys only: a code like 'constructor' must not find what is inherited from Object.
  return (Object.hasOwn(LINK_ERRORS, code) ? LINK_ERRORS[code] : undefined) ?? T['other connection error']
}
