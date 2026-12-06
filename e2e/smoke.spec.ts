import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { STALL_MS } from '../src/camera/watchdog'
import { routeBadge } from '../src/diag'
import { STORAGE_KEY, generateCode, isValidCode, shareUrl } from '../src/house'
import { isLanCandidate } from '../src/lan'
import { fill } from '../src/texts'
// Estas pruebas van en español: el navegador, con `locale: 'es-ES'` (playwright.config.ts); los textos
// esperados, del diccionario español (no de `T`, que en Node sigue el idioma de la máquina).
import { es as T } from '../src/texts/es'

// = DIM_AFTER_MS y QR_CLOSE_MS de src/camera/screen.ts (ese módulo carga Trystero y el DOM; aquí no se importa).
const DIM_AFTER_MS = 10_000
const QR_CLOSE_MS = 60_000

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

const storedCode = (page: Page) => page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)

// La cámara emite: la píldora "Emitiendo" y la de los espectadores (antes, una sola línea "Emitiendo · Espectadores: n").
async function expectRecording(page: Page, n: number) {
  await expect(page.locator('.status')).toHaveText(T['cámara emitiendo'])
  await expect(page.locator('.viewers')).toHaveText(fill(T['cámara viendo'], { n }))
}

// La hoja del QR de la cámara (la misma que la del inicio).
const qrSheet = (page: Page) => page.getByRole('dialog', { name: T['qr título'] })
// La hoja de "Espectador" en un dispositivo sin vincular.
const linkSheet = (page: Page) => page.getByRole('dialog', { name: T['vincular título'] })

// Abre "Detalles técnicos" en la cámara. Un toque primero: si la pantalla ya se atenuó, solo la despierta
// (y no pulsa nada); si no, vuelve a contar los DIM_AFTER_MS. `force`: el toque cae donde esté.
async function openTech(page: Page) {
  await page.locator('.camera-hint').click({ force: true })
  await expect(page.locator('.dim')).toBeHidden()
  const tech = page.locator('details.tech')
  if (!(await tech.evaluate((d) => (d as HTMLDetailsElement).open))) await tech.locator('summary').click()
  await expect(tech).toHaveAttribute('open', '')
}

// Ni el documento ni #app (lo que se desplaza) tienen nada más ancho que la pantalla.
const noSideScrollOf = (page: Page) =>
  page.evaluate(() => {
    const app = document.getElementById('app')!
    return document.documentElement.scrollWidth <= window.innerWidth && app.scrollWidth <= app.clientWidth && app.clientWidth <= window.innerWidth
  })
// Botones y píldoras visibles cuyo texto no cabe (recortado o desbordado).
const clippedLabels = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('button, .pill')]
      .filter((b) => b.getClientRects().length > 0 && !b.closest('[hidden]'))
      .filter((b) => b.scrollWidth > b.clientWidth + 1)
      .map((b) => b.textContent),
  )

test('un dispositivo nuevo enseña "Cámara" y "Espectador" y no habla de "casa"', async ({ page }) => {
  await page.goto('/app/')
  await expect(button(page, T['botón cámara'])).toBeVisible()
  await expect(button(page, T['botón ver'])).toBeVisible()
  await expect(page.locator('#app')).not.toContainText(/casa/i)
  // "Espectador" va primero: es lo que se abre cada noche.
  const top = async (name: string) => (await button(page, name).boundingBox())!.y
  expect(await top(T['botón ver'])).toBeLessThan(await top(T['botón cámara']))
  // Sin código, nada que compartir ni que desvincular.
  await expect(button(page, T['botón qr'])).toHaveCount(0)
  await expect(button(page, T['botón desvincular'])).toHaveCount(0)
})

test('un dispositivo nuevo que pulsa "Espectador" no abre el espectador: una hoja explica cómo vincularlo', async ({ page }) => {
  await page.goto('/app/')
  await button(page, T['botón ver']).click()
  const sheet = linkSheet(page)
  await expect(sheet).toBeVisible()
  await expect(sheet).toContainText(T['inicio sin vincular'])
  // El campo para pegar el enlace: sin ampliar la página al enfocarlo en iOS, sin correcciones.
  const field = sheet.getByRole('textbox', { name: T['vincular pegar'] })
  await expect(field).toBeVisible()
  await expect(field).toHaveAttribute('inputmode', 'url')
  await expect(field).toHaveAttribute('autocapitalize', 'off')
  await expect(field).toHaveAttribute('autocorrect', 'off')
  await expect(field).toHaveAttribute('spellcheck', 'false')
  expect(await field.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16)
  await expect(sheet.getByRole('button', { name: T['vincular botón'], exact: true })).toBeVisible()
  await expect(page.locator('video')).toHaveCount(0)
  await expect(button(page, T['ver inicio'])).toHaveCount(0)
  // "Cerrar" la cierra y deja el inicio como estaba.
  await sheet.getByRole('button', { name: T['cerrar'], exact: true }).click()
  await expect(sheet).toBeHidden()
  await expect(button(page, T['botón cámara'])).toBeVisible()
  expect(await storedCode(page)).toBeNull()
})

test('"Espectador" dice qué hace falta solo mientras el dispositivo no está vinculado', async ({ page }) => {
  await page.goto('/app/')
  await expect(button(page, T['botón ver'])).toHaveAccessibleDescription(T['ver descripción sin vincular'])
  await expect(page.getByText(T['ver descripción sin vincular'])).toBeVisible()
  await page.goto('about:blank')
  await page.goto(`/app/#casa=${generateCode()}`)
  await expect(button(page, T['botón ver'])).toHaveAccessibleDescription(T['ver descripción'])
  await expect(page.getByText(T['ver descripción sin vincular'])).toHaveCount(0)
})

// Los tres pasos para empezar, solo sin vincular; "¿Cómo funciona?" siempre, en el pie.
const steps = (page: Page) => page.getByRole('list', { name: T['pasos nombre'] })
const helpSheet = (page: Page) => page.getByRole('dialog', { name: T['ayuda título'] })

test('sin vincular, el inicio enseña los tres pasos y "¿Cómo funciona?", sin "Añadir espectador" ni "Desvincular"', async ({ page }) => {
  await page.goto('/app/')
  await expect(steps(page)).toBeVisible()
  await expect(steps(page).getByRole('listitem')).toContainText([T['paso 1'], T['paso 2'], T['paso 3']])
  await expect(steps(page).getByRole('listitem')).toHaveCount(3)
  await expect(button(page, T['ayuda enlace'])).toBeVisible()
  await expect(button(page, T['botón qr'])).toHaveCount(0)
  await expect(button(page, T['botón desvincular'])).toHaveCount(0)
  // Los pasos van entre la marca y las tarjetas.
  const top = async (l: ReturnType<typeof button>) => (await l.boundingBox())!.y
  expect(await top(steps(page))).toBeLessThan(await top(button(page, T['botón ver'])))
})

test('vinculado, el inicio no enseña los pasos; el pie tiene "Añadir espectador" y "Desvincular", y debajo "¿Cómo funciona?" y "Privacidad"', async ({ page }) => {
  await page.goto(`/app/#casa=${generateCode()}`)
  await expect(button(page, T['botón ver'])).toBeVisible()
  await expect(steps(page)).toHaveCount(0)
  const foot = [T['botón qr'], T['botón desvincular'], T['ayuda enlace'], T['privacidad enlace']]
  for (const name of foot) await expect(button(page, name)).toBeVisible()
  await expect(page.locator('.setup-foot button')).toHaveText(foot)
  // Las acciones de este dispositivo, en una fila; las de información, en otra debajo. Se mide con la
  // entrada escalonada ya acabada (mientras sube, cada pieza está en otro sitio).
  await expect(page.locator('.foot-row').nth(0).getByRole('button')).toHaveText([T['botón qr'], T['botón desvincular']])
  await expect(page.locator('.foot-row').nth(1).getByRole('button')).toHaveText([T['ayuda enlace'], T['privacidad enlace']])
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => a.finished)))
  const top = async (name: string) => (await button(page, name).boundingBox())!.y
  expect(await top(T['ayuda enlace'])).toBeGreaterThan(await top(T['botón desvincular']))
  expect(await top(T['ayuda enlace'])).toBe(await top(T['privacidad enlace']))
})

// El aviso de que es un apoyo, antes de usar la aplicación: la última línea del inicio, o en el cuadro del
// toque del espectador. En la pantalla, no en la hoja de ayuda (que también lo lleva).
const supportNote = (page: Page) => page.locator('.screen').getByText(T['aviso apoyo'], { exact: true })

test('el aviso de que es un apoyo es la última línea del inicio, sin vincular y vinculado', async ({ page }) => {
  for (const hash of ['', `#casa=${generateCode()}`]) {
    await page.goto('about:blank')
    await page.goto(`/app/${hash}`)
    await expect(button(page, T['botón ver'])).toBeVisible()
    await supportNote(page).scrollIntoViewIfNeeded()
    await expect(supportNote(page)).toBeVisible()
    const last = await page.locator('.screen.setup > :last-child').textContent()
    expect(last).toBe(T['aviso apoyo'])
  }
})

const privacySheet = (page: Page) => page.getByRole('dialog', { name: T['privacidad título'] })
const PRIVACY_ROWS = ['privacidad nada', 'privacidad dispositivo', 'privacidad red', 'privacidad servidores'] as const

test('"Privacidad" abre una hoja con cuatro filas; "Cerrar" y Escape la cierran (sin vincular y vinculado)', async ({ page }) => {
  for (const hash of ['', `#casa=${generateCode()}`]) {
    await page.goto('about:blank')
    await page.goto(`/app/${hash}`)
    const sheet = privacySheet(page)
    await expect(sheet).toHaveCount(0)
    await button(page, T['privacidad enlace']).click()
    await expect(sheet).toBeVisible()
    await expect(sheet.getByRole('listitem')).toHaveCount(4)
    for (const key of PRIVACY_ROWS) await expect(sheet.getByText(T[key], { exact: true })).toBeVisible()
    await sheet.getByRole('button', { name: T['cerrar'], exact: true }).click()
    await expect(sheet).toBeHidden()
    await button(page, T['privacidad enlace']).click()
    await expect(sheet).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
    await expect(button(page, T['botón cámara'])).toBeVisible()
  }
})

test('en un móvil estrecho (320×568), el pie, el aviso y la hoja de "Privacidad" caben y "Cerrar" se alcanza', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 2 })
  try {
    const page = await context.newPage()
    for (const hash of ['', `#casa=${generateCode()}`]) {
      await page.goto('about:blank')
      await page.goto(`/app/${hash}`)
      await expect(button(page, T['botón ver'])).toBeVisible()
      expect(await noSideScrollOf(page)).toBe(true)
      expect(await clippedLabels(page)).toEqual([])
      const links = hash ? [T['botón qr'], T['botón desvincular'], T['ayuda enlace'], T['privacidad enlace']] : [T['ayuda enlace'], T['privacidad enlace']]
      for (const target of [...links.map((name) => button(page, name)), supportNote(page)]) {
        await target.scrollIntoViewIfNeeded()
        await expect(target).toBeInViewport({ ratio: 1 })
      }
      await button(page, T['privacidad enlace']).click()
      const sheet = privacySheet(page)
      await expect(sheet).toBeVisible()
      expect(await noSideScrollOf(page)).toBe(true)
      expect(await clippedLabels(page)).toEqual([])
      const close = sheet.getByRole('button', { name: T['cerrar'], exact: true })
      await close.scrollIntoViewIfNeeded()
      await expect(close).toBeInViewport({ ratio: 1 })
      await close.click()
      await expect(sheet).toBeHidden()
    }
  } finally {
    await context.close()
  }
})

test('"¿Cómo funciona?" abre una hoja que lo explica; "Cerrar" y Escape la cierran', async ({ page }) => {
  await page.goto('/app/')
  const sheet = helpSheet(page)
  await expect(sheet).toHaveCount(0)
  await button(page, T['ayuda enlace']).click()
  await expect(sheet).toBeVisible()
  for (const key of ['ayuda cámara', 'ayuda ver', 'ayuda alarma', 'ayuda red', 'aviso apoyo'] as const)
    await expect(sheet.getByText(T[key], { exact: true })).toBeVisible()
  await expect(sheet.getByRole('listitem')).toHaveCount(4)
  // "Cerrar" la cierra y, sin esperar a que acabe la salida, las tarjetas de detrás funcionan.
  await sheet.getByRole('button', { name: T['cerrar'], exact: true }).click()
  await button(page, T['botón ver']).click({ timeout: 150 })
  await expect(linkSheet(page)).toBeVisible()
  await expect(sheet).toBeHidden()
  await linkSheet(page).getByRole('button', { name: T['cerrar'], exact: true }).click()
  await expect(linkSheet(page)).toBeHidden()
  // Escape también.
  await button(page, T['ayuda enlace']).click()
  await expect(sheet).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(button(page, T['botón cámara'])).toBeVisible()
  expect(await storedCode(page)).toBeNull()
})

