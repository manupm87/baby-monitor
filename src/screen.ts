// Shared screen pieces: each screen mounts on `root` and returns its `unmount()`.

export type ScreenName = 'setup' | 'camera' | 'viewer'
export type ScreenDeps = { code: string; go(to: ScreenName): void }
export type Screen = (root: HTMLElement, deps: ScreenDeps) => () => void
// `firstRun`: the code was just created on this device by tapping "Camera"; the camera opens the QR by itself.
export type CameraDeps = ScreenDeps & { firstRun: boolean }
// `firstCamera`: starts using a freshly created code (already stored, if possible) and opens the camera.
// `firstViewer`: starts using a code pasted by hand (already stored, if possible) and opens the viewer.
// `forget`: the code has already been deleted from storage; the in-memory one is forgotten too.

export type SetupDeps = Omit<ScreenDeps, 'code'> & {
  code: string | null
  firstCamera(code: string): void
  firstViewer(code: string): void
  forget(): void
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = Object.assign(document.createElement(tag), props)
  el.append(...children)
  return el
}

// Sets the text only if it changes: a live region (role="status" or "alert") announces every change, and
// the screens repaint every second with the same text.
export function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text
}

// The screen's <h1>, out of sight: it names the screen for a screen reader (the video already says it to
// the eye). main.ts focuses each screen's <h1> when the screen is shown; on home it is the visible title.
export function screenHeading(text: string): HTMLHeadingElement {
  return h('h1', { className: 'visually-hidden', textContent: text, tabIndex: -1 })
}
