// Iconos de trazo en línea (24×24, trazo 1,8 px, extremos redondos; el tamaño y el trazo los pone el CSS).
// Cada icono es decorativo: el nombre accesible lo lleva el botón o el texto que lo acompaña.

export type IconName =
  | 'eye'
  | 'camera'
  | 'moon'
  | 'back'
  | 'chevron'
  | 'qr'
  | 'flip'
  | 'shield'
  | 'bell-off'
  | 'sun'
  | 'plus'
  | 'no-signal'
  | 'expand'
  | 'collapse'
  | 'no-record'
  | 'key'
  | 'wifi'
  | 'globe'

export type Shape = ['path', string] | ['circle', number, number, number] | ['rect', number, number, number, number, number]

export const SHAPES: Record<IconName, Shape[]> = {
  eye: [
    ['path', 'M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z'],
    ['circle', 12, 12, 3],
  ],
  camera: [
    ['rect', 3, 7, 12, 10, 2.5],
    ['path', 'M15 10.5l6-3v9l-6-3'],
  ],
  moon: [['path', 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z']],
  back: [['path', 'M15 5l-7 7 7 7']],
  chevron: [['path', 'M9 6l6 6-6 6']],
  qr: [['path', 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z']],
  flip: [['path', 'M4 9a8 8 0 0 1 14-3l2 2M20 4v4h-4M20 15a8 8 0 0 1-14 3l-2-2M4 20v-4h4']],
  shield: [
    ['path', 'M12 3l7 3v5.5c0 4.4-3 8-7 9.5-4-1.5-7-5.1-7-9.5V6l7-3z'],
    ['path', 'M9 12l2.2 2.2L15.5 10'],
  ],
  'bell-off': [['path', 'M6 16v-5a6 6 0 0 1 9.5-4.9M18 11v5l1.5 2H8M10 20.5a2 2 0 0 0 4 0M4 4l16 16']],
  sun: [
    ['circle', 12, 12, 4],
    ['path', 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4'],
  ],
  plus: [['path', 'M12 5v14M5 12h14']],
  'no-signal': [
    ['path', 'M3 9a14 14 0 0 1 5-2.8M21 9a14 14 0 0 0-7-3.4M6.5 12.5a9 9 0 0 1 3-1.8M17.5 12.5a9 9 0 0 0-2-1.3M4 4l16 16'],
    ['circle', 12, 17.5, 1],
  ],
  // Cuatro esquinas hacia fuera; y hacia dentro.
  expand: [['path', 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5']],
  collapse: [['path', 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5']],
  // La hoja de privacidad: nada se graba (un círculo tachado), lo que guarda el dispositivo (una llave),
  // la wifi y los servidores de fuera (un globo).
  'no-record': [
    ['circle', 12, 12, 8.5],
    ['path', 'M6 6l12 12'],
  ],
  key: [
    ['circle', 8, 15.5, 4],
    ['path', 'M11 12.5l8.5-8.5M16 7.5l2.5 2.5M13.5 10l2 2'],
  ],
  wifi: [
    ['path', 'M2.5 9.5a14 14 0 0 1 19 0M5.8 13a9.2 9.2 0 0 1 12.4 0M9 16.4a4.6 4.6 0 0 1 6 0'],
    ['circle', 12, 19.5, 0.9],
  ],
  globe: [
    ['circle', 12, 12, 9],
    ['path', 'M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9s1.2-6.4 3.8-9z'],
  ],
}

const NS = 'http://www.w3.org/2000/svg'

function shape(s: Shape): SVGElement {
  const el = document.createElementNS(NS, s[0])
  const set = (name: string, value: string | number) => el.setAttribute(name, String(value))
  if (s[0] === 'path') set('d', s[1])
  else if (s[0] === 'circle') {
    set('cx', s[1])
    set('cy', s[2])
    set('r', s[3])
  } else {
    set('x', s[1])
    set('y', s[2])
    set('width', s[3])
    set('height', s[4])
    set('rx', s[5])
  }
  return el
}

export function icon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('class', `icon icon-${name}`)
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  svg.append(...SHAPES[name].map(shape))
  return svg
}