test('en un móvil estrecho (320×568), la hoja de "¿Cómo funciona?" se desplaza y "Cerrar" se alcanza', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 2 })
  try {
    const page = await context.newPage()
    await page.goto(`/app/#casa=${generateCode()}`)
    const help = button(page, T['ayuda enlace'])
    await help.scrollIntoViewIfNeeded()
    await help.click()
    const sheet = helpSheet(page)
    await expect(sheet).toBeVisible()
    expect(await noSideScrollOf(page)).toBe(true)
    expect(await clippedLabels(page)).toEqual([])
    const close = sheet.getByRole('button', { name: T['cerrar'], exact: true })
    await close.scrollIntoViewIfNeeded()
    await expect(close).toBeInViewport({ ratio: 1 })
    await close.click()
    await expect(sheet).toBeHidden()
  } finally {
    await context.close()
  }
})

test('pegar en "Espectador" el enlace de una cámara que emite vincula el dispositivo y llega a "En directo"', async ({ browser }) => {
  const cameraContext = await browser.newContext()
  const viewerContext = await browser.newContext()
  try {
    const camera = await cameraContext.newPage()
    await camera.goto('/app/')
    await button(camera, T['botón cámara']).click()
    await expect(qrSheet(camera)).toBeVisible()
    const link = (await qrSheet(camera).locator('canvas').getAttribute('data-url'))!
    const code = link.match(/#casa=([a-z2-9]{20})/)![1]

    const viewer = await viewerContext.newPage()
    await viewer.goto('/app/')
    await button(viewer, T['botón ver']).click()
    const sheet = linkSheet(viewer)
    // Con espacios alrededor, como puede llegar al pegarlo de un mensaje.
    await sheet.getByRole('textbox', { name: T['vincular pegar'] }).fill(`  ${link} `)
    await sheet.getByRole('button', { name: T['vincular botón'], exact: true }).click()
    await expect(sheet).toHaveCount(0)
    expect(await storedCode(viewer)).toBe(code)
    await button(viewer, T['ver inicio']).click()
    await expect(viewer.getByText(T['ver directo'])).toBeVisible({ timeout: 60_000 })
    await expectRecording(camera, 1)
    // Ya vinculado: al volver, el inicio tiene "Desvincular".
    await button(viewer, T['volver']).click()
    await expect(button(viewer, T['botón desvincular'])).toBeVisible()
  } finally {
    await cameraContext.close()
    await viewerContext.close()
  }
})

test('pegar algo que no es un enlace del QR avisa, no guarda nada y la hoja se queda', async ({ page }) => {
  await page.goto('/app/')
  await button(page, T['botón ver']).click()
  const sheet = linkSheet(page)
  const field = sheet.getByRole('textbox', { name: T['vincular pegar'] })
  const link = sheet.getByRole('button', { name: T['vincular botón'], exact: true })
  const error = sheet.getByRole('alert')
  await expect(error).toBeHidden()
  for (const text of ['', 'hola', 'https://example.com/#casa=nope&modo=ver']) {
    await field.fill(text)
    await link.click()
    await expect(error).toBeVisible()
    await expect(error).toHaveText(T['vincular no vale'])
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(sheet).toBeVisible()
    // Al cambiar el campo, el aviso se va.
    await field.pressSequentially('x')
    await expect(error).toBeHidden()
  }
  expect(await storedCode(page)).toBeNull()
  await expect(page.locator('video')).toHaveCount(0)
  await expect(button(page, T['ver inicio'])).toHaveCount(0)
  // Al cerrar y volver a abrir, la hoja empieza limpia.
  await sheet.getByRole('button', { name: T['cerrar'], exact: true }).click()
  await expect(sheet).toBeHidden()
  await button(page, T['botón ver']).click()
  await expect(field).toHaveValue('')
  await expect(error).toBeHidden()
})

test('sin localStorage, pegar el enlace en "Espectador" funciona con el código en memoria', async ({ browser }) => {
  const context = await browser.newContext()
  try {
    await context.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('bloqueado', 'SecurityError')
        },
      })
    })
    const page = await context.newPage()
    await page.goto('/app/')
    await button(page, T['botón ver']).click()
    await linkSheet(page).getByRole('textbox', { name: T['vincular pegar'] }).fill(shareUrl(page.url(), generateCode()))
    await linkSheet(page).getByRole('button', { name: T['vincular botón'], exact: true }).click()
    await expect(button(page, T['ver inicio'])).toBeVisible()
  } finally {
    await context.close()
  }
})

test('un dispositivo nuevo que pulsa "Cámara" emite, guarda un código y enseña el QR', async ({ page }) => {
  await page.goto('/app/')
  await button(page, T['botón ver']).click()
  await linkSheet(page).getByRole('button', { name: T['cerrar'], exact: true }).click()
  await button(page, T['botón cámara']).click()
  await expect(page.getByText(T['inicio sin vincular'])).toHaveCount(0)
  await expectRecording(page, 0)
  const sheet = qrSheet(page)
  await expect(sheet).toBeVisible()
  await expect(sheet.getByText(T['qr escanear'])).toBeVisible()
  const code = await storedCode(page)
  expect(isValidCode(code)).toBe(true)
  // El QR lleva el enlace que abre el espectador con ese código.
  expect(await sheet.locator('canvas').getAttribute('data-url')).toBe(shareUrl(page.url(), code!))
  // "Cerrar" lo cierra y la emisión sigue.
  await sheet.getByRole('button', { name: T['cerrar'], exact: true }).click()
  await expect(sheet).toBeHidden()
  await expectRecording(page, 0)
  // Con el código ya creado, volver a entrar en "Cámara" no abre el QR solo.
  await button(page, T['volver']).click()
  await expect(button(page, T['botón desvincular'])).toBeVisible()
  await button(page, T['botón cámara']).click()
  await expectRecording(page, 0)
  await expect(sheet).toBeHidden()
  expect(await storedCode(page)).toBe(code)
})

test('si se niega el permiso de cámara, sale el error y el QR no se abre', async ({ browser }) => {
  // Un móvil normal: sin imagen, la tarjeta vacía no empuja el aviso fuera de la pantalla.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  try {
    await context.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'))
    })
    const page = await context.newPage()
    await page.goto('/app/')
    await button(page, T['botón cámara']).click()
    // La píldora dice "Detenida" y el motivo sale en una tarjeta de aviso.
    await expect(page.locator('.status')).toHaveText(T['cámara parada'])
    await expect(page.locator('.notice').getByText(T['NotAllowedError'], { exact: true })).toBeVisible()
    await page.waitForTimeout(500)
    await expect(qrSheet(page)).toBeHidden()
    // La píldora, el aviso y la bandeja caben sin desplazarse.
    await expect(page.locator('.status')).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.notice').getByText(T['NotAllowedError'], { exact: true })).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.camera-tray')).toBeInViewport({ ratio: 1 })
  } finally {
    await context.close()
  }
})

test('mientras la cámara se abre, la píldora no dice "Detenida"', async ({ browser }) => {
  const context = await browser.newContext()
  try {
    // getUserMedia que no termina nunca: el primer intento de captura no se resuelve.
    await context.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => new Promise(() => {})
    })
    const page = await context.newPage()
    await page.goto('/app/')
    await button(page, T['botón cámara']).click()
    await expect(page.locator('.status')).toHaveText(T['cámara iniciando'])
    await page.waitForTimeout(1500)
    await expect(page.locator('.status')).toHaveText(T['cámara iniciando'])
    await expect(page.getByText(T['cámara parada'], { exact: true })).toHaveCount(0)
    // Ningún aviso de captura (el de la pantalla encendida puede salir: Chromium sin pantalla lo niega).
    await expect(page.locator('.notice-error:not([hidden])')).toHaveCount(0)
  } finally {
    await context.close()
  }
})

test('sin localStorage, "Cámara" funciona igual con el código en memoria', async ({ browser }) => {
  const context = await browser.newContext()
  try {
    await context.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('bloqueado', 'SecurityError')
        },
      })
    })
    const page = await context.newPage()
    await page.goto('/app/')
    await button(page, T['botón cámara']).click()
    await expectRecording(page, 0)
    await expect(qrSheet(page)).toBeVisible()
    expect(await qrSheet(page).locator('canvas').getAttribute('data-url')).toMatch(/#casa=[a-z2-9]{20}&modo=ver$/)
  } finally {
    await context.close()
  }
})

test('un enlace antiguo (sin modo) se guarda, se borra de la barra y deja en el inicio', async ({ page }) => {
  await page.goto('/app/#casa=abcdefghjkmnpqrstuvw')
  await expect(button(page, T['botón cámara'])).toBeVisible()
  expect(page.url()).not.toContain('casa=')
  await page.reload()
  await expect(button(page, T['botón cámara'])).toBeVisible()
  await expect(button(page, T['botón ver'])).toBeVisible()
  await expect(button(page, T['botón desvincular'])).toBeVisible()
})

test('el enlace del QR abre directamente el espectador', async ({ page }) => {
  const code = generateCode()
  await page.goto(`/app/#casa=${code}&modo=ver`)
  await expect(button(page, T['ver inicio'])).toBeVisible()
  expect(page.url()).not.toContain('casa=')
  expect(await storedCode(page)).toBe(code)
})

// Safari (Audio Session API): con la sesión de audio en "playback", pedir el micro falla con
// InvalidStateError. El espectador la pone así para que el silenciador no calle la alarma; al salir
// tiene que dejarla como estaba, o el mismo móvil ya no puede hacer de cámara sin recargar la página.
test('después de haber sido espectador, el mismo dispositivo puede hacer de cámara', async ({ page }) => {
  await page.addInitScript(() => {
    const session = { type: 'auto' }
    Object.defineProperty(navigator, 'audioSession', { value: session, configurable: true })
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = (constraints) =>
      constraints?.audio && session.type !== 'auto' && session.type !== 'play-and-record'
        ? Promise.reject(new DOMException('La sesión de audio no deja capturar', 'InvalidStateError'))
        : real(constraints)
  })
  const sessionType = () => page.evaluate(() => (navigator as unknown as { audioSession: { type: string } }).audioSession.type)
  await page.goto(`/app/#casa=${generateCode()}&modo=ver`)
  await button(page, T['ver inicio']).click()
  expect(await sessionType()).toBe('playback')
  await button(page, T['volver']).click()
  expect(await sessionType()).toBe('auto')
  await button(page, T['botón cámara']).click()
  await expectRecording(page, 0)
})

test('modo=ver con un código inválido o sin código deja en el inicio', async ({ page }) => {
  for (const hash of ['#casa=nope&modo=ver', '#modo=ver']) {
    // Desde otra página: si no, cambiar solo el fragmento no vuelve a cargar la web.
    await page.goto('about:blank')
    await page.goto(`/app/${hash}`)
    await expect(button(page, T['botón cámara'])).toBeVisible()
    await expect(button(page, T['ver inicio'])).toHaveCount(0)
    expect(page.url()).not.toContain('modo=')
  }
  expect(await storedCode(page)).toBeNull()
})

