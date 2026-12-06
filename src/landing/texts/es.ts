// Textos de la página de presentación en español. El inglés (./en.ts) tiene exactamente las mismas claves,
// y el compilador lo exige. Sigue el glosario de src/texts/es.ts («cámara», «espectador», «dispositivo»,
// «emitir», «aplicación» sin abreviar, tú informal y sobrio, comillas «…»). Los rótulos que también salen en
// la aplicación web («Cámara», «En directo», «Solo red local»…) no se repiten aquí: se toman de src/texts.
//
// Cada frase sobre la versión web es una promesa pública, comprobada contra el README y el código; si
// cambian, cambia también esto. De la aplicación para iPhone solo se dice lo que está decidido en su diseño
// (docs/superpowers/specs/2026-12-04-apps-nativas-design.md, en la rama `construccion`), como intención y
// no como hecho: aún no está publicada.
export const es = {
  'meta título': 'Monitor de bebé: vídeo y sonido en directo, solo por tu wifi',
  'meta descripción':
    'Usa los dispositivos que ya tienes como monitor de bebé. Vídeo y sonido en directo y cifrados, que no se graban ni salen de tu wifi. Sin cuentas y sin instalar nada.',

  'nav nombre': 'Secciones',
  'nav cómo': 'Cómo funciona',
  'nav privacidad': 'Privacidad',
  'nav versiones': 'Aplicación para iPhone',
  'nav abrir': 'Abrir la versión web',
  'otro idioma': 'English',
  'otro idioma aviso': 'This page is available in English.',
  'otro idioma ir': 'Read in English',

  'portada antetítulo': 'Privado · Local · Sin cuentas',
  'portada título': 'El monitor de bebé que no sale de tu wifi',
  'portada texto':
    'Deja un dispositivo con el bebé y míralo y escúchalo en directo desde otro. El vídeo y el sonido viajan cifrados, directamente entre tus dispositivos: no se graban ni pasan por ningún servidor.',
  'portada usar': 'Usar la versión web',
  'portada aplicación': 'Aplicación para iPhone',
  'portada nota': 'Gratis, sin instalar nada y sin cuentas.',
  'portada imagen': 'Ilustración: un espectador en directo y, detrás, la cámara emitiendo.',

  'pasos título': 'Tres pasos y ya está',
  'pasos texto': 'Con dos dispositivos en la misma wifi. No hay nada que instalar ni nada que registrar.',
  'paso 1 título': 'Deja un dispositivo con el bebé',
  'paso 1 texto':
    'Abre la versión web, pulsa «Cámara» y permite la cámara y el micrófono. Déjalo enchufado: la pantalla se atenúa sola y la emisión continúa.',
  'paso 2 título': 'Escanea el QR con el otro',
  'paso 2 texto':
    'La cámara enseña un código QR. Escanéalo con el dispositivo desde el que vas a mirar, o envíale el enlace. Solo hace falta la primera vez.',
  'paso 3 título': 'Mira y escucha en directo',
  'paso 3 texto': 'Las siguientes veces basta con abrir la página y pulsar «Espectador».',
  // La animación del emparejamiento: su descripción (para quien no la ve) y el rótulo del paso por internet.
  'flujo imagen':
    'Animación: la cámara empieza a emitir y enseña un código QR; el otro dispositivo lo escanea; los dos se encuentran por internet con mensajes cifrados; después, el vídeo y el sonido van directos de uno a otro por la wifi.',
  'flujo internet': 'Solo para encontrarse',

  'funciones título': 'Pensado para la noche',
  'funciones texto': 'Lo justo para estar tranquilo en la otra habitación, y nada más.',
  'función alarma título': 'Avisa si se pierde la señal',
  'función alarma texto':
    'Si la cámara deja de responder, deja de emitir o el sonido se para, el espectador se pone en rojo y suena una alarma.',
  'función sonido título': 'El ruido, de un vistazo',
  'función sonido texto':
    'Unas barras enseñan el sonido de los últimos 12 segundos, y un halo ámbar alrededor del vídeo se enciende con el ruido.',
  'función noche título': 'Modo noche',
  'función noche texto':
    'Pide a la cámara más luz en cada fotograma y aclara la imagen. Es experimental y no es visión nocturna: a oscuras del todo no se ve nada.',
  'función red título': 'Sabes por dónde va',
  'función red texto':
    'Sobre el vídeo, una píldora dice «Solo red local» cuando la emisión va únicamente por tu wifi. Si una ruta sale de ella, se cierra.',
  'función espectadores título': 'Más de un espectador',
  'función espectadores texto':
    'Añade espectadores con el mismo QR. También desde un ordenador: copia el enlace y ábrelo en su navegador.',
  'función cámara título': 'La cámara se cuida sola',
  'función cámara texto':
    'Mantiene la pantalla encendida y atenuada, y vuelve a abrir la cámara si deja de emitir.',

  'privacidad título': 'Lo que pasa en tu wifi se queda en tu wifi',
  'privacidad texto': 'No depende de una promesa: es cómo está hecho, y se puede comprobar.',
  'privacidad nada título': 'Nada se graba',
  'privacidad nada texto':
    'El vídeo y el sonido no se graban ni se guardan. Sin cuentas, sin cookies, sin analítica y sin publicidad.',
  'privacidad directo título': 'Directo entre tus dispositivos',
  'privacidad directo texto':
    'El vídeo y el sonido viajan cifrados, de un dispositivo a otro y por tu wifi. Se rechaza cualquier ruta que salga de la red local.',
  'privacidad internet título': 'Internet, solo para encontrarse',
  'privacidad internet texto':
    'En la versión web, para que los dispositivos se encuentren, unos pocos mensajes de emparejamiento cifrados pasan por servidores públicos de terceros. Esos servidores, y el alojamiento de esta página, ven tu dirección IP, como cualquier web. No reciben vídeo ni sonido.',
  'privacidad código título': 'El código es público',
  'privacidad código texto': 'Cualquiera puede leerlo y comprobar lo que hace.',
  'privacidad código enlace': 'Ver el código en GitHub',

  'versiones título': 'Web hoy, aplicaciones en camino',
  'versiones texto':
    'La versión web es la que puedes usar hoy. La aplicación para iPhone está en desarrollo, para llegar a donde un navegador no puede; la de Android vendrá después.',
  'web nombre': 'Versión web',
  'web etiqueta': 'Lite · Disponible',
  'web texto': 'Funciona en el navegador, sin instalar nada.',
  'web punto 1': 'Cámara y espectador en Safari, con iOS 16.4 o posterior; el espectador, también en el navegador de un ordenador.',
  'web punto 2': 'Internet solo para conectar; después, el vídeo y el sonido siguen por tu wifi.',
  'web punto 3': 'En la cámara, la página abierta y en primer plano.',
  'web punto 4': 'Gratis, sin publicidad y sin compras.',
  'web abrir': 'Abrir la versión web',
  'aplicación nombre': 'Aplicación para iPhone',
  'aplicación etiqueta': 'En desarrollo',
  'aplicación etiqueta disponible': 'Disponible',
  'aplicación texto': 'Una aplicación nativa, para lo que un navegador no permite. Esto es lo que buscamos:',
  'aplicación punto 1': 'Mejor imagen a oscuras: control directo de la exposición y la sensibilidad de la cámara.',
  'aplicación punto 2': 'Emparejar sin internet: los dispositivos se encuentran en tu wifi, sin servidores de terceros.',
  'aplicación punto 3': 'El sonido sigue con el espectador bloqueado o con la aplicación en segundo plano.',
  'aplicación punto 4': 'Un aviso en la pantalla de bloqueo si salta la alarma.',
  // Solo mientras no esté publicada; la segunda frase ('aplicación aparte'), siempre.
  'aplicación nota': 'Todavía no está disponible, y estas funciones pueden cambiar.',
  'aplicación aparte': 'La aplicación y la versión web no se emparejan entre sí.',
  'aplicación seguir': 'Seguir el desarrollo en GitHub',
  'aplicación descargar': 'Descargar en el App Store',
  // Android: decidido en el mismo diseño (fases 2 y 3, después de iPhone), sin empezar y sin fecha.
  'android nombre': 'Aplicación para Android',
  'android etiqueta': 'Desarrollo futuro',
  'android texto': 'Vendrá después de la de iPhone, y las dos se entenderán entre sí.',
  'android punto 1': 'Primero, el espectador; después, también la cámara.',
  'android punto 2': 'Un espectador en Android verá a una cámara en iPhone, y al revés.',
  'android punto 3': 'Como en iPhone: sin internet para emparejar y sin servidores de terceros.',
  'android nota': 'Su desarrollo aún no ha empezado y no tiene fecha.',

  'requisitos título': 'Lo que necesitas',
  'requisito 1': 'Todos los dispositivos en la misma wifi. Las redes de invitados y las que aíslan a los dispositivos entre sí no sirven.',
  'requisito 2': 'El dispositivo cámara, enchufado.',
  'requisito 3': 'En iPhone, Safari con iOS 16.4 o posterior.',
  'requisito 4': 'Internet en el momento de conectar.',

  'preguntas título': 'Preguntas frecuentes',
  'pregunta fuera': '¿Puedo ver al bebé desde fuera de casa?',
  'respuesta fuera':
    'No. El vídeo y el sonido solo viajan por tu wifi: es lo que los mantiene privados. Desde otra red, el espectador no encuentra la cámara.',
  'pregunta graba': '¿Se graba o se guarda algo?',
  'respuesta graba':
    'No. No hay grabaciones, ni cuentas, ni historial. Cada dispositivo guarda solo el código de emparejamiento y el ajuste de brillo, y «Desvincular este dispositivo» borra el código.',
  'pregunta internet': '¿Necesita internet?',
  'respuesta internet':
    'La versión web, solo para que los dispositivos se encuentren al conectar. Una vez conectados, el vídeo y el sonido siguen aunque internet se caiga; para volver a conectar hace falta otra vez.',
  'pregunta corte': '¿Qué pasa si se corta?',
  'respuesta corte':
    'El espectador da la alarma: la pantalla en rojo, el motivo y un timbre que se repite. Salta si pasan 8 segundos sin noticias de la cámara, si la cámara deja de emitir o se desconecta, o si el sonido de tu dispositivo lleva 5 segundos parado. Mantén abierta la página del espectador: con el dispositivo bloqueado, el sistema puede pausarla.',
  'pregunta precio': '¿Cuánto cuesta?',
  'respuesta precio': 'La versión web es gratuita, sin publicidad y sin compras.',
  'pregunta fecha': '¿Cuándo sale la aplicación para iPhone?',
  'respuesta fecha': 'No hay fecha. Está en desarrollo; cuando esté disponible, el enlace estará en esta página.',
  'respuesta fecha disponible': 'Ya está disponible en el App Store.',
  'pregunta android': '¿Habrá aplicación para Android?',
  'respuesta android':
    'Está prevista como desarrollo futuro, después de la de iPhone, y todavía sin fecha. Primero llegará el espectador y después la cámara.',
  'pregunta supervisión': '¿Sustituye a vigilar al bebé?',
  'respuesta supervisión':
    'No. Es un apoyo, no un producto sanitario ni un dispositivo de seguridad certificado: no sustituye la supervisión de un adulto.',

  'cierre título': 'Pruébalo con dos dispositivos',
  'cierre texto': 'Abre la versión web en el que se queda con el bebé y pulsa «Cámara».',

  'pie código': 'Código en GitHub',
  'pie licencia': 'Licencia',
  'pie derechos': '© 2026 Dobra Tech Labs SL',
} as const satisfies Record<string, string>

export type LandingKey = keyof typeof es
