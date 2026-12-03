// Relés Nostr públicos con los que los dispositivos se encuentran (la vía principal de emparejamiento).
// Se usan todos a la vez: Trystero, con una lista propia (`relayConfig.urls`), no elige unos pocos.
// Con que uno funcione para los dos dispositivos, se encuentran; los demás son margen.
//
// Por qué estos cinco: son los mismos que Trystero 0.27.0 elegía para nuestro APP_ID ('bm-casa-v2')
// de entre su lista (así una página antigua en caché sigue encontrando a una nueva), y todos pasan hoy
// la comprobación (npm run relays:check). Cinco es lo que Trystero usa por defecto: aguanta que caigan
// cuatro a la vez, con una conexión abierta por relé en la cámara toda la noche; más no hace falta.
// De los 30 de la librería, 5 ya no servían tres semanas después de publicarse: con esa tasa, que caigan
// los cinco entre dos comprobaciones semanales es muy improbable.
//
// Para renovarla: npm run relays:check -- --todos, y elegir de los que salgan sanos.
export const RELAYS: readonly string[] = [
  'wss://relay.primal.net',
  'wss://relay.nostr.com',
  'wss://relay.guggero.org',
  'wss://nostr.hifish.org',
  'wss://nostr.liberty.fans',
]

// Por debajo de este número de relés sanos, la comprobación falla: aún quedan otros para emparejar,
// pero ya es hora de publicar una lista nueva, antes de quedarse sin ninguno.
export const MIN_HEALTHY = 3