test('desvincular pide confirmación en una hoja: "Cancelar" conserva el código y "Desvincular" lo borra; explica qué olvida este dispositivo', async ({ page }) => {
  const code = generateCode()
  await page.goto(`/app/#casa=${code}`)
  // Ya no hay confirm() del navegador: si saliera, la prueba falla.
  page.on('dialog', (d) => {
    throw new Error(`diálogo del navegador inesperado: ${d.message()}`)
  })
  const sheet = page.getByRole('dialog', { name: T['desvincular título'] })
  await expect(sheet).toHaveCount(0)
  await button(page, T['botón desvincular']).click()
  await expect(sheet).toBeVisible()
  await expect(sheet).toContainText(T['desvincular título'])
  await expect(sheet).toContainText(T['desvincular confirmar'])
  await expect(sheet).toContainText(T['desvincular nota'])
  await expect(sheet.locator('.sheet-note')).toHaveText(T['desvincular nota'])
  await sheet.getByRole('button', { name: T['cancelar'], exact: true }).click()
  await expect(sheet).toBeHidden()
  expect(await storedCode(page)).toBe(code)
  await expect(button(page, T['botón qr'])).toBeVisible()

  await button(page, T['botón desvincular']).click()
  await expect(sheet).toBeVisible()
  await sheet.getByRole('button', { name: T['desvincular botón'], exact: true }).click()
  await expect(button(page, T['botón desvincular'])).toHaveCount(0)
  await expect(button(page, T['botón qr'])).toHaveCount(0)
  expect(await storedCode(page)).toBeNull()
  await button(page, T['botón ver']).click()
  await expect(page.getByText(T['inicio sin vincular'])).toBeVisible()
})

test('en el inicio, "Añadir espectador" abre el QR en una hoja; tocar fuera la cierra sin pulsar lo de debajo', async ({ page }) => {
  const code = generateCode()
  await page.goto(`/app/#casa=${code}`)
  const sheet = page.getByRole('dialog', { name: T['qr título'] })
  await expect(sheet).toHaveCount(0)
  // Dónde está "Espectador": la hoja abierta lo tapa con el fondo oscurecido.
  const under = (await button(page, T['botón ver']).boundingBox())!
  await button(page, T['botón qr']).click()
  await expect(sheet).toBeVisible()
  await expect(sheet.getByText(T['qr escanear'])).toBeVisible()
  expect(await sheet.locator('canvas').getAttribute('data-url')).toBe(shareUrl(page.url(), code))
  // "Cerrar" la cierra.
  await sheet.getByRole('button', { name: T['cerrar'], exact: true }).click()
  await expect(sheet).toBeHidden()
  // Un toque fuera de la hoja, justo encima de "Espectador", la cierra y no abre el espectador.
  await button(page, T['botón qr']).click()
  await expect(sheet).toBeVisible()
  await page.mouse.click(under.x + under.width / 2, under.y + under.height / 2)
  await expect(sheet).toBeHidden()
  await page.waitForTimeout(300)
  await expect(button(page, T['ver inicio'])).toHaveCount(0)
  await expect(page.locator('video')).toHaveCount(0)
  await expect(button(page, T['botón ver'])).toBeVisible()
})

// Al cerrar, una hoja deja de estar abierta al momento (nada inerte, los toques pasan) y solo la pintura
// espera: la capa lleva `closing` y se oculta al acabar la salida.
test('al cerrar una hoja, lo de detrás funciona al momento y la capa se oculta al acabar la salida', async ({ page }) => {
  await page.goto(`/app/#casa=${generateCode()}`)
  const sheet = qrSheet(page)
  const layer = page.locator('.sheet-layer').filter({ has: page.locator('.sheet-title', { hasText: T['qr título'] }) })
  const under = (await button(page, T['botón ver']).boundingBox())!
  await button(page, T['botón qr']).click()
  await expect(sheet).toBeVisible()
  // En el mismo instante del toque en "Cerrar".
  const right = await page.evaluate(
    ({ x, y, close }) => {
      const layer = document.querySelector<HTMLElement>('.sheet-layer:not([hidden])')!
      ;[...layer.querySelectorAll('button')].find((b) => b.textContent === close)!.click()
      const hit = document.elementFromPoint(x, y)
      return {
        hidden: layer.hidden,
        closing: layer.classList.contains('closing'),
        inert: [...document.querySelectorAll('[inert]')].filter((e) => e !== layer).length,
        hitsVer: hit?.closest('button')?.getAttribute('aria-labelledby') === 'setup-viewer-title',
      }
    },
    { x: under.x + under.width / 2, y: under.y + under.height / 2, close: T['cerrar'] },
  )
  expect(right).toEqual({ hidden: false, closing: true, inert: 0, hitsVer: true })
  await expect(layer).toBeHidden()
  await expect(layer).not.toHaveClass(/closing/)
  // Al abrirla otra vez entra como siempre.
  await button(page, T['botón qr']).click()
  await expect(sheet).toBeVisible()
  await expect(layer).not.toHaveClass(/closing/)
  // "Cerrar" y, sin esperar a que acabe la salida, lo de detrás: "Desvincular" del pie abre su hoja.
  await sheet.getByRole('button', { name: T['cerrar'], exact: true }).click()
  await button(page, T['botón desvincular']).click({ timeout: 150 })
  await expect(page.getByRole('dialog', { name: T['desvincular título'] })).toBeVisible()
  await expect(layer).toBeHidden()
})

test('abrir una hoja durante su salida la deja abierta', async ({ page }) => {
  await page.goto(`/app/#casa=${generateCode()}`)
  const sheet = qrSheet(page)
  await button(page, T['botón qr']).click()
  await expect(sheet).toBeVisible()
  const state = await page.evaluate(
    ({ close, share }) => {
      const layer = document.querySelector<HTMLElement>('.sheet-layer:not([hidden])')!
      ;[...layer.querySelectorAll('button')].find((b) => b.textContent === close)!.click()
      ;[...document.querySelectorAll('button')].find((b) => b.textContent === share)!.click()
      return { hidden: layer.hidden, closing: layer.classList.contains('closing'), screenInert: document.querySelector('.screen')!.hasAttribute('inert') }
    },
    { close: T['cerrar'], share: T['botón qr'] },
  )
  expect(state).toEqual({ hidden: false, closing: false, screenInert: true })
  await page.waitForTimeout(800) // pasada la salida y su plan B
  await expect(sheet).toBeVisible()
  expect(await page.locator('.screen').evaluate((el) => el.hasAttribute('inert'))).toBe(true)
})

test('sin movimiento, una hoja se oculta al momento de cerrarla', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`/app/#casa=${generateCode()}`)
  await button(page, T['botón qr']).click()
  await expect(qrSheet(page)).toBeVisible()
  const hidden = await page.evaluate((close) => {
    const layer = document.querySelector<HTMLElement>('.sheet-layer:not([hidden])')!
    ;[...layer.querySelectorAll('button')].find((b) => b.textContent === close)!.click()
    return layer.hidden && !layer.classList.contains('closing')
  }, T['cerrar'])
  expect(hidden).toBe(true)
})

// Toques de verdad (CDP): el dedo baja desde (x, y0) pasando por `points` (px hacia abajo; negativos,
// hacia arriba), con `pauseMs` entre movimientos (corto = gesto rápido).
async function swipe(page: Page, x: number, y0: number, points: number[], pauseMs: number) {
  const cdp = await page.context().newCDPSession(page)
  const at = (dy: number) => [{ x, y: y0 + dy, id: 1 }]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
  for (const dy of points) {
    await page.waitForTimeout(pauseMs)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(dy) })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}

// Cada movimiento de un toque: si alguien (el arrastre de la hoja) se lo quedó, sin desplazar ni recargar.
const recordTouchMoves = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { moves: boolean[] }
    w.moves = []
    document.addEventListener('touchmove', (e) => w.moves.push(e.defaultPrevented))
  })
const touchMoves = (page: Page) => page.evaluate(() => (window as unknown as { moves: boolean[] }).moves.splice(0))

test('la hoja se cierra arrastrándola hacia abajo; un arrastre corto la deja y no pulsa nada', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 } })
  try {
    const page = await context.newPage()
    await page.goto(`/app/#casa=${generateCode()}`)
    const sheet = qrSheet(page)
    await recordTouchMoves(page)

    // Corto (40 px) y despacio, empezando sobre "Cerrar": vuelve a su sitio y "Cerrar" no se pulsa.
    await button(page, T['botón qr']).click()
    await expect(sheet).toBeVisible()
    await page.waitForTimeout(700) // pasada la entrada
    const close = (await sheet.getByRole('button', { name: T['cerrar'], exact: true }).boundingBox())!
    await swipe(page, close.x + close.width / 2, close.y + close.height / 2, [10, 20, 30, 40], 60)
    await page.waitForTimeout(600)
    await expect(sheet).toBeVisible()
    expect(await sheet.evaluate((el) => getComputedStyle(el).transform)).toBe('none')
    expect(await touchMoves(page)).toContain(true)

    // Largo (150 px) y despacio, desde el asa: se cierra, sin que el navegador vea el arrastre y sin
    // pulsar lo que había debajo.
    const top = (await sheet.boundingBox())!
    await swipe(page, top.x + top.width / 2, top.y + 10, [30, 60, 90, 120, 150], 60)
    await expect(sheet).toBeHidden()
    const moves = await touchMoves(page)
    expect(moves.slice(1)).not.toContain(false) // el primero, dentro del margen, aún no es de nadie
    await page.waitForTimeout(300)
    await expect(button(page, T['ver inicio'])).toHaveCount(0)
    await expect(button(page, T['botón qr'])).toBeVisible()

    // Un gesto rápido hacia abajo, aunque no llegue a 90 px, también la cierra.
    await button(page, T['botón qr']).click()
    await expect(sheet).toBeVisible()
    await page.waitForTimeout(700)
    const again = (await sheet.boundingBox())!
    await swipe(page, again.x + again.width / 2, again.y + 10, [40, 80], 0)
    await expect(sheet).toBeHidden()
  } finally {
    await context.close()
  }
})

test('una hoja más alta que la pantalla se desplaza con el dedo y no se cierra mientras no está arriba', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 844, height: 390 } })
  try {
    const page = await context.newPage()
    await page.goto(`/app/#casa=${generateCode()}`)
    const sheet = qrSheet(page)
    await button(page, T['botón qr']).click()
    await expect(sheet).toBeVisible()
    await page.waitForTimeout(700)
    expect(await sheet.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
    const box = (await sheet.boundingBox())!
    // Hacia arriba: desplaza el contenido.
    await swipe(page, box.x + box.width / 2, box.y + box.height - 40, [-30, -60, -90, -120, -150], 30)
    await expect.poll(() => sheet.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    await page.waitForTimeout(500)
    await expect(sheet).toBeVisible()
    // Con el contenido desplazado, bajar el dedo lo devuelve arriba y no cierra la hoja.
    await swipe(page, box.x + box.width / 2, box.y + 40, [30, 60, 90, 120, 150], 30)
    await page.waitForTimeout(500)
    await expect(sheet).toBeVisible()
    expect(await sheet.evaluate((el) => getComputedStyle(el).transform)).toBe('none')
  } finally {
    await context.close()
  }
})

test('la hoja del QR deja copiar el enlace; si el navegador no deja, lo enseña para copiarlo a mano', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const code = generateCode()
  await page.goto(`/app/#casa=${code}`)
  const link = shareUrl(page.url(), code)
  const sheet = qrSheet(page)
  const inSheet = (name: string) => sheet.getByRole('button', { name, exact: true })

  await button(page, T['botón qr']).click()
  await inSheet(T['qr copiar']).click()
  await expect(inSheet(T['qr copiado'])).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link)
  await expect(sheet.getByRole('textbox', { name: T['qr enlace'] })).toBeHidden()

  // Al volver a abrirla, el botón vuelve a decir "Copiar enlace". Ahora el navegador no deja copiar.
  await inSheet(T['cerrar']).click()
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('no', 'NotAllowedError'))
  })
  await button(page, T['botón qr']).click()
  await inSheet(T['qr copiar']).click()
  await expect(sheet.getByRole('textbox', { name: T['qr enlace'] })).toHaveValue(link)
  await expect(sheet.getByText(T['qr copiar a mano'])).toBeVisible()
  await expect(inSheet(T['qr copiar'])).toBeVisible()
})

