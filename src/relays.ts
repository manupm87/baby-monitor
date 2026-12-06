// Public Nostr relays through which the devices find each other (the primary pairing route).
// All of them are used at once: with its own list (`relayConfig.urls`), Trystero doesn't pick a few.
// As long as one works for both devices, they find each other; the rest are headroom.
//
// Why these five: they are the ones Trystero 0.27.0 picked from its list for our earlier APP_ID
// ('bm-casa-v2'), and they all pass the check today (npm run relays:check). Five is Trystero's default:
// it survives four going down at once, with one connection open per relay on the camera all night; more
// isn't needed. Of the library's 30, 5 no longer worked three weeks after it was released: at that rate,
// all five going down between two weekly checks is very unlikely.
//
// To renew it: npm run relays:check -- --all, and pick from the ones that come out healthy.
export const RELAYS: readonly string[] = [
  'wss://relay.primal.net',
  'wss://relay.nostr.com',
  'wss://relay.guggero.org',
  'wss://nostr.hifish.org',
  'wss://nostr.liberty.fans',
]

// Below this number of healthy relays, the check fails: there are still others to pair through, but
// it is time to publish a new list, before running out.
export const MIN_HEALTHY = 3

// Public WebTorrent trackers for the fallback route (src/link.ts): only used if the camera doesn't show
// up over Nostr. They are the three Trystero 0.27.0 uses by default; the other two on its list didn't
// pair in today's check. A broken fallback doesn't prevent pairing over Nostr: the check shows them,
// but doesn't fail because of them.

export const TRACKERS: readonly string[] = [
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.webtorrent.dev',
  'wss://open.ftorrent.com',
]
