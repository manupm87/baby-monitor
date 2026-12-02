// Piezas comunes de las pantallas: cada pantalla se monta en `root` y devuelve su `unmount()`.

export type ScreenName = 'setup' | 'camera' | 'viewer'
export type ScreenDeps = { code: string; go(to: ScreenName): void }
export type Screen = (root: HTMLElement, deps: ScreenDeps) => () => void
// `firstRun`: el código se acaba de crear en este dispositivo al pulsar "Cámara"; la cámara abre el QR sola.
export type CameraDeps = ScreenDeps & { firstRun: boolean }
// `firstCamera`: estrena un código recién creado (y ya guardado, si se pudo) y abre la cámara.
// `firstViewer`: estrena un código pegado a mano (y ya guardado, si se pudo) y abre el espectador.
// `forget`: el código ya se ha borrado del almacenamiento; se olvida también el de memoria.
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