test('en un móvil estrecho (320×568) el inicio no se desplaza de lado ni corta rótulos', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 2 })
  try {
    const page = await context.newPage()
    const noSideScroll = () => noSideScrollOf(page)
    const clipped = () => clippedLabels(page)
    await page.goto('/app/')
    await expect(button(page, T['botón ver'])).toBeVisible()
    // Sin vincular, con los pasos: nada de lado, y todo se alcanza desplazando #app.
    await expect(steps(page)).toBeVisible()
    expect(await noSideScroll()).toBe(true)
    expect(await clipped()).toEqual([])
    for (const target of [steps(page), button(page, T['botón ver']), button(page, T['botón cámara']), button(page, T['ayuda enlace'])]) {
      await target.scrollIntoViewIfNeeded()
      await expect(target).toBeInViewport({ ratio: 1 })
    }
    await button(page, T['botón ver']).click()
    await expect(page.getByText(T['inicio sin vincular'])).toBeVisible()
    expect(await noSideScroll()).toBe(true)
    expect(await clipped()).toEqual([])

    // Desde otra página: si no, cambiar solo el fragmento no vuelve a cargar la web.
    await page.goto('about:blank')
    await page.goto(`/app/#casa=${generateCode()}`)
    await expect(button(page, T['botón desvincular'])).toBeVisible()
    expect(await noSideScroll()).toBe(true)
    expect(await clipped()).toEqual([])
    // El pie (cuatro enlaces en dos filas) puede partirse en más líneas, pero no salirse.
    for (const name of [T['botón qr'], T['botón desvincular'], T['ayuda enlace'], T['privacidad enlace']]) {
      await button(page, name).scrollIntoViewIfNeeded()
      await expect(button(page, name)).toBeInViewport({ ratio: 1 })
    }
    await button(page, T['botón qr']).click()
    await expect(page.getByRole('dialog', { name: T['qr título'] })).toBeVisible()
    expect(await noSideScroll()).toBe(true)
    expect(await clipped()).toEqual([])
    await page.getByRole('button', { name: T['cerrar'], exact: true }).click()
    await button(page, T['botón desvincular']).click()
    await expect(page.getByRole('dialog', { name: T['desvincular título'] })).toBeVisible()
    expect(await noSideScroll()).toBe(true)
    expect(await clipped()).toEqual([])
  } finally {
    await context.close()
  }
})

test('con el enlace del QR, un dispositivo nuevo ve a otro recién estrenado como cámara', async ({ browser }) => {
  const cameraContext = await browser.newContext()
  const viewerContext = await browser.newContext()
  try {
    const camera = await cameraContext.newPage()
    await camera.goto('/app/')
    await button(camera, T['botón cámara']).click()
    await expect(qrSheet(camera)).toBeVisible()
    const link = await qrSheet(camera).locator('canvas').getAttribute('data-url')
    expect(link).toContain('&modo=ver')
    const viewer = await viewerContext.newPage()
    await viewer.goto(link!)
    await button(viewer, T['ver inicio']).click()
    await expect(viewer.getByText(T['ver directo'])).toBeVisible({ timeout: 60_000 })
    await expectRecording(camera, 1)
  } finally {
    await cameraContext.close()
    await viewerContext.close()
  }
})

type Pages = { code: string; camera: Page; viewer: Page; failure(what: string): Promise<Error> }

// A pulsa "Cámara" y B pulsa "Espectador" y "Toca para ver", con el mismo código de emparejamiento (enlace antiguo, sin `modo`).
// `prepareViewer` corre antes de que B cargue la página.
async function withHouse(browser: Browser, body: (p: Pages) => Promise<void>, prepareViewer?: (b: BrowserContext) => Promise<unknown>) {
  // Un código nuevo en cada ejecución, para no coincidir con otra sala en los relés públicos.
  const code = generateCode()
  const cameraContext = await browser.newContext()
  const viewerContext = await browser.newContext()
  await prepareViewer?.(viewerContext)
  const camera = await cameraContext.newPage()
  const viewer = await viewerContext.newPage()
  const logs: string[] = []
  for (const [name, page] of [['A', camera], ['B', viewer]] as const) {
    page.on('console', (m) => logs.push(`${name} ${m.type()}: ${m.text()}`))
    page.on('pageerror', (e) => logs.push(`${name} pageerror: ${e.message}`))
  }
  const failure = async (what: string) => {
    const shown = await viewer.locator('#app').innerText().catch(() => '(sin texto)')
    const cameraShown = await camera.locator('#app').innerText().catch(() => '(sin texto)')
    return new Error(
      `${what}\nB muestra: ${JSON.stringify(shown)}\nA muestra: ${JSON.stringify(cameraShown)}\nConsola:\n${logs.slice(-30).join('\n')}`,
    )
  }

  try {
    await camera.goto(`/app/#casa=${code}`)
    await button(camera, T['botón cámara']).click()
    await viewer.goto(`/app/#casa=${code}`)
    await button(viewer, T['botón ver']).click()
    await button(viewer, T['ver inicio']).click()
    await body({ code, camera, viewer, failure })
  } finally {
    await cameraContext.close()
    await viewerContext.close()
  }
}

async function expectVideo({ viewer, failure }: Pages) {
  try {
    await viewer.waitForFunction(() => (document.querySelector('video')?.videoWidth ?? 0) > 0, null, { timeout: 60_000 })
  } catch {
    throw await failure('B no recibe vídeo de A en 60 s.')
  }
}

// En B, los candidatos que llegan de verdad a la RTCPeerConnection del navegador (ya filtrados).
const recordRemoteCandidates = (context: BrowserContext) =>
  context.addInitScript(() => {
    const w = window as unknown as { remoteCandidates: string[] }
    w.remoteCandidates = []
    const P = RTCPeerConnection.prototype
    const add = P.addIceCandidate as (c?: unknown) => Promise<void>
    P.addIceCandidate = function (this: RTCPeerConnection, c?: RTCIceCandidateInit | null) {
      if (c?.candidate) w.remoteCandidates.push(c.candidate)
      return add.call(this, c)
    } as typeof P.addIceCandidate
    const setRemote = P.setRemoteDescription as (d: RTCSessionDescriptionInit) => Promise<void>
    P.setRemoteDescription = function (this: RTCPeerConnection, d: RTCSessionDescriptionInit) {
      for (const line of (d.sdp ?? '').split(/\r?\n/)) if (line.startsWith('a=candidate:')) w.remoteCandidates.push(line)
      return setRemote.call(this, d)
    }
  })

test('un espectador ve a la cámara', async ({ browser }, testInfo) => {
  await withHouse(
    browser,
    async (p) => {
      await expectVideo(p)
      // Con direcciones IP visibles, la ruta se comprueba; con nombres mDNS (".local") el navegador las
      // oculta en las estadísticas y la línea dice "sin comprobar".
      const mdns = testInfo.project.name === 'chromium-mdns'
      const verdict = mdns ? 'sin comprobar' : 'solo red local'
      try {
        await expect(p.viewer.locator('.diag')).toContainText(verdict, { timeout: 15_000 })
        await expect(p.viewer.locator('.diag')).not.toContainText('NO es solo red local')
      } catch {
        throw await p.failure(`La línea de diagnóstico de B no dice "${verdict}".`)
      }
      // Sobre el vídeo, la píldora de red lo dice en corto; la línea "Ruta: …" sale al tocarla.
      const net = p.viewer.locator('.net')
      await expect(net).toBeVisible()
      await expect(net).toHaveText(T[routeBadge(mdns ? null : true).key])
      await expect(p.viewer.locator('.diag')).toBeHidden()
      await net.click()
      await expect(p.viewer.locator('.diag')).toBeVisible()
      await expect(p.viewer.locator('.diag')).toHaveText(/^Ruta: /)
      await net.click()
      await expect(p.viewer.locator('.diag')).toBeHidden()
      // A solo ofreció, y B solo aceptó, candidatos host de la red local.
      const remote = await p.viewer.evaluate(() => (window as unknown as { remoteCandidates: string[] }).remoteCandidates)
      expect(remote.length).toBeGreaterThan(0)
      expect(remote.filter((c) => !isLanCandidate(c))).toEqual([])
      testInfo.annotations.push({ type: 'candidatos de A en B', description: [...new Set(remote)].join(' | ') })
      // Las barras de sonido recogen el pitido del micro falso de Chromium. El pitido es corto: se mira el
      // historial (cada barra, el máximo de su medio segundo), no el nivel de este instante.
      const meter = p.viewer.getByRole('meter', { name: T['nivel de ruido'] })
      await expect(meter).toBeVisible()
      const loudest = () =>
        meter.evaluate((el) => Math.max(...[...el.querySelectorAll('[data-level]')].map((bar) => Number(bar.getAttribute('data-level')))))
      await expect.poll(loudest, { timeout: 10_000 }).toBeGreaterThan(0.2)
      // El brillo se aplica al vídeo y se recuerda.
      await p.viewer.getByLabel(T['brillo']).fill('250')
      expect(await p.viewer.evaluate(() => getComputedStyle(document.querySelector('video')!).filter)).toBe('brightness(2.5)')
      expect(await p.viewer.evaluate(() => localStorage.getItem('bm.brillo'))).toBe('250')
    },
    recordRemoteCandidates,
  )
})

test('desde "En directo", Volver lleva a la pantalla de inicio', async ({ browser }) => {
  await withHouse(browser, async (p) => {
    await expectVideo(p)
    await expect(p.viewer.getByText(T['ver directo'])).toBeVisible()
    await button(p.viewer, T['volver']).click()
    await expect(button(p.viewer, T['botón cámara'])).toBeVisible()
    await expect(button(p.viewer, T['botón ver'])).toBeVisible()
    await expect(p.viewer.locator('video')).toHaveCount(0)
  })
})

test('antes del primer "Toca para ver", una línea dice que el toque activa el sonido y la alarma, y otra que es un apoyo', async ({ page }) => {
  await page.goto(`/app/#casa=${generateCode()}`)
  await button(page, T['botón ver']).click()
  const tap = button(page, T['ver inicio'])
  await expect(tap).toBeVisible()
  // La ayuda del navegador va dentro de la primera línea: sola, solo si luego hace falta otro toque.
  await expect(page.getByText(T['ver inicio ayuda'], { exact: true })).toBeHidden()
  await expect(page.getByText(T['ver inicio aviso'], { exact: true })).toBeVisible()
  await expect(supportNote(page)).toBeVisible()
  await tap.click()
  await expect(tap).toBeHidden()
  await expect(page.getByText(T['ver inicio aviso'], { exact: true })).toHaveCount(0)
  await expect(supportNote(page)).toHaveCount(0)
})

// Quien llega por el QR no ve el inicio: el aviso de apoyo, en el cuadro del toque, también en un móvil
// estrecho y apaisado (sin vídeo aún: la tarjeta vacía, a 3 / 4).
test('por el enlace del QR, antes del toque, el aviso de apoyo cabe en 320×568 y en 844×390', async ({ browser }) => {
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 844, height: 390 },
  ]) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2 })
    try {
      const page = await context.newPage()
      await page.goto(`/app/#casa=${generateCode()}&modo=ver`)
      const tap = button(page, T['ver inicio'])
      await expect(tap).toBeVisible()
      expect(await noSideScrollOf(page)).toBe(true)
      expect(await clippedLabels(page)).toEqual([])
      // El botón y las líneas, dentro de la tarjeta y sin pisarse.
      const feed = (await page.locator('.feed').boundingBox())!
      const parts = [tap, page.getByText(T['ver inicio aviso'], { exact: true }), supportNote(page)]
      const boxes = []
      for (const part of parts) {
        await expect(part).toBeVisible()
        boxes.push((await part.boundingBox())!)
      }
      for (const b of boxes) {
        expect(b.y).toBeGreaterThanOrEqual(feed.y)
        expect(b.y + b.height).toBeLessThanOrEqual(feed.y + feed.height + 0.5)
      }
      for (let i = 1; i < boxes.length; i++) expect(boxes[i].y).toBeGreaterThanOrEqual(boxes[i - 1].y + boxes[i - 1].height - 0.5)
    } finally {
      await context.close()
    }
  }
})

