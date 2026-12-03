// Antes de cada archivo de pruebas: el navegador "prefiere" español, así `T` es el diccionario español
// pase lo que pase en la máquina (Node también tiene navigator.languages, con el idioma del sistema).
const spanish = ['es-ES']
if (typeof globalThis.navigator === 'object' && globalThis.navigator !== null)
  Object.defineProperty(globalThis.navigator, 'languages', { value: spanish, configurable: true })
else Object.defineProperty(globalThis, 'navigator', { value: { languages: spanish }, configurable: true })
