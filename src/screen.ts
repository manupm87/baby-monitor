// Piezas comunes de las pantallas: cada pantalla se monta en `root` y devuelve su `unmount()`.

export type ScreenName = 'setup' | 'camera' | 'viewer'
export type ScreenDeps = { code: string; go(to: ScreenName): void }
export type Screen = (root: HTMLElement, deps: ScreenDeps) => () => void
export type SetupDeps = Omit<ScreenDeps, 'code'> & { code: string | null; setCode(code: string | null): void }

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = Object.assign(document.createElement(tag), props)
  el.append(...children)
  return el
}
