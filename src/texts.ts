// Textos de la interfaz, con las claves de la tabla "Textos" del plan.
// Los textos con {marcadores} se completan con fill().
export const T = {
  'título': 'Monitor de bebé',
  'inicio lema': 'El vídeo y el sonido no salen de tu wifi.',
  'botón cámara': 'Cámara',
  'botón ver': 'Ver',
  'ver descripción': 'Mira y escucha desde este móvil',
  'ver descripción sin vincular': 'Antes, escanea el QR del móvil cámara',
  'cámara descripción': 'Este móvil se queda con el bebé',
  'botón qr': 'Añadir otro móvil',
  'botón desvincular': 'Desvincular',
  'pasos nombre': 'Cómo empezar',
  'paso 1': 'Deja un móvil con el bebé y pulsa «Cámara».',
  'paso 2': 'Con el otro móvil, escanea el QR que aparece.',
  'paso 3': 'Los dos en la misma wifi; el de la cámara, enchufado.',
  'ayuda enlace': '¿Cómo funciona?',
  'ayuda título': 'Cómo funciona',
  'ayuda cámara':
    'El móvil cámara se queda con el bebé, enchufado y con esta página abierta. La pantalla se oscurece sola y sigue grabando: no lo bloquees ni cambies de app.',
  'ayuda ver':
    'Los demás móviles miran y escuchan en «Ver». Para añadir uno, escanea el QR de «Añadir otro móvil» o envíale el enlace.',
  'ayuda alarma':
    'Si se pierde la señal o el sonido, el móvil que mira se pone en rojo y suena un timbre. Déjalo también con la página abierta.',
  'ayuda red':
    'El vídeo y el sonido van directos de un móvil a otro por tu wifi; internet solo se usa para que se encuentren. Las redes de invitados no sirven.',
  'ayuda aviso': 'Es un apoyo: no sustituye a estar pendiente del bebé.',
  'inicio sin vincular':
    'Este móvil aún no está vinculado. Pulsa «Cámara» en el móvil que va a grabar y escanea su código QR con este.',
  'vincular título': 'Vincula este dispositivo',
  'vincular pegar': '¿Te han enviado el enlace? Pégalo aquí',
  'vincular botón': 'Vincular',
  'vincular no vale': 'Ese enlace no vale. Cópialo otra vez desde «Añadir otro móvil».',
  volver: 'Volver',
  cancelar: 'Cancelar',
  cerrar: 'Cerrar',
  'desvincular título': '¿Desvincular este dispositivo?',
  'desvincular confirmar': 'Tendrás que volver a escanear el QR.',
  // Solo el texto tenue de la pantalla atenuada; despierta, son dos píldoras ("Grabando" y "{n} viendo").
  'cámara estado': 'Grabando · {n} viendo',
  'cámara iniciando': 'Abriendo la cámara…',
  'cámara grabando': 'Grabando',
  'cámara viendo': '{n} viendo',
  'cámara parada': 'Parada',
  'cámara duplicada': 'Ya hay otra cámara emitiendo con el mismo QR',
  'botón cambiar cámara': 'Cambiar cámara',
  'acción girar': 'Girar',
  'acción noche': 'Noche',
  'acción añadir': 'Añadir',
  'cámara atenuado': 'La pantalla se oscurece sola a los 10 s y sigue grabando.',
  'detalles técnicos': 'Detalles técnicos',
  'qr título': 'Añade otro móvil',
  'qr copiar': 'Copiar enlace',
  'qr copiado': 'Enlace copiado',
  'qr enlace': 'Enlace para ver',
  'qr copiar a mano': 'No he podido copiarlo. Mantén pulsado el enlace y cópialo.',
  'qr aviso': 'Con el enlace, cualquiera que esté en tu wifi puede ver y oír.',
  'qr escanear': 'Escanéalo con la cámara del otro móvil.',
  'sin wake lock': 'Este navegador no puede mantener la pantalla encendida. Desactiva el bloqueo automático en Ajustes.',
  'ver inicio': 'Toca para ver',
  'ver inicio ayuda': 'Hace falta un toque para que suene.',
  'ver inicio aviso': 'Si se pierde la señal, este móvil suena y se pone en rojo.',
  'ver buscando': 'Buscando la cámara…',
  'ver directo': 'En directo',
  'ver sin señal': 'Sin señal',
  'ver pantalla completa': 'Pantalla completa',
  'ver salir pantalla completa': 'Salir de pantalla completa',
  'alarma silenciada': 'Alarma silenciada',
  'motivo sin-latido': 'La cámara no responde',
  'motivo camara-parada': 'La cámara ha dejado de grabar',
  'motivo camara-salio': 'La cámara se ha desconectado',
  'motivo sonido-parado': 'El sonido se ha parado en este móvil',
  'ver sin sonido': 'Sin sonido en este móvil · reintentando…',
  'botón alarma': 'Silenciar alarma',
  'búsqueda larga':
    'No encuentro la cámara. Comprueba que el móvil cámara está encendido con la web abierta, que hay internet y que los dos estáis en la misma wifi (las redes de invitados no sirven).',
  NotAllowedError: 'Permiso de cámara o micro denegado. Actívalo en Ajustes > Safari > Cámara y Micrófono y recarga.',
  NotFoundError: 'No encuentro cámara o micrófono en este dispositivo.',
  NotReadableError: 'Otra app está usando la cámara. Ciérrala y recarga.',
  'otro error de captura': 'No puedo abrir la cámara: {name}',
  'peer-connect-failed':
    'No puedo conectar directamente con el otro dispositivo. ¿Estáis en la misma wifi? Las redes de invitados no sirven.',
  'relay-failed': 'Sin conexión con los relés. Comprueba internet.',
  'decrypt-failed': 'El emparejamiento no coincide. Vuelve a escanear el QR.',
  'otro error de conexión': 'Error de conexión. Comprueba la wifi y vuelve a intentarlo.',
  'diag lan': 'Ruta: {local} → {remote} · solo red local',
  'diag no lan': 'Ruta: {local} → {remote} · ¡NO es solo red local!',
  'diag sin comprobar': 'Ruta: {local} → {remote} · sin comprobar',
  'red local': 'Solo red local',
  'red fuera': 'Fuera de la red local',
  'red sin comprobar': 'Red sin comprobar',
  sonido: 'Sonido',
  'nivel de ruido': 'Nivel de ruido',
  brillo: 'Brillo',
  'botón noche': 'Modo noche',
  'noche activado': 'Modo noche: activado',
  'noche desactivado': 'Modo noche: desactivado',
  'noche no admitido': 'Este móvil cámara no admite el modo noche.',
  'noche no admitido cámara': 'Este móvil no admite el modo noche.',
  'controles cámara': 'Controles de cámara: {lista}',
  'controles ninguno': 'ninguno',
} as const satisfies Record<string, string>

export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match))
}

const LINK_ERRORS: Partial<Record<string, string>> = {
  'peer-connect-failed': T['peer-connect-failed'],
  'relay-failed': T['relay-failed'],
  'decrypt-failed': T['decrypt-failed'],
}

// Texto para un código de error del enlace (p. ej. 'relay-failed'); uno genérico si no está en la tabla.
export function errorText(code: string): string {
  // Solo claves propias: un código como 'constructor' no debe encontrar lo heredado de Object.
  return (Object.hasOwn(LINK_ERRORS, code) ? LINK_ERRORS[code] : undefined) ?? T['otro error de conexión']
}
