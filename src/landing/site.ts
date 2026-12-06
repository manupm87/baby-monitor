// Datos de la página de presentación que no son texto: direcciones. Cada una, en un solo sitio.
import type { Lang } from '../texts'

// Dónde vive cada cosa, relativo a la raíz de la web: la página de presentación de cada idioma y la versión
// web ("lite"), que es la aplicación de src/main.ts.
export const PAGE_PATH: Record<Lang, string> = { es: '', en: 'en/' }
export const APP_PATH = 'app/'
// Con esto en la dirección, la raíz no lleva a la versión web a un dispositivo vinculado: es como vuelve a la
// página de presentación quien viene de la aplicación ("Acerca de") o cambia de idioma.
export const STAY_QUERY = '?info'

// Desde la versión web, la página de presentación en su idioma. La raíz (español) lleva STAY_QUERY; la
// inglesa no lo necesita: solo la raíz redirige.
export const landingFromApp = (lang: Lang): string => `../${PAGE_PATH[lang]}${lang === 'es' ? STAY_QUERY : ''}`

// Dirección pública de la web, acabada en "/". Va en las etiquetas que piden una dirección completa
// (canónica, idiomas alternativos, imagen para compartir). Cambia el día que haya dominio propio.
export const SITE_URL = 'https://manupm87.github.io/baby-monitor/'

export const REPO_URL = 'https://github.com/manupm87/baby-monitor'

// La ficha de la aplicación para iPhone en el App Store. Mientras sea `null`, la página dice "En desarrollo"
// y enlaza al repositorio; con una dirección, enseña el botón de descarga.
export const APP_STORE_URL: string | null = null
