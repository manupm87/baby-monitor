import { codeFromText, forgetCode, generateCode, saveCode, shareUrl, type CodeStore } from '../house'
import { landingFromApp } from '../landing/site'
import { h, type SetupDeps } from '../screen'
import { LANG, T } from '../texts'
import { icon, type IconName } from '../ui/icons'
import { createQrSheet } from '../ui/qrsheet'
import { createSheet, type Sheet } from '../ui/sheet'

// localStorage can throw (Safari private mode, storage blocked): then the code only lives in memory for
// this session.
function persist(action: (store: CodeStore) => void): void {
  try {
    action(localStorage)
  } catch {
    /* no storage: carry on with the code in memory */
  }
}

// Large mode card: a single button whose accessible name is just the short label; the description goes
// separately, as the accessible description.
function modeCard(id: string, label: string, description: string, glyph: IconName, accent: boolean): HTMLButtonElement {
  const titleId = `${id}-title`
  const descId = `${id}-desc`
  const card = h(
    'button',
    { type: 'button', className: accent ? 'mode mode-accent' : 'mode' },
    h('span', { className: 'mode-icon' }, icon(glyph)),
    h(
      'span',
      { className: 'mode-text' },
      h('span', { className: 'mode-title', id: titleId, textContent: label }),
      h('span', { className: 'mode-desc', id: descId, textContent: description }),
    ),
    icon('chevron'),
  )
  card.setAttribute('aria-labelledby', titleId)
  card.setAttribute('aria-describedby', descId)
  return card
}

// The "Viewer" sheet on an unpaired device: explains how to pair it and lets the QR link be pasted (in case
// it was sent over). With a valid link it calls `link` with its code; otherwise it warns and stays open.
function createLinkSheet(link: (code: string) => void): Sheet {
  const field = h('input', { type: 'text', className: 'link-input', id: 'link-input', autocomplete: 'off', spellcheck: false })
  field.setAttribute('inputmode', 'url')
  field.setAttribute('autocapitalize', 'off')
  field.setAttribute('autocorrect', 'off')
  const label = h('label', { className: 'link-label', htmlFor: field.id, textContent: T['pair paste'] })
  const error = h('p', { className: 'link-error', textContent: T['pair invalid'], hidden: true })
  error.id = 'link-error'
  error.setAttribute('role', 'alert')
  field.setAttribute('aria-describedby', error.id)
  const submit = h('button', { type: 'submit', className: 'btn btn-accent', textContent: T['pair button'] })
  const close = h('button', { type: 'button', className: 'btn', textContent: T['close'] })
  const form = h('form', { className: 'link-form', noValidate: true }, label, field, error, h('div', { className: 'sheet-actions' }, submit, close))

  const sheet = createSheet({
    title: T['pair title'],
    content: [h('p', { className: 'sheet-text', textContent: T['home unpaired'] }), form],
  })
  field.addEventListener('input', () => {
    error.hidden = true
    field.removeAttribute('aria-invalid')
  })
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const code = codeFromText(field.value)
    if (!code) {
      error.hidden = false
      field.setAttribute('aria-invalid', 'true')
      return
    }
    sheet.close()
    link(code)
  })
  close.onclick = () => sheet.close()
  return {
    el: sheet.el,
    // Cleared every time (on opening, not on closing: while it slides down, it looks as it was).
    open() {
      if (!sheet.isOpen) {
        field.value = ''
        error.hidden = true
        field.removeAttribute('aria-invalid')
      }
      sheet.open()
    },
    close: sheet.close,
    get isOpen() {
      return sheet.isOpen
    },
  }
}

// The three getting-started steps, on an unpaired device: a footer to the cards, not another card.
// The round number is decoration (the list is already numbered for a screen reader). `role="list"`
// because Safari drops list semantics from a list without bullets.
function stepsList(): HTMLElement {
  const items = (['step 1', 'step 2', 'step 3'] as const).map((key, i) => {
    const n = h('span', { className: 'step-n', textContent: String(i + 1) })
    n.setAttribute('aria-hidden', 'true')
    return h('li', { className: 'step' }, n, h('span', { textContent: T[key] }))
  })
  const list = h('ol', { className: 'steps' }, ...items)
  list.setAttribute('role', 'list')
  list.setAttribute('aria-label', T['steps name'])
  return list
}

// Information sheet: rows of icon (decoration) and text, an optional note at the bottom and "Close".
function createInfoSheet(title: string, rows: [IconName, keyof typeof T][], note?: string): Sheet {
  const list = h(
    'ul',
    { className: 'help-list' },
    ...rows.map(([glyph, key]) => h('li', { className: 'help-row' }, icon(glyph), h('p', { textContent: T[key] }))),
  )
  list.setAttribute('role', 'list')
  const close = h('button', { type: 'button', className: 'btn', textContent: T['close'] })
  const sheet = createSheet({
    title,
    content: [list, ...(note ? [h('p', { className: 'sheet-text sheet-note', textContent: note })] : []), h('div', { className: 'sheet-actions' }, close)],
  })
  close.onclick = () => sheet.close()
  return sheet
}

// "How it works": each part with its icon and, at the bottom, the notice that it is an aid.
const createHelpSheet = (): Sheet =>
  createInfoSheet(
    T['help title'],
    [
      ['camera', 'help camera'],
      ['eye', 'help viewer'],
      ['no-signal', 'help alarm'],
      ['shield', 'help network'],
    ],
    T['aid notice'],
  )

