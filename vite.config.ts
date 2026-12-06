import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
// Con extensión, como todo lo que carga este archivo (src/landing/page.ts y lo que importa): así lo puede
// cargar también Node sin empaquetar, que es como Vite leerá su configuración.
import { landingLanguage, renderLanding } from './src/landing/page.ts'

// Tres páginas: la de presentación en español (index.html) y en inglés (en/index.html), y la versión web
// (app/index.html, la aplicación de src/main.ts).
const PAGES = { index: 'index.html', en: 'en/index.html', app: 'app/index.html' }

// Rellena las dos páginas de presentación con su HTML (src/landing/page.ts) antes de que Vite las procese:
// así las hojas de estilo y las direcciones que llevan pasan por el empaquetado como las de cualquier página.
function landing(): Plugin {
  return {
    name: 'landing',
    transformIndexHtml: {
      order: 'pre',
      handler(html, { path }) {
        const lang = landingLanguage(path)
        if (!lang) return html
        const { head, body } = renderLanding(lang)
        // Con función: en un texto de reemplazo, "$'" y "$&" tienen significado, y los scripts los llevan.
        return html.replace('<!--landing:head-->', () => head).replace('<!--landing:body-->', () => body)
      },
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [landing()],
  build: {
    target: 'safari16',
    rollupOptions: {
      input: PAGES,
    },
  },
  test: {
    // e2e/ es de Playwright: Vitest solo ejecuta las pruebas de unidad.
    include: ['tests/**/*.test.ts'],
    // Las pruebas de unidad, en español aunque la máquina esté en otro idioma.
    setupFiles: ['tests/setup.ts'],
  },
})
