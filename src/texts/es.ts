// UI text in Spanish. Same keys as the English base (src/texts/en.ts): a missing or extra key doesn't
// compile. Texts with {placeholders} are filled in with fill().
//
// Spanish style guide (every new Spanish text follows it):
// Glossary:
// - The device that stays with the baby: «la cámara» («el dispositivo cámara» when the device itself has to
//   be named).
// - The one that watches: «el espectador», «los espectadores».
// - Any device: «dispositivo», never the name of a kind of device (a viewer can be a computer).
// - What the camera does: «emitir», «la emisión», «en directo». Nothing is recorded: the verb for recording
//   video only appears in the negative («no se graba», «nada se graba ni se guarda»).
// - «aplicación», never abbreviated.
// Informal, sober «tú». Errors and states impersonal («No se ha podido…», «No se encuentra…»), never in the
// first person. Full sentences end with a full stop; titles, buttons, pills and card descriptions don't.
// Quotes «…»; ellipsis «…».
import type { TextKey } from './en'

export const es: Record<TextKey, string> = {
  'title': 'Nana',
  'home tagline': 'Vídeo y sonido en directo. No se graban ni salen de tu wifi.',
  'camera button': 'Cámara',
  'viewer button': 'Espectador',
  'viewer description': 'Mira y escucha en directo',
  'viewer description unpaired': 'Primero, escanea el QR de la cámara',
  'camera description': 'Se queda con el bebé y emite',
  'qr button': 'Añadir espectador',
  'unpair button': 'Desvincular este dispositivo',
  'steps name': 'Cómo empezar',
  'step 1': 'Deja un dispositivo con el bebé y pulsa «Cámara».',
  'step 2': 'Con el otro dispositivo, escanea el QR que aparece.',
  'step 3': 'Los dos en la misma wifi; la cámara, enchufada.',
  'help link': '¿Cómo funciona?',
  'help title': 'Cómo funciona',
  'help camera':
    'La cámara es el dispositivo que se queda con el bebé: enchufado y con esta página abierta. La pantalla se atenúa sola y la emisión continúa; no lo bloquees ni cambies de aplicación.',
  'help viewer':
    'Los espectadores ven y escuchan en directo. Para añadir uno, escanea el QR de «Añadir espectador» o envíale el enlace.',
  'help alarm':
    'Si se pierde la señal o el sonido, el espectador se pone en rojo y suena un aviso. Mantén también su página abierta.',
  'help network':
    'El vídeo y el sonido no se graban ni se guardan: viajan cifrados, directamente entre tus dispositivos y por tu wifi. Internet solo se usa para que se encuentren.',
  'aid notice': 'Es un apoyo, no un producto sanitario: no sustituye la supervisión de un adulto.',
  'privacy link': 'Privacidad',
  'about link': 'Acerca de',
  'privacy title': 'Privacidad',
  'privacy nothing': 'El vídeo y el sonido no se graban ni se guardan. Sin cuentas, sin cookies, sin analítica y sin publicidad.',
  'privacy device':
    'Este dispositivo solo guarda el código de emparejamiento y el ajuste de brillo. «Desvincular este dispositivo» borra el código.',
  'privacy network':
    'El vídeo y el sonido viajan cifrados, directamente entre tus dispositivos y por tu wifi. La aplicación rechaza cualquier ruta que salga de la red local.',
  'privacy servers':
    'Para que los dispositivos se encuentren, mensajes de emparejamiento cifrados pasan por servidores públicos de terceros. Esos servidores, y el alojamiento de esta página, ven tu dirección IP, como cualquier web. No reciben vídeo ni sonido.',
  'home unpaired':
    'Este dispositivo aún no está vinculado. Pulsa «Cámara» en el dispositivo que se queda con el bebé y escanea su código QR con este.',
  'pair title': 'Vincular este dispositivo',
  'pair paste': '¿Has recibido el enlace? Pégalo aquí',
  'pair button': 'Vincular',
  'pair invalid': 'El enlace no es válido. Cópialo de nuevo desde «Añadir espectador».',
  'back': 'Volver',
  'cancel': 'Cancelar',
  'close': 'Cerrar',
  'unpair title': '¿Desvincular este dispositivo?',
  'unpair confirm':
    'Este dispositivo olvidará el emparejamiento. Los demás dispositivos siguen vinculados entre sí.',
  'unpair note':
    'Para volver a ver, escanea de nuevo el QR de la cámara. Si pulsas «Cámara», se creará un emparejamiento nuevo y habrá que volver a añadir los espectadores.',
  'unpair confirm button': 'Desvincular',
  'camera status': 'Emitiendo · Espectadores: {n}',
  'camera starting': 'Iniciando la cámara…',
  'camera streaming': 'Emitiendo',
  'camera viewers': 'Espectadores: {n}',
  'camera stopped': 'Detenida',
  'camera duplicate': 'Ya hay otra cámara emitiendo con el mismo QR.',
  'switch camera button': 'Cambiar cámara',
  'action flip': 'Girar',
  'action night': 'Noche',
  'action add': 'Añadir',
  'camera dimmed': 'La pantalla se atenúa sola a los 10 s; la emisión continúa.',
  'technical details': 'Detalles técnicos',
  'qr title': 'Añadir espectador',
  'qr copy': 'Copiar enlace',
  'qr copied': 'Enlace copiado',
  'qr link': 'Enlace para el espectador',
  'qr copy manually': 'No se ha podido copiar. Mantén pulsado el enlace y cópialo.',
  'qr warning': 'Quien tenga este enlace y esté en tu wifi podrá ver y oír la emisión.',
  'qr scan': 'Escanéalo con la cámara del otro dispositivo.',
  'no wake lock': 'Este navegador no puede mantener la pantalla encendida. Desactiva el bloqueo automático en Ajustes.',
  'viewer start': 'Toca para ver',
  'viewer start help': 'El navegador necesita un toque para activar el sonido.',
  'viewer start notice': 'Un toque activa el sonido y la alarma si se pierde la señal.',
  'viewer searching': 'Buscando la cámara…',
  'viewer live': 'En directo',
  'viewer no signal': 'Sin señal',
  'viewer full screen': 'Pantalla completa',
  'viewer exit full screen': 'Salir de pantalla completa',
  'alarm silenced': 'Alarma silenciada',
  'reason no-beat': 'La cámara no responde',
  'reason camera-stopped': 'La cámara ha dejado de emitir',
  'reason camera-left': 'La cámara se ha desconectado',
  'reason sound-stopped': 'El sonido se ha detenido en este dispositivo',
  'viewer no sound': 'Sin sonido en este dispositivo · reintentando…',
  'alarm button': 'Silenciar alarma',
  'long search':
    'No se encuentra la cámara. Comprueba que el dispositivo cámara está encendido y con esta página abierta, que hay conexión a internet y que ambos dispositivos están en la misma wifi (las redes de invitados no son compatibles).',
  NotAllowedError: 'Permiso de cámara o micrófono denegado. Actívalo en Ajustes > Safari > Cámara y Micrófono y recarga la página.',
  NotFoundError: 'No se ha encontrado cámara o micrófono en este dispositivo. Usa otro dispositivo como cámara.',
  NotReadableError: 'Otra aplicación está usando la cámara. Ciérrala y vuelve a intentarlo.',
  NotSupportedError: 'Este navegador no puede usar la cámara. Abre la página en Safari o Chrome.',
  OverconstrainedError: 'La cámara de este dispositivo no puede iniciarse con los ajustes que necesita. Vuelve a intentarlo o usa otro dispositivo.',
  SecurityError: 'La cámara está bloqueada en esta página. Ábrela directamente en Safari o Chrome, no dentro de otra aplicación.',
  AbortError: 'Algo ha interrumpido la cámara mientras se iniciaba. Vuelve a intentarlo.',
  'other capture error': 'No se ha podido iniciar la cámara. Vuelve a intentarlo o recarga la página.',
  'try again': 'Reintentar',
  'peer-connect-failed':
    'No se ha podido conectar directamente con el otro dispositivo. Comprueba que ambos están en la misma wifi; las redes de invitados no son compatibles.',
  'relay-failed': 'No se ha podido contactar con el servicio de emparejamiento. Comprueba la conexión a internet.',
  'decrypt-failed': 'El emparejamiento no coincide. Vuelve a escanear el QR.',
  'other connection error': 'Error de conexión. Comprueba la wifi e inténtalo de nuevo.',
  'diag lan': 'Ruta: {local} → {remote} · solo red local',
  'diag no lan': 'Ruta: {local} → {remote} · ¡NO es solo red local!',
  'diag unverified': 'Ruta: {local} → {remote} · sin comprobar',
  'network local': 'Solo red local',
  'network outside': 'Fuera de la red local',
  'network unverified': 'Red sin comprobar',
  'sound': 'Sonido',
  'noise level': 'Nivel de ruido',
  'brightness': 'Brillo',
  'night button': 'Modo noche',
  'night on': 'Modo noche: activado',
  'night off': 'Modo noche: desactivado',
  'night unsupported': 'La cámara no admite el modo noche.',
  'night unsupported camera': 'Este dispositivo no admite el modo noche.',
  'camera controls': 'Controles de cámara: {list}',
  'controls none': 'ninguno',
  'diag capture': 'Captura: t={t} s',
  'diag preview paused': 'vista previa en pausa ({n})',
  'diag preview playing': 'vista previa reproduciendo ({n})',
  'diag track video': 'vídeo',
  'diag track audio': 'audio',
  'diag no track': 'sin {track}',
  'diag muted': 'silenciada',
  'diag disabled': 'desactivada',
  'diag watchdog ok': 'vigilante OK',
  'diag watchdog stopped': 'vigilante PARADO',
  'diag restarts': 'reinicios {n}',
  'diag last': 'último: {reason}',
  'diag error': 'error {name}',
  'diag capture error': 'Error de captura: {name}',
  'diag background': 'en segundo plano',
  'restart missing track': 'falta una pista',
  'restart track ended': 'pista terminada',
  'restart track muted': 'pista silenciada',
  'restart no new frames': 'sin avance de imagen',
}