test('el vídeo no se recorta y el espectador cabe en un móvil estrecho y apaisado', async ({ browser }) => {
  await withHouse(browser, async (p) => {
    await expectVideo(p)
    await expect(p.viewer.getByText(T['ver directo'])).toBeVisible({ timeout: 15_000 })
    // La caja del vídeo tiene la proporción del vídeo que llega (a 2 % como mucho).
    const mismatch = () =>
      p.viewer.evaluate(() => {
        const video = document.querySelector('video')!
        const box = video.getBoundingClientRect()
        return Math.abs(box.width / box.height / (video.videoWidth / video.videoHeight) - 1)
      })
    await expect.poll(mismatch).toBeLessThan(0.02)

    // Móvil estrecho: nada se desplaza de lado ni se corta.
    await p.viewer.setViewportSize({ width: 320, height: 568 })
    await expect(p.viewer.locator('video')).toBeVisible()
    expect(await noSideScrollOf(p.viewer)).toBe(true)
    expect(await clippedLabels(p.viewer)).toEqual([])
    expect(await mismatch()).toBeLessThan(0.02)

    // Móvil apaisado: el vídeo se ve, sin desplazamiento lateral, y la bandeja se alcanza.
    await p.viewer.setViewportSize({ width: 844, height: 390 })
    await expect(p.viewer.locator('video')).toBeInViewport()
    expect(await noSideScrollOf(p.viewer)).toBe(true)
    expect(await clippedLabels(p.viewer)).toEqual([])
    expect(await mismatch()).toBeLessThan(0.02)
    await button(p.viewer, T['botón noche']).scrollIntoViewIfNeeded()
    await expect(button(p.viewer, T['botón noche'])).toBeInViewport()
    await expect(p.viewer.getByLabel(T['brillo'])).toBeVisible()
  })
})

test('sin Promise.withResolvers, AbortSignal.any ni Set.difference (Safari 16.4–17.3) también conecta', async ({ browser }) => {
  // B se carga sin esas tres funciones, como en un iPhone con iOS 16.4: valen las de src/polyfills.ts.
  const oldSafari = (context: BrowserContext) =>
    context.addInitScript(() => {
      const w = window as unknown as { missing: boolean[] }
      delete (Promise as unknown as Record<string, unknown>).withResolvers
      delete (AbortSignal as unknown as Record<string, unknown>).any
      delete (Set.prototype as unknown as Record<string, unknown>).difference
      w.missing = ['withResolvers' in Promise, 'any' in AbortSignal, 'difference' in Set.prototype]
    })
  await withHouse(
    browser,
    async (p) => {
      expect(await p.viewer.evaluate(() => (window as unknown as { missing: boolean[] }).missing)).toEqual([false, false, false])
      await expectVideo(p)
      await expect(p.viewer.getByText(T['ver directo'])).toBeVisible({ timeout: 15_000 })
      // Las que hay ahora son las nuestras.
      const ours = await p.viewer.evaluate(() => [
        'withResolvers' in Promise && !/native code/.test(String((Promise as unknown as Record<string, unknown>).withResolvers)),
        'any' in AbortSignal && !/native code/.test(String((AbortSignal as unknown as Record<string, unknown>).any)),
        'difference' in Set.prototype && !/native code/.test(String((Set.prototype as unknown as Record<string, unknown>).difference)),
      ])
      expect(ours).toEqual([true, true, true])
    },
    oldSafari,
  )
})

test('si play() falla, no dice "En directo" y otro toque lo reintenta', async ({ browser }) => {
  // B rechaza el primer play() del <audio> con el stream, como hace iOS cuando no hubo toque.
  // (El <video> va sin sonido: su play() no decide "En directo".)
  const rejectFirstPlay = async (context: BrowserContext) =>
    context.addInitScript(() => {
      let rejections = 1
      const play = HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
        if (this instanceof HTMLAudioElement && this.srcObject && rejections > 0) {
          rejections--
          // Como en iOS sin toque: tampoco arranca solo por `autoplay`.
          this.autoplay = false
          this.pause()
          return Promise.reject(new DOMException('bloqueado', 'NotAllowedError'))
        }
        return play.call(this)
      }
    })
  await withHouse(
    browser,
    async (p) => {
      try {
        await expect(button(p.viewer, T['ver inicio'])).toBeVisible({ timeout: 60_000 })
      } catch {
        throw await p.failure('B no vuelve a mostrar "Toca para ver" tras el play() rechazado.')
      }
      await expect(p.viewer.getByText(T['ver directo'])).toHaveCount(0)
      await expect(p.viewer.getByText(T['ver inicio aviso'], { exact: true })).toHaveCount(0)
      await expect(p.viewer.getByText(T['aviso apoyo'], { exact: true })).toHaveCount(0)
      // Ahora sí, la ayuda del navegador, sola.
      await expect(p.viewer.getByText(T['ver inicio ayuda'], { exact: true })).toBeVisible()
      await button(p.viewer, T['ver inicio']).click()
      await expect(p.viewer.getByText(T['ver directo'])).toBeVisible()
      await expect(button(p.viewer, T['ver inicio'])).toBeHidden()
    },
    rejectFirstPlay,
  )
})

// En B: se cuentan los osciladores que suenan (arrancados y no parados), y `window.blockAudioPlay`
// hace que play() del <audio> se rechace, como cuando otra app o una llamada tiene el sonido.
// `window.flapAudioPlay`: play() del <audio> resuelve, pero el <audio> se vuelve a pausar enseguida
// (un sistema que acepta play() y no deja sonar).
const countOscillatorsAndBlockable = async (context: BrowserContext) =>
  context.addInitScript(() => {
    const w = window as unknown as { oscillators: number; blockAudioPlay: boolean; flapAudioPlay: boolean }
    w.oscillators = 0
    w.blockAudioPlay = false
    w.flapAudioPlay = false
    const { start, stop } = OscillatorNode.prototype
    OscillatorNode.prototype.start = function (this: OscillatorNode, ...args: [number?]) {
      w.oscillators++
      return start.apply(this, args)
    }
    OscillatorNode.prototype.stop = function (this: OscillatorNode, ...args: [number?]) {
      w.oscillators--
      return stop.apply(this, args)
    }
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      if (this instanceof HTMLAudioElement && w.blockAudioPlay) return Promise.reject(new DOMException('ocupado', 'NotAllowedError'))
      if (this instanceof HTMLAudioElement && w.flapAudioPlay) {
        const played = play.call(this)
        played.then(
          () => this.pause(),
          () => {},
        )
        return played
      }
      return play.call(this)
    }
  })
const oscillators = (page: Page) => page.evaluate(() => (window as unknown as { oscillators: number }).oscillators)
const blockAudioPlay = (page: Page, on: boolean) =>
  page.evaluate((v) => void ((window as unknown as { blockAudioPlay: boolean }).blockAudioPlay = v), on)
const flapAudioPlay = (page: Page, on: boolean) =>
  page.evaluate((v) => void ((window as unknown as { flapAudioPlay: boolean }).flapAudioPlay = v), on)

// Pasado el aviso rojo, no queda nada de él: ni la capa ni sus estados, nada inerte, sin el fondo rojo.
async function expectAlarmCleared(page: Page) {
  const alarm = page.locator('.alarm')
  await expect(alarm).toBeHidden()
  await expect(alarm).not.toHaveClass(/alarm-full/)
  await expect(alarm).not.toHaveClass(/alarm-banner/)
  expect(await page.locator('.screen').evaluate((el) => (el as HTMLElement).inert)).toBe(false)
  await expect(page.locator('#app')).not.toHaveClass(/no-signal/)
}

// Desde ahora, cada animación que empieza dentro del aviso rojo: su nombre y cuándo acaba (ms; Infinity
// si se repite sin fin). Se instala antes de la pérdida para ver la apertura desde su primer fotograma.
const recordAlarmAnimations = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { alarmAnimations: { name: string; end: number }[] }
    w.alarmAnimations = []
    document.addEventListener(
      'animationstart',
      (e) => {
        const target = e.target as Element
        if (!target.closest('.alarm')) return
        for (const a of target.getAnimations({ subtree: true }))
          if (a instanceof CSSAnimation && a.animationName === e.animationName)
            w.alarmAnimations.push({ name: a.animationName, end: Number(a.effect?.getComputedTiming().endTime) })
      },
      true,
    )
  })
const alarmAnimations = (page: Page) =>
  page.evaluate(() => (window as unknown as { alarmAnimations: { name: string; end: number }[] }).alarmAnimations)

test('si el sistema pausa el audio, deja de decir "En directo" y un toque lo reanuda', async ({ browser }) => {
  await withHouse(
    browser,
    async (p) => {
      await expectVideo(p)
      await expect(p.viewer.getByText(T['ver directo'])).toBeVisible({ timeout: 15_000 })
      // El sonido va por el <audio>, con el mismo stream; el <video> va sin sonido.
      const media = await p.viewer.evaluate(() => {
        const video = document.querySelector('video')!
        const audio = document.querySelector('audio')!
        return { same: audio.srcObject === video.srcObject, videoMuted: video.muted, audioPaused: audio.paused }
      })
      expect(media).toEqual({ same: true, videoMuted: true, audioPaused: false })
      // Pausar solo el audio basta: aunque la imagen siga, no se oye al bebé. El sistema no lo
      // devuelve (play() rechazado): el reintento automático falla y sale el botón.
      await blockAudioPlay(p.viewer, true)
      await p.viewer.evaluate(() => document.querySelector('audio')!.pause())
      await expect(p.viewer.getByText(T['ver directo'])).toHaveCount(0)
      await expect(p.viewer.getByText(T['ver buscando'])).toHaveCount(0)
      await expect(button(p.viewer, T['ver inicio'])).toBeVisible()
      // El aviso de la primera vez no vuelve con el botón.
      await expect(p.viewer.getByText(T['ver inicio aviso'], { exact: true })).toHaveCount(0)
      expect(await p.viewer.evaluate(() => document.querySelector('video')!.paused)).toBe(false)
      await blockAudioPlay(p.viewer, false)
      await button(p.viewer, T['ver inicio']).click()
      await expect(p.viewer.getByText(T['ver directo'])).toBeVisible()
      await expect(button(p.viewer, T['ver inicio'])).toBeHidden()
    },
    countOscillatorsAndBlockable,
  )
})

test('si el sonido sigue parado 5 s, pantalla roja y alarma; al volver el sonido, se quita sin tocar', async ({ browser }) => {
  await withHouse(
    browser,
    async (p) => {
      await expectVideo(p)
      await expect(p.viewer.getByText(T['ver directo'])).toBeVisible({ timeout: 15_000 })
      expect(await oscillators(p.viewer)).toBe(0)
      await blockAudioPlay(p.viewer, true)
      await p.viewer.evaluate(() => document.querySelector('audio')!.pause())
      try {
        await expect(p.viewer.getByText(T['motivo sonido-parado'])).toBeVisible({ timeout: 10_000 })
      } catch {
        throw await p.failure('B no muestra "El sonido se ha parado en este móvil" en 10 s.')
      }
      await expect(p.viewer.getByText(T['ver sin señal'], { exact: true })).toBeVisible()
      expect(await oscillators(p.viewer)).toBe(1)
      // El sistema devuelve el sonido: el reintento automático lo recupera, sin toque.
      await blockAudioPlay(p.viewer, false)
      // Vuelve cuando lleva AUDIO_OK_MS (2 s) oyéndose seguido: reintento (≤1 s) + 2 s + un tick.
      await expect(p.viewer.getByText(T['ver directo'])).toBeVisible({ timeout: 10_000 })
      await expect(p.viewer.getByText(T['ver sin señal'], { exact: true })).toBeHidden()
      expect(await oscillators(p.viewer)).toBe(0)
      await expectAlarmCleared(p.viewer)

      // Un <video> (sin sonido) pausado por el sistema vuelve solo.
      await p.viewer.evaluate(() => document.querySelector('video')!.pause())
      await expect.poll(() => p.viewer.evaluate(() => document.querySelector('video')!.paused), { timeout: 5_000 }).toBe(false)
    },
    countOscillatorsAndBlockable,
  )
})

test('si play() se acepta pero el sistema vuelve a pausar el audio, también hay alarma a los 5 s', async ({ browser }) => {
  await withHouse(
    browser,
    async (p) => {
      await expectVideo(p)
      await expect(p.viewer.getByText(T['ver directo'])).toBeVisible({ timeout: 15_000 })
      await flapAudioPlay(p.viewer, true)
      await p.viewer.evaluate(() => document.querySelector('audio')!.pause())
      try {
        await expect(p.viewer.getByText(T['motivo sonido-parado'])).toBeVisible({ timeout: 10_000 })
      } catch {
        throw await p.failure('Con play() aceptado y el audio pausado otra vez, B no muestra "El sonido se ha parado en este móvil" en 10 s.')
      }
      expect(await oscillators(p.viewer)).toBe(1)
      // Mientras siga así (el reintento de cada segundo vuelve a "sonar" un instante), nunca "En directo".
      const seen = await p.viewer.evaluate(
        (directo) =>
          new Promise<boolean>((resolve) => {
            let shown = false
            const status = document.querySelector('.status')!
            const check = () => void (shown ||= status.textContent === directo)
            const observer = new MutationObserver(check)
            observer.observe(status, { childList: true, characterData: true, subtree: true })
            setTimeout(() => {
              observer.disconnect()
              resolve(shown)
            }, 4000)
          }),
        T['ver directo'],
      )
      expect(seen).toBe(false)
      await expect(p.viewer.getByText(T['motivo sonido-parado'])).toBeVisible()
      // Cuando el sonido se queda, vuelve "En directo" sin tocar.
      await flapAudioPlay(p.viewer, false)
      await expect(p.viewer.getByText(T['ver directo'])).toBeVisible({ timeout: 10_000 })
      expect(await oscillators(p.viewer)).toBe(0)
      await expectAlarmCleared(p.viewer)
    },
    countOscillatorsAndBlockable,
  )
})

