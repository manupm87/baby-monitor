// Landing page text in Spanish. Same keys as the English base (./en.ts): a missing or extra key doesn't
// compile. Follows the Spanish style guide in src/texts/es.ts («cámara», «espectador», «dispositivo»,
// «emitir», «aplicación» never abbreviated, informal and sober «tú», quotes «…»).
import type { LandingKey } from './en'

export const es: Record<LandingKey, string> = {
  'meta title': 'Nana, el monitor de bebé: vídeo y sonido en directo, solo por tu wifi',
  'meta description':
    'Nana convierte los dispositivos que ya tienes en un monitor de bebé. Vídeo y sonido en directo y cifrados, que no salen de tu wifi. No se graba nada salvo que tú hagas una foto o un vídeo. Sin cuentas y sin instalar nada.',

  'nav name': 'Secciones',
  'nav how': 'Cómo funciona',
  'nav privacy': 'Privacidad',
  'nav versions': 'Aplicación para iPhone',
  'nav open': 'Abrir la versión web',
  'skip link': 'Saltar al contenido',
  'pause animations': 'Pausar animaciones',
  'other language': 'English',
  'other language notice': 'This page is available in English.',
  'other language go': 'Read in English',

  'hero eyebrow': 'Privado · Local · Sin cuentas',
  'hero title': 'El monitor de bebé que no sale de tu wifi',
  'hero text':
    'Deja un dispositivo con el bebé y míralo y escúchalo en directo desde otro. El vídeo y el sonido viajan cifrados, directamente entre tus dispositivos, sin pasar por ningún servidor. No se graba nada salvo que tú hagas una foto o un vídeo.',
  'hero use': 'Usar la versión web',
  'hero app': 'Aplicación para iPhone',
  'hero note': 'Gratis, sin instalar nada y sin cuentas.',
  'hero image': 'Ilustración: un espectador en directo y, detrás, la cámara emitiendo.',
  'og image alt': 'El texto «El monitor de bebé que no sale de tu wifi» junto a dos pantallas: un espectador en directo y la cámara emitiendo.',

  'steps title': 'Tres pasos y ya está',
  'steps text': 'Con dos dispositivos en la misma wifi. No hay nada que instalar ni nada que registrar.',
  'step 1 title': 'Deja un dispositivo con el bebé',
  'step 1 text':
    'Abre la versión web, pulsa «Cámara» y permite la cámara y el micrófono. Déjalo enchufado: la pantalla se atenúa sola y la emisión continúa.',
  'step 2 title': 'Escanea el QR con el otro',
  'step 2 text':
    'La cámara enseña un código QR. Escanéalo con el dispositivo desde el que vas a mirar, o envíale el enlace. Solo hace falta la primera vez.',
  'step 3 title': 'Mira y escucha en directo',
  'step 3 text': 'Las siguientes veces basta con abrir la página y pulsar «Espectador».',
  'flow image':
    'Animación: la cámara empieza a emitir y enseña un código QR; el otro dispositivo lo escanea; los dos se encuentran por internet con mensajes cifrados; después, el vídeo y el sonido van directos de uno a otro por la wifi.',
  'flow internet': 'Solo para encontrarse',

  'features title': 'Pensado para la noche',
  'features text': 'Lo justo para estar tranquilo en la otra habitación, y nada más.',
  'feature alarm title': 'Avisa si se pierde la señal',
  'feature alarm text':
    'Si la cámara deja de responder, deja de emitir o el sonido se para, el espectador se pone en rojo y suena una alarma.',
  'feature sound title': 'El ruido, de un vistazo',
  'feature sound text':
    'Unas barras enseñan el sonido de los últimos 12 segundos, y un halo ámbar alrededor del vídeo se enciende con el ruido.',
  'feature night title': 'Modo noche',
  'feature night text':
    'Pide a la cámara más luz en cada fotograma y aclara la imagen. Es experimental y no es visión nocturna: a oscuras del todo no se ve nada.',
  'feature network title': 'Sabes por dónde va',
  'feature network text':
    'Sobre el vídeo, una píldora dice «Solo red local» cuando la emisión va únicamente por tu wifi. Si una ruta sale de ella, se cierra.',
  'feature viewers title': 'Más de un espectador',
  'feature viewers text':
    'Añade espectadores con el mismo QR. También desde un ordenador: copia el enlace y ábrelo en su navegador.',
  'feature camera title': 'La cámara se cuida sola',
  'feature camera text':
    'Mantiene la pantalla encendida y atenuada, y vuelve a abrir la cámara si deja de emitir.',
  'lock warning': 'Mantén el espectador desbloqueado y con la página abierta: con la pantalla bloqueada, la alarma puede no sonar.',

  'privacy title': 'Lo que pasa en tu wifi se queda en tu wifi',
  'privacy text': 'No depende de una promesa: es cómo está hecho, y se puede comprobar.',
  'privacy nothing title': 'Nada se graba sin que tú lo decidas',
  'privacy nothing text':
    'No se graba nada salvo que tú hagas una foto o un vídeo, y entonces se queda solo en tu dispositivo. Sin cuentas, sin cookies, sin analítica y sin publicidad.',
  'privacy direct title': 'Directo entre tus dispositivos',
  'privacy direct text':
    'El vídeo y el sonido viajan cifrados, de un dispositivo a otro y por tu wifi. Se rechaza cualquier ruta que salga de la red local.',
  'privacy internet title': 'Internet, solo para encontrarse',
  'privacy internet text':
    'En la versión web, para que los dispositivos se encuentren, unos pocos mensajes de emparejamiento cifrados pasan por servidores públicos de terceros. Esos servidores, y el alojamiento de esta página, ven tu dirección IP, como cualquier web. No reciben vídeo ni sonido.',
  'privacy code title': 'El código es público',
  'privacy code text': 'Cualquiera puede leerlo y comprobar lo que hace.',
  'privacy code link': 'Ver el código en GitHub',

  'versions title': 'Web hoy, aplicaciones en camino',
  'versions text':
    'La versión web es la que puedes usar hoy. La aplicación para iPhone está en desarrollo, para llegar a donde un navegador no puede; la de Android vendrá después.',
  'web name': 'Versión web',
  'web tag': 'Lite · Disponible',
  'web text': 'Funciona en el navegador, sin instalar nada.',
  'web point 1': 'Cámara y espectador en Safari, con iOS 16.4 o posterior; el espectador, también en el navegador de un ordenador.',
  'web point 2': 'Necesita internet para que los dispositivos se encuentren; el vídeo y el sonido se quedan en tu wifi.',
  'web point 3': 'En la cámara, la página abierta y en primer plano.',
  'web point 4': 'Gratis, sin publicidad y sin compras.',
  'web open': 'Abrir la versión web',
  'app name': 'Aplicación para iPhone',
  'app tag': 'En desarrollo',
  'app tag available': 'Disponible',
  'app text': 'Una aplicación nativa, para lo que un navegador no permite. Esto es lo que buscamos:',
  'app point 1': 'Mejor imagen a oscuras: control directo de la exposición y la sensibilidad de la cámara.',
  'app point 2': 'Emparejar sin internet: los dispositivos se encuentran en tu wifi, sin servidores de terceros.',
  'app point 3': 'El sonido sigue con el espectador bloqueado o con la aplicación en segundo plano.',
  'app point 4': 'Avisos en la pantalla de bloqueo cuando se oye algo en la habitación o se pierde la señal, y si a la cámara le queda poca batería.',
  'app note': 'Todavía no está disponible, y estas funciones pueden cambiar.',
  'app separate': 'La aplicación y la versión web no se emparejan entre sí.',
  'app follow': 'Seguir el desarrollo en GitHub',
  'app download': 'Descargar en el App Store',
  'android name': 'Aplicación para Android',
  'android tag': 'Desarrollo futuro',
  'android text': 'Vendrá después de la de iPhone, y las dos se entenderán entre sí.',
  'android point 1': 'Primero, el espectador; después, también la cámara.',
  'android point 2': 'Un espectador en Android verá a una cámara en iPhone, y al revés.',
  'android point 3': 'Como en iPhone: sin internet para emparejar y sin servidores de terceros.',
  'android note': 'Su desarrollo aún no ha empezado y no tiene fecha.',

  'requirements title': 'Lo que necesitas',
  'requirement 1': 'Todos los dispositivos en la misma wifi. Las redes de invitados y las que aíslan a los dispositivos entre sí no sirven.',
  'requirement 2': 'El dispositivo cámara, enchufado.',
  'requirement 3': 'En iPhone, Safari con iOS 16.4 o posterior.',
  'requirement 4': 'Conexión a internet, para que los dispositivos se encuentren.',

  'faq title': 'Preguntas frecuentes',
  'question away': '¿Puedo ver al bebé desde fuera de casa?',
  'answer away':
    'No. El vídeo y el sonido solo viajan por tu wifi: es lo que los mantiene privados. Desde otra red, el espectador no encuentra la cámara.',
  'question recording': '¿Se graba o se guarda algo?',
  'answer recording':
    'Solo si tú haces una foto o un vídeo, y entonces se queda solo en tu dispositivo. No hay cuentas ni historial. Cada dispositivo guarda solo el código de emparejamiento y el ajuste de brillo, y «Desvincular este dispositivo» borra el código.',
  'question internet': '¿Necesita internet?',
  'answer internet':
    'Sí, la versión web lo necesita: los dispositivos se encuentran a través de servidores públicos en internet. El vídeo y el sonido no pasan por ellos: viajan solo por tu wifi.',
  'question dropout': '¿Qué pasa si se corta?',
  'answer dropout':
    'El espectador da la alarma: la pantalla en rojo, el motivo y un timbre que se repite. Salta si pasan 8 segundos sin noticias de la cámara, si la cámara deja de emitir o se desconecta, o si el sonido de tu dispositivo lleva 5 segundos parado. Mantén abierta la página del espectador: con el dispositivo bloqueado, el sistema puede pausarla.',
  'question price': '¿Cuánto cuesta?',
  'answer price': 'La versión web es gratuita, sin publicidad y sin compras.',
  'question date': '¿Cuándo sale la aplicación para iPhone?',
  'answer date': 'No hay fecha. Está en desarrollo; cuando esté disponible, el enlace estará en esta página.',
  'answer date available': 'Ya está disponible en el App Store.',
  'question android': '¿Habrá aplicación para Android?',
  'answer android':
    'Está prevista como desarrollo futuro, después de la de iPhone, y todavía sin fecha. Primero llegará el espectador y después la cámara.',
  'question supervision': '¿Sustituye a vigilar al bebé?',
  'answer supervision':
    'No. Es un apoyo, no un producto sanitario ni un dispositivo de seguridad certificado: no sustituye la supervisión de un adulto.',

  'closing title': 'Pruébalo con dos dispositivos',
  'closing text': 'Abre la versión web en el que se queda con el bebé y pulsa «Cámara».',

  'footer code': 'Código en GitHub',
  'footer license': 'Licencia',
  'footer privacy': 'Privacidad de la aplicación de iPhone',
  'footer contact': 'Contacto',
  'footer rights': '© 2026 Dobra Tech Labs SL',
}
