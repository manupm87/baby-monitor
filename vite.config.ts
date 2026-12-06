import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
// With the extension, like everything this file loads (src/landing/page.ts and its imports): that way Node
// can load it without bundling, which is how Vite reads its configuration.
import { landingLanguage, renderLanding } from './src/landing/page.ts'

// Three pages: the landing page in Spanish (index.html) and in English (en/index.html), and the web version
// (app/index.html, the app in src/main.ts).
const PAGES = { index: 'index.html', en: 'en/index.html', app: 'app/index.html' }

// Fills the two landing pages with their HTML (src/landing/page.ts) before Vite processes them: that way the
// stylesheets and addresses they carry go through the bundler like any page's.
function landing(): Plugin {
  return {
    name: 'landing',
    transformIndexHtml: {
      order: 'pre',
      handler(html, { path }) {
        const lang = landingLanguage(path)
        if (!lang) return html
        const { head, body } = renderLanding(lang)
        // With a function: in a replacement string, "$'" and "$&" have a meaning, and the scripts contain them.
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
    // e2e/ belongs to Playwright: Vitest only runs the unit tests.
    include: ['tests/**/*.test.ts'],
    // The unit tests run in Spanish even if the machine is in another language.
    setupFiles: ['tests/setup.ts'],
  },
})
