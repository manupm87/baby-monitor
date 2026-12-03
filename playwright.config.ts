import { defineConfig, devices } from '@playwright/test'

// E2E_PORT permite pasar las pruebas a la vez desde dos copias del repositorio sin que choquen.
// (Sin los tipos de Node en el proyecto: se lee el entorno a través de globalThis.)
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}
const PORT = Number(env.E2E_PORT ?? 4173)

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    // La aplicación elige el idioma del navegador: las pruebas, en español salvo las que piden inglés.
    locale: 'es-ES',
  },
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [
    {
      // Chromium enseña sus direcciones IP de verdad (sin nombres mDNS ".local"): así los candidatos
      // pasan por el filtro de la red local con direcciones reales, como los de un iPhone cámara.
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          args: [
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
            '--disable-features=WebRtcHideLocalIpsWithMdns',
          ],
        },
      },
    },
    {
      // Como viene Chromium: los dos lados se anuncian con nombres ".local" y las estadísticas ocultan
      // las direcciones. Solo la prueba de conexión.
      name: 'chromium-mdns',
      grep: /un espectador ve a la cámara/,
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
        },
      },
    },
  ],
})