test('el modo noche se activa y se desactiva según lo que dice la cámara', async ({ browser }) => {
  await withHouse(browser, async (p) => {
    await expectVideo(p)
    await expect(p.viewer.getByText(T['ver directo'])).toBeVisible({ timeout: 15_000 })
    await expect(p.viewer.getByText(T['noche desactivado'])).toBeVisible()
    // La cámara dice qué controles ofrece (en "Detalles técnicos").
    await openTech(p.camera)
    await expect(p.camera.getByText(/^Controles de cámara: /)).toBeVisible()
    const filter = () => p.viewer.evaluate(() => getComputedStyle(document.querySelector('video')!).filter)
    const stored = () => p.viewer.evaluate(() => localStorage.getItem('bm.brillo'))
    const slider = p.viewer.getByLabel(T['brillo'])
    // El brillo de antes, elegido por el usuario.
    await slider.fill('120')
    expect(await filter()).toBe('brightness(1.2)')

    await button(p.viewer, T['botón noche']).click()
    try {
      await expect(p.viewer.getByText(T['noche activado'])).toBeVisible({ timeout: 10_000 })
    } catch {
      throw await p.failure('B no muestra "Modo noche: activado" en 10 s.')
    }
    // El brillo sube a 200 para el modo noche, pero eso no se guarda.
    expect(await filter()).toBe('brightness(2) contrast(1.3)')
    await expect(slider).toHaveValue('200')
    expect(await stored()).toBe('120')
    await expect(p.viewer.getByText(T['noche no admitido'])).toBeHidden()
    // La cámara de verdad bajó a 5 fps (y no perdió la resolución pedida al abrirla).
    const settings = () =>
      p.camera.evaluate(() => {
        const s = (document.querySelector('video')!.srcObject as MediaStream).getVideoTracks()[0].getSettings()
        return { frameRate: s.frameRate, width: s.width }
      })
    expect(await settings()).toEqual({ frameRate: 5, width: 1280 })
    // A 5 fps la vigilancia de la captura (5 s sin avance = parada) no salta.
    await p.viewer.waitForTimeout(STALL_MS + 2000)
    await expectRecording(p.camera, 1)
    await expect(p.viewer.getByText(T['ver directo'])).toBeVisible()
    expect((await settings()).frameRate).toBe(5)

    // Lo que mueva el usuario con el modo noche puesto sí se guarda.
    await slider.fill('300')
    expect(await filter()).toBe('brightness(3) contrast(1.3)')
    expect(await stored()).toBe('300')

    await button(p.viewer, T['botón noche']).click()
    await expect(p.viewer.getByText(T['noche desactivado'])).toBeVisible({ timeout: 10_000 })
    // Al apagarse, el brillo vuelve al de antes del modo noche.
    expect(await filter()).toBe('brightness(1.2)')
    await expect(slider).toHaveValue('120')
    expect((await settings()).frameRate).toBe(15)
    // Tras recargar, lo guardado es lo último que eligió el usuario, no lo que subió el modo noche.
    await p.viewer.reload()
    await expect(button(p.viewer, T['botón ver'])).toBeVisible()
    expect(await stored()).toBe('300')
  })
})

test('el modo noche también se cambia desde la cámara, y cada pantalla enseña lo aplicado', async ({ browser }) => {
  await withHouse(browser, async (p) => {
    await expectVideo(p)
    await expect(p.viewer.getByText(T['ver directo'])).toBeVisible({ timeout: 15_000 })
    await expect(p.camera.getByText(T['noche desactivado'])).toBeVisible()
    await expect(p.viewer.getByText(T['noche desactivado'])).toBeVisible()

    // Un toque primero: si la cámara ya se atenuó, solo la despierta (y no pulsa nada); si no, vuelve
    // a contar los DIM_AFTER_MS. `force`: el toque cae donde esté, sobre la capa o sobre el estado.
    await p.camera.locator('.status').click({ force: true })
    await expect(p.camera.locator('.dim')).toBeHidden()
    await expect(p.camera.getByText(T['noche desactivado'])).toBeVisible()
    await button(p.camera, T['botón noche']).click()
    try {
      await expect(p.camera.getByText(T['noche activado'])).toBeVisible({ timeout: 10_000 })
    } catch {
      throw await p.failure('A no muestra "Modo noche: activado" en 10 s tras pulsar su botón.')
    }
    await expect(button(p.camera, T['botón noche'])).toHaveAttribute('aria-pressed', 'true')
    await expect(p.camera.getByText(T['noche no admitido cámara'])).toBeHidden()
    // Llega a los espectadores con los latidos.
    try {
      await expect(p.viewer.getByText(T['noche activado'])).toBeVisible({ timeout: 10_000 })
    } catch {
      throw await p.failure('B no muestra "Modo noche: activado" en 10 s tras pulsar el botón de A.')
    }

    // Lo apaga un espectador: la cámara lo enseña también.
    await button(p.viewer, T['botón noche']).click()
    try {
      await expect(p.camera.getByText(T['noche desactivado'])).toBeVisible({ timeout: 10_000 })
    } catch {
      throw await p.failure('A no muestra "Modo noche: desactivado" en 10 s tras apagarlo B.')
    }
    await expect(button(p.camera, T['botón noche'])).toHaveAttribute('aria-pressed', 'false')
    await expect(p.viewer.getByText(T['noche desactivado'])).toBeVisible({ timeout: 10_000 })
  })
})

// Cierra la cámara A y comprueba en B la capa roja, la alarma y el silencio. `reducedMotion`: B pide
// "sin movimiento" (no hay ninguna animación, y todo se usa igual). `before`: lo que hace B justo antes de
// que se cierre la cámara (p. ej. entrar en pantalla completa); entonces, además, eso acaba.
async function closeCameraAlarm(p: Pages, reducedMotion: boolean, before?: () => Promise<void>) {
  await expectVideo(p)
  await expect(p.viewer.getByText(T['ver directo'])).toBeVisible({ timeout: 15_000 })
  expect(await oscillators(p.viewer)).toBe(0)
  if (reducedMotion) await p.viewer.emulateMedia({ reducedMotion: 'reduce' })
  await recordAlarmAnimations(p.viewer)
  await before?.()
  await p.camera.close()
  try {
    await expect(p.viewer.getByText(T['ver sin señal'], { exact: true })).toBeVisible({ timeout: 15_000 })
  } catch {
    throw await p.failure('B no muestra "Sin señal" en 15 s tras cerrar la cámara.')
  }
  // La capa roja ocupa la pantalla y se puede usar al momento, con la animación aún en marcha.
  const alarm = p.viewer.locator('.alarm')
  await expect(alarm).toHaveClass(/alarm-full/)
  const reason = await alarm.locator('.alarm-reason').innerText()
  expect(reason.length).toBeGreaterThan(0)
  await expect(alarm.getByText(reason, { exact: true })).toBeVisible()
  await expect(button(p.viewer, T['botón alarma'])).toBeVisible()
  // El foco va a "Silenciar alarma".
  await expect(button(p.viewer, T['botón alarma'])).toBeFocused()
  await expect(p.viewer.getByText(T['ver directo'])).toHaveCount(0)
  await expect(p.viewer.locator('#app')).toHaveClass(/no-signal/)
  expect(await oscillators(p.viewer)).toBe(1)
  if (before) {
    // La pantalla completa acabó, la de la página y la del navegador.
    await expect(p.viewer.locator('#app')).not.toHaveClass(/full-view/)
    await expect(p.viewer.locator('.feed')).not.toHaveClass(/feed-full/)
    await expect.poll(() => p.viewer.evaluate(() => document.fullscreenElement)).toBeNull()
  }
  if (reducedMotion) {
    // Sin movimiento: ni la apertura ni las ondas.
    await p.viewer.waitForTimeout(500)
    expect(await alarmAnimations(p.viewer)).toEqual([])
    expect(await alarm.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0)
  } else {
    // La apertura dura como mucho 400 ms (las ondas, que se repiten sin fin, no cuentan); se vio empezar.
    await expect.poll(async () => (await alarmAnimations(p.viewer)).filter((a) => Number.isFinite(a.end)).length).toBeGreaterThan(0)
    const reveal = (await alarmAnimations(p.viewer)).filter((a) => Number.isFinite(a.end))
    expect(reveal.filter((a) => a.end > 400)).toEqual([])
  }
  // Silenciar para el sonido pero mantiene el aviso: la capa se recoge en una franja sobre el vídeo.
  await button(p.viewer, T['botón alarma']).click()
  await expect(button(p.viewer, T['botón alarma'])).toBeHidden()
  expect(await oscillators(p.viewer)).toBe(0)
  await expect(alarm).not.toHaveClass(/alarm-full/)
  await expect(alarm).toHaveClass(/alarm-banner/)
  await expect(p.viewer.getByText(T['ver sin señal'], { exact: true })).toBeVisible()
  await expect(alarm.getByText(reason, { exact: true })).toBeVisible()
  await expect(alarm.getByText(T['alarma silenciada'], { exact: true })).toBeVisible()
  const feed = p.viewer.locator('.feed')
  await expect(feed).toBeVisible()
  const [box, banner] = [(await feed.boundingBox())!, (await alarm.boundingBox())!]
  expect(banner.y).toBeGreaterThanOrEqual(box.y - 1)
  expect(banner.y + banner.height).toBeLessThanOrEqual(box.y + box.height + 1)
  expect(banner.height).toBeLessThan(box.height)
  await expect(p.viewer.locator('#app')).toHaveClass(/no-signal/)
}

test('cerrar la cámara dispara el aviso, también sin movimiento', async ({ browser }) => {
  await withHouse(browser, (p) => closeCameraAlarm(p, true), countOscillatorsAndBlockable)
})