// "Privacy": what is recorded (nothing), what this device stores, where the video goes and what goes
// outside.
const createPrivacySheet = (): Sheet =>
  createInfoSheet(T['privacy title'], [
    ['no-record', 'privacy nothing'],
    ['key', 'privacy device'],
    ['wifi', 'privacy network'],
    ['globe', 'privacy servers'],
  ])

// Home: "Viewer" and "Camera" always, in that order. Without a code, "Camera" creates one without asking
// and "Viewer" opens a sheet that explains how to pair this device and lets the link be pasted, and the
// three steps go above the cards. The footer has two rows: with a code, on top, this device's actions
// ("Add viewer" and "Unpair"); always, below, the information ones ("How it works", "Privacy" and the
// "About" link, which goes to the landing page). The last thing on the screen is the notice that it is an
// aid, so that it is read before using it.
// The accent card is the one to use next: "Viewer" if the device is paired, "Camera" if not.
export function mountSetup(root: HTMLElement, { code, go, firstCamera, firstViewer, forget }: SetupDeps): () => void {
  const mark = h('div', { className: 'mark' })
  mark.setAttribute('aria-hidden', 'true')
  const brand = h(
    'header',
    { className: 'brand' },
    mark,
    // Focused when the screen is shown (main.ts), like the hidden <h1> of the camera and the viewer.
    h('h1', { className: 'brand-title', textContent: T['title'], tabIndex: -1 }),
    h('p', { className: 'brand-tagline', textContent: T['home tagline'] }),
  )
  const viewer = modeCard('setup-viewer', T['viewer button'], T[code ? 'viewer description' : 'viewer description unpaired'], 'eye', !!code)
  const camera = modeCard('setup-camera', T['camera button'], T['camera description'], 'camera', !code)

  camera.onclick = () => {
    if (code) return go('camera')
    const fresh = generateCode()
    persist((store) => saveCode(store, fresh))
    firstCamera(fresh)
  }

  // Without a code, the three steps between the brand and the cards.
  const screen = h('main', { className: 'screen setup' }, brand, ...(code ? [] : [stepsList()]), viewer, camera)
  // The sheets sit next to the screen, not inside it: while open, the whole screen is inert.
  const helpSheet = createHelpSheet()
  const help = h('button', { type: 'button', className: 'link', textContent: T['help link'] })
  help.onclick = () => helpSheet.open()
  const privacySheet = createPrivacySheet()
  const privacy = h('button', { type: 'button', className: 'link', textContent: T['privacy link'] })
  privacy.onclick = () => privacySheet.open()
  // "About" leaves the app: to the landing page, in the app's language.
  const about = h('a', { className: 'link', href: landingFromApp(LANG), textContent: T['about link'] })
  const info = h('div', { className: 'foot-row' }, help, privacy, about)
  const note = h('p', { className: 'setup-note', textContent: T['aid notice'] })
  const sheets: Sheet[] = [helpSheet, privacySheet]

  if (code) viewer.onclick = () => go('viewer')
  else {
    const linkSheet = createLinkSheet((pasted) => {
      persist((store) => saveCode(store, pasted))
      firstViewer(pasted)
    })
    viewer.onclick = () => linkSheet.open()
    sheets.push(linkSheet)
  }

  if (code) {
    const qrSheet = createQrSheet({ url: () => shareUrl(location.href, code) })

    const confirmUnlink = h('button', { type: 'button', className: 'btn btn-danger', textContent: T['unpair confirm button'] })
    const cancelUnlink = h('button', { type: 'button', className: 'btn', textContent: T['cancel'] })
    // What unpairing does: only this device forgets the code; the others keep theirs.
    const unlinkSheet = createSheet({
      title: T['unpair title'],
      content: [
        h('p', { className: 'sheet-text', textContent: T['unpair confirm'] }),
        h('p', { className: 'sheet-text sheet-note', textContent: T['unpair note'] }),
        h('div', { className: 'sheet-actions' }, confirmUnlink, cancelUnlink),
      ],
    })
    cancelUnlink.onclick = () => unlinkSheet.close()
    confirmUnlink.onclick = () => {
      unlinkSheet.close()
      persist(forgetCode)
      forget()
    }

    const share = h('button', { type: 'button', className: 'link' }, icon('plus'), T['qr button'])
    const unlink = h('button', { type: 'button', className: 'link', textContent: T['unpair button'] })
    share.onclick = () => qrSheet.open()
    unlink.onclick = () => unlinkSheet.open()
    screen.append(h('footer', { className: 'setup-foot' }, h('div', { className: 'foot-row' }, share, unlink), info), note)
    sheets.push(qrSheet, unlinkSheet)
  } else screen.append(h('footer', { className: 'setup-foot' }, info), note)

  // Staggered entrance order.
  ;[...screen.children].forEach((child, i) => (child as HTMLElement).style.setProperty('--i', String(i)))
  root.append(screen, ...sheets.map((sheet) => sheet.el))

  return () => {
    // Before removing them: once closed, they release their Escape listener on the document.
    for (const sheet of sheets) sheet.close()
    root.replaceChildren()
  }
}
