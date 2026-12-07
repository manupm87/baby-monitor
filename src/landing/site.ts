// Landing page data that isn't text: addresses. Each one, in a single place.
import type { Lang } from '../texts'

// Where each thing lives, relative to the site root: the landing page for each language and the web
// version ("lite"), which is the app in src/main.ts.
export const PAGE_PATH: Record<Lang, string> = { es: '', en: 'en/' }
export const APP_PATH = 'app/'
// With this in the address, the root doesn't send a paired device to the web version: it is how someone
// coming from the app ("About") or switching language gets back to the landing page.
export const STAY_QUERY = '?info'

// From the web version, the landing page in its language. The root (Spanish) carries STAY_QUERY; the
// English one doesn't need it: only the root redirects.
export const landingFromApp = (lang: Lang): string => `../${PAGE_PATH[lang]}${lang === 'es' ? STAY_QUERY : ''}`

// The site's public address, ending in "/". It goes in the tags that need a full address (canonical,
// alternate languages, share image). The old address (manupm87.github.io/baby-monitor/) redirects here.
export const SITE_URL = 'https://nanababy.cam/'

export const REPO_URL = 'https://github.com/manupm87/baby-monitor'

// Where to write for support and privacy questions: the App Store listing's support and privacy pages
// point here too.
export const CONTACT_EMAIL = 'manugijon@icloud.com'

// The iPhone app's privacy policy, for each language (public/ios/): the App Store listing links to them.
export const IOS_PRIVACY_PATH: Record<Lang, string> = { es: 'ios/privacy.es.html', en: 'ios/privacy.html' }

// The iPhone app's App Store listing. While it is `null`, the page says "In development" and links to the
// repository; with an address, it shows the download button.
export const APP_STORE_URL: string | null = null