test('tras silenciar, otro motivo vuelve a abrir la capa roja y a sonar', async ({ browser }) => {
  await withHouse(
    browser,
    async (p) => {
      await expectVideo(p)
      await expect(p.viewer.getByText(T['ver directo'])).toBeVisible({ timeout: 15_000 })
      expect(await oscillators(p.viewer)).toBe(0)
      // Primer motivo: el sonido de este móvil se para (y play() se rechaza: sale "Toca para ver").
      // En un móvil apaisado, con el botón dentro de la capa.
      await p.viewer.setViewportSize({ width: 844, height: 390 })
      await blockAudioPlay(p.viewer, true)
      await p.viewer.evaluate(() => document.querySelector('audio')!.pause())
      try {
        await expect(p.viewer.getByText(T['motivo sonido-parado'])).toBeVisible({ timeout: 10_000 })
      } catch {
        throw await p.failure('B no muestra "El sonido se ha parado en este móvil" en 10 s.')
      }
      const alarm = p.viewer.locator('.alarm')
      await expect(alarm).toHaveClass(/alarm-full/)
      expect(await oscillators(p.viewer)).toBe(1)
      const tap = button(p.viewer, T['ver inicio'])
      await expect(alarm.getByRole('button', { name: T['ver inicio'], exact: true })).toBeVisible()
      // Ni en la capa roja sale el aviso de la primera vez.
      await expect(p.viewer.getByText(T['ver inicio aviso'], { exact: true })).toHaveCount(0)
      // La capa se desplaza desde arriba: subida del todo, el icono no queda cortado; bajada, el botón se alcanza.
      expect(
        await alarm.evaluate((el) => {
          el.scrollTop = 0
          return el.firstElementChild!.getBoundingClientRect().top >= el.getBoundingClientRect().top
        }),
      ).toBe(true)
      await expect(p.viewer.getByText(T['ver sin señal'], { exact: true })).toBeInViewport({ ratio: 1 })
      await tap.scrollIntoViewIfNeeded()
      await expect(tap).toBeInViewport({ ratio: 1 })

      // Silenciada: franja sobre el vídeo. En un móvil estrecho, la franja no tapa "Toca para ver".
      await button(p.viewer, T['botón alarma']).click()
      expect(await oscillators(p.viewer)).toBe(0)
      await expect(alarm).toHaveClass(/alarm-banner/)
      await p.viewer.setViewportSize({ width: 320, height: 568 })
      await expect(tap).toBeVisible()
      await expect(p.viewer.getByText(T['ver inicio aviso'], { exact: true })).toHaveCount(0)
      const [bannerBox, tapBox] = [(await alarm.boundingBox())!, (await tap.boundingBox())!]
      const apart =
        tapBox.y >= bannerBox.y + bannerBox.height ||
        tapBox.y + tapBox.height <= bannerBox.y ||
        tapBox.x >= bannerBox.x + bannerBox.width ||
        tapBox.x + tapBox.width <= bannerBox.x
      expect(apart).toBe(true)
      expect(await noSideScrollOf(p.viewer)).toBe(true)
      expect(await clippedLabels(p.viewer)).toEqual([])

      // Segundo motivo: la cámara se va. La capa vuelve entera, con "Silenciar alarma", y vuelve a sonar.
      await p.camera.close()
      try {
        await expect(alarm.locator('.alarm-reason')).not.toHaveText(T['motivo sonido-parado'], { timeout: 15_000 })
      } catch {
        throw await p.failure('B no cambia de motivo en 15 s tras cerrar la cámara.')
      }
      await expect(alarm).toHaveClass(/alarm-full/)
      await expect(alarm).not.toHaveClass(/alarm-banner/)
      await expect(button(p.viewer, T['botón alarma'])).toBeVisible()
      await expect(alarm.getByText(T['alarma silenciada'], { exact: true })).toBeHidden()
      expect(await oscillators(p.viewer)).toBe(1)
    },
    countOscillatorsAndBlockable,
  )
})

test('cerrar la cámara dispara el aviso', async ({ browser }) => {
  await withHouse(browser, (p) => closeCameraAlarm(p, false), countOscillatorsAndBlockable)
})

// ——— Pantalla completa en el espectador ———

const fullButton = (page: Page) => button(page, T['ver pantalla completa'])
const leaveFullButton = (page: Page) => button(page, T['ver salir pantalla completa'])
// Modo pantalla completa de la página: la clase en #app.
const inFull = (page: Page) => page.evaluate(() => document.getElementById('app')!.classList.contains('full-view'))
// El elemento a pantalla completa del navegador (su id), o null.
const fullscreenId = (page: Page) => page.evaluate(() => document.fullscreenElement?.id ?? null)

// La caja del vídeo: tan grande como cabe (toca la pantalla en un lado, a un píxel), dentro de la pantalla,
// centrada, y con la proporción del vídeo que llega (con bandas, sin recortar).
const fullVideoBox = (page: Page) =>
  page.evaluate(() => {
    const video = document.querySelector('video')!
    const r = video.getBoundingClientRect()
    const [w, h] = [window.innerWidth, window.innerHeight]
    return {
      touches: Math.abs(r.width - w) <= 1 || Math.abs(r.height - h) <= 1,
      inside: r.left >= -1 && r.top >= -1 && r.right <= w + 1 && r.bottom <= h + 1,
      centred: Math.abs(r.left + r.width / 2 - w / 2) <= 1 && Math.abs(r.top + r.height / 2 - h / 2) <= 1,
      ratioOff: Math.abs(r.width / r.height / (video.videoWidth / video.videoHeight) - 1) < 0.02,
      fit: getComputedStyle(video).objectFit,
    }
  })
const filling = { touches: true, inside: true, centred: true, ratioOff: true, fit: 'contain' }

// Desde ahora, cada transición que empieza en los controles de encima de la imagen.
const recordControlTransitions = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { controlTransitions: string[] }
    w.controlTransitions = []
    document.addEventListener('transitionstart', (e) => {
      if ((e.target as Element).closest('.feed-top')) w.controlTransitions.push(e.propertyName)
    })
  })
const controlTransitions = (page: Page) => page.evaluate(() => (window as unknown as { controlTransitions: string[] }).controlTransitions)

test('pantalla completa: el botón sale solo con imagen y no se enseña al buscar', async ({ page }) => {
  // Un código sin cámara: antes del toque y buscando, no hay imagen ni botón.
  await page.goto(`/app/#casa=${generateCode()}&modo=ver`)
  await expect(button(page, T['ver inicio'])).toBeVisible()
  await expect(fullButton(page)).toHaveCount(0)
  await button(page, T['ver inicio']).click()
  await expect(page.getByText(T['ver buscando'])).toBeVisible()
  await page.waitForTimeout(1500)
  await expect(fullButton(page)).toHaveCount(0)
})

// Como en un iPhone: sin pantalla completa para elementos (solo la de la página).
const withoutElementFullscreen = (context: BrowserContext) =>
  context.addInitScript(() => {
    delete (Element.prototype as Partial<Element>).requestFullscreen
  })

test('pantalla completa llena la pantalla sin recortar, vertical y apaisado, y el sonido sigue', async ({ browser }) => {
  await withHouse(
    browser,
    async (p) => {
      const v = p.viewer
      await v.setViewportSize({ width: 390, height: 844 })
      await expectVideo(p)
      await expect(v.getByText(T['ver directo'])).toBeVisible({ timeout: 15_000 })
      await expect(fullButton(v)).toBeVisible()
      // El botón va en la esquina de abajo a la derecha de la tarjeta del vídeo.
      const [card, corner] = [(await v.locator('.feed').boundingBox())!, (await fullButton(v).boundingBox())!]
      expect(corner.x + corner.width).toBeGreaterThan(card.x + card.width - 70)
      expect(corner.y + corner.height).toBeGreaterThan(card.y + card.height - 70)
      const audioPaused = () => v.evaluate(() => document.querySelector('audio')!.paused)
      const videoNode = await v.evaluateHandle(() => document.querySelector('video')!)

      await fullButton(v).click()
      expect(await inFull(v)).toBe(true)
      expect(await fullVideoBox(v)).toEqual(filling)
      // Encima: estado, red y salir; ni la bandeja ni "Volver" (salir del espectador son dos pasos).
      await expect(v.locator('.status')).toBeVisible()
      await expect(v.locator('.net')).toBeVisible()
      await expect(leaveFullButton(v)).toBeVisible()
      await expect(button(v, T['volver'])).toBeHidden()
      await expect(fullButton(v)).toBeHidden()
      await expect(v.getByLabel(T['brillo'])).toBeHidden()
      await expect(button(v, T['botón noche'])).toBeHidden()
      await expect(v.getByRole('meter', { name: T['nivel de ruido'] })).toBeHidden()
      // El sonido, como un resplandor al pie que sigue a --lvl.
      await expect(v.locator('.feed-glow')).toBeVisible()
      // El brillo sigue aplicándose a la imagen, y es el mismo <video>, reproduciendo.
      expect(await v.evaluate(() => getComputedStyle(document.querySelector('video')!).filter)).toMatch(/^brightness\(/)
      expect(await v.evaluate((node) => node === document.querySelector('video') && !node.paused, videoNode)).toBe(true)

      // Girar el móvil: llena la pantalla igual, sin hacer nada.
      await v.setViewportSize({ width: 844, height: 390 })
      expect(await fullVideoBox(v)).toEqual(filling)
      await expect(leaveFullButton(v)).toBeInViewport()
      await expect(v.locator('.status')).toBeInViewport()
      await v.setViewportSize({ width: 390, height: 844 })
      expect(await fullVideoBox(v)).toEqual(filling)

      // El sonido no se paró al entrar ni al salir, y sigue "En directo".
      expect(await audioPaused()).toBe(false)
      await leaveFullButton(v).click()
      expect(await inFull(v)).toBe(false)
      await expect(v.getByLabel(T['brillo'])).toBeVisible()
      await expect(button(v, T['volver'])).toBeVisible()
      await expect(fullButton(v)).toBeVisible()
      await expect(v.locator('.feed-glow')).toBeHidden()
      expect(await audioPaused()).toBe(false)
      await v.waitForTimeout(2000)
      await expect(v.getByText(T['ver directo'])).toBeVisible()
      expect(await audioPaused()).toBe(false)
      expect(await v.evaluate((node) => node === document.querySelector('video') && !node.paused, videoNode)).toBe(true)
      // Sin pantalla completa del navegador en ningún momento.
      expect(await fullscreenId(v)).toBeNull()

      // Salir del espectador desde aquí no deja nada de la pantalla completa.
      await fullButton(v).click()
      expect(await inFull(v)).toBe(true)
      await leaveFullButton(v).click()
      await button(v, T['volver']).click()
      await expect(button(v, T['botón cámara'])).toBeVisible()
      await expect(v.locator('#app')).not.toHaveClass(/full-view/)
    },
    withoutElementFullscreen,
  )
})

test('donde el navegador tiene pantalla completa, también se usa, y salir de ella por otro camino acaba la de la página', async ({ browser }) => {
  await withHouse(browser, async (p) => {
    const v = p.viewer
    await expectVideo(p)
    await expect(v.getByText(T['ver directo'])).toBeVisible({ timeout: 15_000 })
    // Para #app, que lleva también la capa roja.
    await fullButton(v).click()
    expect(await inFull(v)).toBe(true)
    await expect.poll(() => fullscreenId(v)).toBe('app')
    expect(await fullVideoBox(v)).toEqual(filling)
    await leaveFullButton(v).click()
    expect(await inFull(v)).toBe(false)
    await expect.poll(() => fullscreenId(v)).toBeNull()
    // Esc o un gesto del sistema: la del navegador se va y la de la página también.
    await fullButton(v).click()
    await expect.poll(() => fullscreenId(v)).toBe('app')
    await v.evaluate(() => document.exitFullscreen())
    await expect.poll(() => inFull(v)).toBe(false)
    await expect(fullButton(v)).toBeVisible()
    await expect(button(v, T['volver'])).toBeVisible()
    await expect(v.getByLabel(T['brillo'])).toBeVisible()
    // Si la del navegador llega cuando ya se salió de la de la página, se deshace.
    await fullButton(v).click()
    await leaveFullButton(v).click()
    expect(await inFull(v)).toBe(false)
    await v.waitForTimeout(1000)
    expect(await fullscreenId(v)).toBeNull()
    await expect(v.getByText(T['ver directo'])).toBeVisible()
  })
})

test('en pantalla completa los controles se van a los 3 s; un toque los trae sin hacer nada más', async ({ browser }) => {
  await withHouse(
    browser,
    async (p) => {
      const v = p.viewer
      await expectVideo(p)
      await expect(v.getByText(T['ver directo'])).toBeVisible({ timeout: 15_000 })
      await recordControlTransitions(v)
      await fullButton(v).click()
      await expect(leaveFullButton(v)).toBeVisible()
      await v.waitForTimeout(2000)
      await expect(leaveFullButton(v)).toBeVisible()
      await v.waitForTimeout(1600)
      await expect(leaveFullButton(v)).toBeHidden()
      await expect(v.locator('.status')).toBeHidden()
      await expect(v.locator('.net')).toBeHidden()
      // El resplandor del sonido no se va.
      await expect(v.locator('.feed-glow')).toBeVisible()
      // Se fueron con un fundido.
      expect(await controlTransitions(v)).toContain('opacity')
      // Un toque en el centro: vuelven, y sigue en pantalla completa.
      const { width, height } = v.viewportSize()!
      await v.mouse.click(width / 2, height / 2)
      await expect(leaveFullButton(v)).toBeVisible()
      await expect(v.locator('.status')).toBeVisible()
      expect(await inFull(v)).toBe(true)
      expect(await fullVideoBox(v)).toEqual(filling)
      // Y se vuelven a ir a los 3 s.
      await expect(leaveFullButton(v)).toBeHidden({ timeout: 4500 })
      // Un toque justo donde está "Salir" (oculto): solo los enseña, no sale.
      // (Oculto no está en el árbol de accesibilidad: se busca por su etiqueta.)
      const leave = (await v.locator(`button[aria-label="${T['ver salir pantalla completa']}"]`).boundingBox())!
      await v.mouse.click(leave.x + leave.width / 2, leave.y + leave.height / 2)
      await expect(leaveFullButton(v)).toBeVisible()
      expect(await inFull(v)).toBe(true)
      await leaveFullButton(v).click()
      expect(await inFull(v)).toBe(false)
    },
    withoutElementFullscreen,
  )
})

test('sin movimiento, los controles de la pantalla completa se van sin fundido', async ({ browser }) => {
  await withHouse(
    browser,
    async (p) => {
      const v = p.viewer
      await v.emulateMedia({ reducedMotion: 'reduce' })
      await expectVideo(p)
      await expect(v.getByText(T['ver directo'])).toBeVisible({ timeout: 15_000 })
      await recordControlTransitions(v)
      await fullButton(v).click()
      await expect(leaveFullButton(v)).toBeHidden({ timeout: 4500 })
      await v.mouse.click(20, v.viewportSize()!.height / 2)
      await expect(leaveFullButton(v)).toBeVisible()
      expect(await controlTransitions(v)).toEqual([])
      expect(await v.locator('.feed-top').evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0)
    },
    withoutElementFullscreen,
  )
})

test('si se cierra la cámara en pantalla completa, sale la capa roja como siempre y la pantalla completa acaba', async ({ browser }) => {
  await withHouse(
    browser,
    (p) =>
      closeCameraAlarm(p, false, async () => {
        await fullButton(p.viewer).click()
        expect(await inFull(p.viewer)).toBe(true)
      }),
    countOscillatorsAndBlockable,
  )
})

const previewStreamId = (page: Page) =>
  page.evaluate(() => (document.querySelector('video')?.srcObject as MediaStream | null)?.id ?? null)

// Cuenta fotogramas nuevos en el <video> de la página; false si no llegan 5 en 10 s.
const framesArrive = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        const video = document.querySelector('video')!
        let n = 0
        const step = () => (++n >= 5 ? resolve(true) : video.requestVideoFrameCallback(step))
        video.requestVideoFrameCallback(step)
        setTimeout(() => resolve(false), 10_000)
      }),
  )

