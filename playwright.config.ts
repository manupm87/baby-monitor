import { defineConfig, devices } from '@playwright/test'

// E2E_PORT lets the tests run at the same time from two copies of the repository without clashing.
// (No Node types in the project: the environment is read through globalThis.)
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}
const PORT = Number(env.E2E_PORT ?? 4173)

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    // The app picks the browser's language: the tests run in Spanish except those that ask for English.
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
      // Chromium shows its real IP addresses (no mDNS ".local" names): that way the candidates go through
      // the local network filter with real addresses, like those of an iPhone camera.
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
      // Chromium as it ships: both sides announce themselves with ".local" names and the stats hide the
      // addresses. Only the connection test.
      name: 'chromium-mdns',
      grep: /a viewer watches the camera/,
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
        },
      },
    },
  ],
})
