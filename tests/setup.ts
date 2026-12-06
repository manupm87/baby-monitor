// Before each test file: the browser "prefers" Spanish, so `T` is the Spanish dictionary whatever the
// machine's language (Node also has navigator.languages, with the system language).
const spanish = ['es-ES']
if (typeof globalThis.navigator === 'object' && globalThis.navigator !== null)
  Object.defineProperty(globalThis.navigator, 'languages', { value: spanish, configurable: true })
else Object.defineProperty(globalThis, 'navigator', { value: { languages: spanish }, configurable: true })
