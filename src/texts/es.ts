// Textos de la interfaz en español. Las claves son las de la tabla "Textos" del plan; el inglés
// (src/texts/en.ts) tiene exactamente las mismas, y el compilador lo exige.
// Los textos con {marcadores} se completan con fill().
//
// Glosario (todo texto nuevo lo sigue):
// - El aparato que se queda con el bebé: «la cámara» («el dispositivo cámara» si hay que nombrar el aparato).
// - El que mira: «el espectador», «los espectadores».
// - Cualquier aparato: «dispositivo», nunca el nombre de un tipo de aparato (un espectador puede ser un ordenador).
// - Lo que hace la cámara: «emitir», «la emisión», «en directo». Nada se registra: el verbo de registrar
//   vídeo solo aparece para negarlo («no se graba», «nada se graba ni se guarda»).
// - «aplicación», sin abreviar.
// Tú informal y sobrio. Errores y estados, impersonales («No se ha podido…», «No se encuentra…»), nunca en
// primera persona. Las frases completas acaban en punto; títulos, botones, píldoras y descripciones de
// tarjeta, no. Comillas «…»; puntos suspensivos «…».
export const es = {
  'título': 'Monitor de bebé',
  'inicio lema': 'Vídeo y sonido en directo. No se graban ni salen de tu wifi.',
  'botón cámara': 'Cámara',
  'botón ver': 'Espectador',
  'ver descripción': 'Mira y escucha en directo',
  'ver descripción sin vincular': 'Primero, escanea el QR de la cámara',
  'cámara descripción': 'Se queda con el bebé y emite',
  'botón qr': 'Añadir espectador',
  'botón desvincular': 'Desvincular este dispositivo',
  'pasos nombre': 'Cómo empezar',
  'paso 1': 'Deja un dispositivo con el bebé y pulsa «Cámara».',
  'paso 2': 'Con el otro dispositivo, escanea el QR que aparece.',
  'paso 3': 'Los dos en la misma wifi; la cámara, enchufada.',
  'ayuda enlace': '¿Cómo funciona?',
  'ayuda título': 'Cómo funciona',
  'ayuda cámara':
    'La cámara es el dispositivo que se queda con el bebé: enchufado y con esta página abierta. La pantalla se atenúa sola y la emisión continúa; no lo bloquees ni cambies de aplicación.',
  'ayuda ver':
    'Los espectadores ven y escuchan en directo. Para añadir uno, escanea el QR de «Añadir espectador» o envíale el enlace.',
  'ayuda alarma':
    'Si se pierde la señal o el sonido, el espectador se pone en rojo y suena un aviso. Mantén también su página abierta.',
  // Sin "Nada se guarda": el dispositivo sí guarda el código de emparejamiento (ver 'privacidad dispositivo').
  'ayuda red':
    'El vídeo y el sonido no se graban ni se guardan: viajan cifrados, directamente entre tus dispositivos y por tu wifi. Internet solo se usa para que se encuentren.',
  // Antes de usar la aplicación (inicio y espectador antes del toque) y en la hoja de ayuda.
  'aviso apoyo': 'Es un apoyo, no un producto sanitario: no sustituye la supervisión de un adulto.',
  'privacidad enlace': 'Privacidad',
  // Un enlace (no un botón): lleva a la página de presentación, que cuenta también la aplicación para iPhone.
  'acerca enlace': 'Acerca de',
  'privacidad título': 'Privacidad',
  // Cada fila es una promesa pública: comprobada contra el código (src/house.ts, src/viewer/comforts.ts,
  // src/lan-connection.ts, src/link.ts y lo que guarda Trystero 0.27.0 en IndexedDB). Si el código
  // cambia, cambia también esto.
  'privacidad nada': 'El vídeo y el sonido no se graban ni se guardan. Sin cuentas, sin cookies, sin analítica y sin publicidad.',
  'privacidad dispositivo':
    'Este dispositivo solo guarda el código de emparejamiento y el ajuste de brillo. «Desvincular este dispositivo» borra el código.',
  'privacidad red':
    'El vídeo y el sonido viajan cifrados, directamente entre tus dispositivos y por tu wifi. La aplicación rechaza cualquier ruta que salga de la red local.',
  'privacidad servidores':
    'Para que los dispositivos se encuentren, mensajes de emparejamiento cifrados pasan por servidores públicos de terceros. Esos servidores, y el alojamiento de esta página, ven tu dirección IP, como cualquier web. No reciben vídeo ni sonido.',
  'inicio sin vincular':
    'Este dispositivo aún no está vinculado. Pulsa «Cámara» en el dispositivo que se queda con el bebé y escanea su código QR con este.',
  'vincular título': 'Vincular este dispositivo',
  'vincular pegar': '¿Has recibido el enlace? Pégalo aquí',
  'vincular botón': 'Vincular',
  'vincular no vale': 'El enlace no es válido. Cópialo de nuevo desde «Añadir espectador».',
  volver: 'Volver',
  cancelar: 'Cancelar',
  cerrar: 'Cerrar',
  'desvincular título': '¿Desvincular este dispositivo?',
  'desvincular confirmar':
    'Este dispositivo olvidará el emparejamiento. Los demás dispositivos siguen vinculados entre sí.',
  'desvincular nota':
    'Para volver a ver, escanea de nuevo el QR de la cámara. Si pulsas «Cámara», se creará un emparejamiento nuevo y habrá que volver a añadir los espectadores.',
  'desvincular botón': 'Desvincular',
  // Solo el texto tenue de la pantalla atenuada; despierta, son dos píldoras ("Emitiendo" y "Espectadores: {n}").
  'cámara estado': 'Emitiendo · Espectadores: {n}',
  'cámara iniciando': 'Iniciando la cámara…',
  'cámara emitiendo': 'Emitiendo',
  'cámara viendo': 'Espectadores: {n}',
  'cámara parada': 'Detenida',
  'cámara duplicada': 'Ya hay otra cámara emitiendo con el mismo QR.',
  'botón cambiar cámara': 'Cambiar cámara',
  'acción girar': 'Girar',
  'acción noche': 'Noche',
  'acción añadir': 'Añadir',
  'cámara atenuado': 'La pantalla se atenúa sola a los 10 s; la emisión continúa.',
  'detalles técnicos': 'Detalles técnicos',
  'qr título': 'Añadir espectador',
  'qr copiar': 'Copiar enlace',
  'qr copiado': 'Enlace copiado',
  'qr enlace': 'Enlace para el espectador',
  'qr copiar a mano': 'No se ha podido copiar. Mantén pulsado el enlace y cópialo.',
  'qr aviso': 'Quien tenga este enlace y esté en tu wifi podrá ver y oír la emisión.',
  'qr escanear': 'Escanéalo con la cámara del otro dispositivo.',
  'sin wake lock': 'Este navegador no puede mantener la pantalla encendida. Desactiva el bloqueo automático en Ajustes.',
  'ver inicio': 'Toca para ver',
  'ver inicio ayuda': 'El navegador necesita un toque para activar el sonido.',
  // Antes del primer toque, en lugar de 'ver inicio ayuda' (con 'aviso apoyo', tres líneas no caben).
  'ver inicio aviso': 'Un toque activa el sonido y la alarma si se pierde la señal.',
  'ver buscando': 'Buscando la cámara…',
  'ver directo': 'En directo',
  'ver sin señal': 'Sin señal',
  'ver pantalla completa': 'Pantalla completa',
  'ver salir pantalla completa': 'Salir de pantalla completa',
  'alarma silenciada': 'Alarma silenciada',
  'motivo sin-latido': 'La cámara no responde',
  'motivo camara-parada': 'La cámara ha dejado de emitir',
  'motivo camara-salio': 'La cámara se ha desconectado',
  'motivo sonido-parado': 'El sonido se ha detenido en este dispositivo',
  'ver sin sonido': 'Sin sonido en este dispositivo · reintentando…',
  'botón alarma': 'Silenciar alarma',
  'búsqueda larga':
    'No se encuentra la cámara. Comprueba que el dispositivo cámara está encendido y con esta página abierta, que hay conexión a internet y que ambos dispositivos están en la misma wifi (las redes de invitados no son compatibles).',
  NotAllowedError: 'Permiso de cámara o micrófono denegado. Actívalo en Ajustes > Safari > Cámara y Micrófono y recarga la página.',
  NotFoundError: 'No se ha encontrado cámara o micrófono en este dispositivo.',
  NotReadableError: 'Otra aplicación está usando la cámara. Ciérrala y recarga la página.',
  'otro error de captura': 'No se ha podido iniciar la cámara: {name}',
  'peer-connect-failed':
    'No se ha podido conectar directamente con el otro dispositivo. Comprueba que ambos están en la misma wifi; las redes de invitados no son compatibles.',
  'relay-failed': 'No se ha podido contactar con el servicio de emparejamiento. Comprueba la conexión a internet.',
  'decrypt-failed': 'El emparejamiento no coincide. Vuelve a escanear el QR.',
  'otro error de conexión': 'Error de conexión. Comprueba la wifi e inténtalo de nuevo.',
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
  'noche no admitido': 'La cámara no admite el modo noche.',
  'noche no admitido cámara': 'Este dispositivo no admite el modo noche.',
  'controles cámara': 'Controles de cámara: {lista}',
  'controles ninguno': 'ninguno',
  // La línea "Captura: …" de "Detalles técnicos" (src/camera/capturediag.ts): salida técnica, a trozos.
  'diag captura': 'Captura: t={t} s',
  'diag vista previa en pausa': 'vista previa en pausa ({n})',
  'diag vista previa reproduciendo': 'vista previa reproduciendo ({n})',
  'diag pista vídeo': 'vídeo',
  'diag pista audio': 'audio',
  'diag sin pista': 'sin {pista}',
  'diag silenciada': 'silenciada',
  'diag desactivada': 'desactivada',
  'diag vigilante ok': 'vigilante OK',
  'diag vigilante parado': 'vigilante PARADO',
  'diag reinicios': 'reinicios {n}',
  'diag último': 'último: {motivo}',
  'diag error': 'error {nombre}',
  'diag segundo plano': 'en segundo plano',
  'reinicio falta una pista': 'falta una pista',
  'reinicio pista terminada': 'pista terminada',
  'reinicio pista silenciada': 'pista silenciada',
  'reinicio sin avance de imagen': 'sin avance de imagen',
} as const satisfies Record<string, string>
// Las claves: las del español; el inglés tiene que tener exactamente estas.
export type TextKey = keyof typeof es
