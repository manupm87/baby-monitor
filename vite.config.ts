import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  build: {
    target: 'safari16',
  },
  test: {
    // e2e/ es de Playwright: Vitest solo ejecuta las pruebas de unidad.
    include: ['tests/**/*.test.ts'],
  },
})