test('la cámara enseña el QR sin dejar de emitir, cambia de cámara y se atenúa', async ({ page }) => {
  await page.goto(`/app/#casa=${generateCode()}`)
  await button(page, T['botón cámara']).click()
  const recording = fill(T['cámara estado'], { n: 0 })
  await expectRecording(page, 0)

  // Con el QR abierto no se atenúa, y la emisión sigue.
  await button(page, T['botón qr']).click()
  const sheet = qrSheet(page)
  await expect(sheet.locator('canvas')).toBeVisible()
  await page.waitForTimeout(DIM_AFTER_MS + 1000)
  await expect(page.locator('.dim')).toBeHidden()
  await expectRecording(page, 0)
  expect(await framesArrive(page)).toBe(true)
  // Un toque fuera de la hoja la cierra.
  await page.locator('.sheet-scrim').click({ position: { x: 20, y: 20 } })
  await expect(sheet).toBeHidden()

  const before = await previewStreamId(page)
  await button(page, T['botón cambiar cámara']).click()
  await expect.poll(() => previewStreamId(page)).not.toBe(before)
  await expectRecording(page, 0)

  // Sin tocar, la capa negra aparece; un toque la quita.
  await expect(page.locator('.dim')).toBeVisible({ timeout: DIM_AFTER_MS + 5000 })
  // El estado y, en su propia línea, el diagnóstico de la captura.
  await expect(page.locator('.dim-text')).toHaveText(new RegExp(`^${recording}\\s+Captura: t=`))
  // Pasado el fundido de un segundo, no se mueve nada en toda la página.
  await page.waitForTimeout(1500)
  expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)).toBe(0)
  await page.locator('.dim').click()
  await expect(page.locator('.dim')).toBeHidden()
})

test('la cámara enseña la línea de diagnóstico de la captura y, sana, no se reinicia', async ({ page }) => {
  await page.goto(`/app/#casa=${generateCode()}`)
  await button(page, T['botón cámara']).click()
  await expectRecording(page, 0)
  await page.waitForTimeout(8000)
  // En "Detalles técnicos".
  await openTech(page)
  const line = page.getByText(/^Captura: t=/)
  await expect(line).toBeVisible()
  await expect(line).toContainText('vigilante OK')
  await expect(line).toContainText('reinicios 0')
})

test('si la pista de la cámara termina, se reinicia la captura y los espectadores siguen viendo', async ({ browser }) => {
  await withHouse(browser, async (p) => {
    await expectVideo(p)
    const before = await previewStreamId(p.camera)
    await p.camera.evaluate(() => {
      const track = (document.querySelector('video')!.srcObject as MediaStream).getVideoTracks()[0]
      track.stop()
      track.dispatchEvent(new Event('ended'))
    })
    await expect.poll(() => previewStreamId(p.camera), { timeout: 15_000 }).not.toBe(before)
    await expectRecording(p.camera, 1)
    // El diagnóstico cuenta el reinicio y su motivo.
    await expect(p.camera.getByText(/^Captura: t=/)).toContainText('reinicios 1 (último: pista terminada)')
    await p.viewer.waitForTimeout(1000)
    if (!(await framesArrive(p.viewer))) throw await p.failure('B no recibe fotogramas nuevos tras reiniciar la captura.')

    // Un espectador que llega después recibe el stream nuevo.
    const lateContext = await browser.newContext()
    try {
      const late = await lateContext.newPage()
      await late.goto(`/app/#casa=${p.code}`)
      await button(late, T['botón ver']).click()
      await button(late, T['ver inicio']).click()
      if (!(await late.waitForFunction(() => (document.querySelector('video')?.videoWidth ?? 0) > 0, null, { timeout: 60_000 }).catch(() => null)))
        throw await p.failure('El espectador que llega tarde no recibe vídeo.')
      if (!(await framesArrive(late))) throw await p.failure('El espectador que llega tarde no recibe fotogramas.')
      await expectRecording(p.camera, 2)
    } finally {
      await lateContext.close()
    }
  })
})

test('un toque sobre la pantalla atenuada no pulsa el botón de debajo', async ({ browser }) => {
  // Con pantalla táctil, como en el iPhone: el click llega donde acaba el toque.
  const context = await browser.newContext({ hasTouch: true })
  try {
    const page = await context.newPage()
    await page.goto(`/app/#casa=${generateCode()}`)
    await button(page, T['botón cámara']).click()
    await expectRecording(page, 0)
    await expect(page.locator('.dim')).toBeVisible({ timeout: DIM_AFTER_MS + 5000 })

    const back = (await button(page, T['volver']).boundingBox())!
    await page.touchscreen.tap(back.x + back.width / 2, back.y + back.height / 2)
    await expect(page.locator('.dim')).toBeHidden()
    await page.waitForTimeout(500)
    await expectRecording(page, 0)
    await expect(button(page, T['volver'])).toBeVisible()
  } finally {
    await context.close()
  }
})

test('con el QR de la cámara abierto, tocar fuera lo cierra sin pulsar lo de debajo', async ({ browser }) => {
  // Con pantalla táctil, como en el iPhone: el click llega donde acaba el toque.
  const context = await browser.newContext({ hasTouch: true })
  try {
    const page = await context.newPage()
    await page.goto(`/app/#casa=${generateCode()}`)
    await button(page, T['botón cámara']).click()
    await expectRecording(page, 0)
    const night = button(page, T['botón noche'])
    await expect(night).toBeEnabled()
    await expect(night).toHaveAttribute('aria-pressed', 'false')
    const sheet = qrSheet(page)
    // Dónde están "Modo noche", "Volver" y "Cambiar cámara": con la hoja abierta, debajo del fondo oscurecido.
    const center = async (name: string) => {
      const box = (await button(page, name).boundingBox())!
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }
    const scrimAt = (at: { x: number; y: number }) =>
      page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.classList.contains('sheet-scrim') ?? false, at)
    const stream = await previewStreamId(page)
    expect(stream).not.toBeNull()

    for (const name of [T['botón noche'], T['volver'], T['botón cambiar cámara']]) {
      const at = await center(name)
      await button(page, T['botón qr']).click()
      await expect(sheet).toBeVisible()
      expect(await scrimAt(at)).toBe(true)
      await page.touchscreen.tap(at.x, at.y)
      await expect(sheet).toBeHidden()
      await page.waitForTimeout(1000)
      // Ni el modo noche cambió, ni se salió de la cámara, ni se cambió de cámara.
      await expect(night).toHaveAttribute('aria-pressed', 'false')
      await expect(page.getByText(T['noche desactivado'])).toBeVisible()
      await expectRecording(page, 0)
      await expect(button(page, T['volver'])).toBeVisible()
      expect(await previewStreamId(page)).toBe(stream)
    }
  } finally {
    await context.close()
  }
})

test('el QR de la cámara se cierra solo al minuto y después la pantalla se atenúa', async ({ page }) => {
  test.setTimeout(QR_CLOSE_MS + DIM_AFTER_MS + 60_000)
  await page.goto('/app/')
  await button(page, T['botón cámara']).click()
  // La primera vez se abre solo.
  await expect(qrSheet(page)).toBeVisible()
  await expectRecording(page, 0)
  await expect(qrSheet(page)).toBeHidden({ timeout: QR_CLOSE_MS + 5000 })
  // Abierto no se atenuaba; cerrado, vuelve a contar.
  await expect(page.locator('.dim')).toBeHidden()
  await expect(page.locator('.dim')).toBeVisible({ timeout: DIM_AFTER_MS + 5000 })
  await expectRecording(page, 0)
})

test('la cámara no se recorta y cabe en un móvil estrecho y apaisado', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 2 })
  try {
    const page = await context.newPage()
    await page.goto(`/app/#casa=${generateCode()}`)
    await button(page, T['botón cámara']).click()
    await expectRecording(page, 0)
    // La vista previa tiene la proporción del vídeo de la cámara (a 2 % como mucho).
    const mismatch = () =>
      page.evaluate(() => {
        const video = document.querySelector('video')!
        const box = video.getBoundingClientRect()
        return Math.abs(box.width / box.height / (video.videoWidth / video.videoHeight) - 1)
      })
    await expect.poll(mismatch).toBeLessThan(0.02)

    // Móvil estrecho: nada se desplaza de lado ni se corta, tampoco con los detalles o el QR abiertos.
    expect(await noSideScrollOf(page)).toBe(true)
    expect(await clippedLabels(page)).toEqual([])
    await openTech(page)
    expect(await noSideScrollOf(page)).toBe(true)
    expect(await clippedLabels(page)).toEqual([])
    // Lo que no cabe se desplaza dentro de #app; el documento no se desplaza nunca.
    const scrolls = () =>
      page.evaluate(() => {
        const app = document.getElementById('app')!
        app.scrollTop = app.scrollHeight
        return { document: document.documentElement.scrollHeight > window.innerHeight, app: app.scrollTop > 0 }
      })
    expect(await scrolls()).toEqual({ document: false, app: true })
    await button(page, T['botón qr']).click()
    await expect(qrSheet(page)).toBeVisible()
    expect(await noSideScrollOf(page)).toBe(true)
    expect(await clippedLabels(page)).toEqual([])
    // Con #app desplazado, la capa de la hoja cubre toda la pantalla.
    const layerBox = await page.locator('.sheet-layer:not([hidden])').evaluate((el) => {
      const r = el.getBoundingClientRect()
      return [r.x, r.y, r.width, r.height]
    })
    expect(layerBox).toEqual([0, 0, 320, 568])
    await qrSheet(page).getByRole('button', { name: T['cerrar'], exact: true }).click()
    await expect(qrSheet(page)).toBeHidden()

    // Móvil apaisado: la vista previa se ve, sin desplazamiento lateral, y las acciones se alcanzan.
    await page.setViewportSize({ width: 844, height: 390 })
    await expect(page.locator('video')).toBeInViewport()
    expect(await noSideScrollOf(page)).toBe(true)
    expect(await clippedLabels(page)).toEqual([])
    expect(await mismatch()).toBeLessThan(0.02)
    for (const name of [T['botón cambiar cámara'], T['botón noche'], T['botón qr']]) {
      await button(page, name).scrollIntoViewIfNeeded()
      await expect(button(page, name)).toBeInViewport()
    }
  } finally {
    await context.close()
  }
})
