/**
 * Textos de la interfaz en español. Todo texto visible pasa por `t()` con una de estas claves.
 * `{nombre}` se sustituye por el parámetro del mismo nombre.
 */
export const es = {
  'app.name': 'Video Reader',

  // Interruptor principal
  'main.label': 'Leer en voz alta',
  'main.on': 'Te leo los subtítulos al ritmo del vídeo',
  'main.off': 'Apagado · el vídeo suena como siempre',
  'switch.yes': 'Sí',
  'switch.no': 'No',

  // Pastilla de estado
  'status.noVideo': 'Sin vídeo',
  'status.off': 'Apagado',
  'status.loading': 'Buscando subtítulos…',
  'status.noSubtitles': 'Sin subtítulos',
  'status.captureFailed': 'Sin acceso a subtítulos',
  'status.reading': 'Leyendo ahora…',
  'status.paused': 'En pausa',
  'status.ad': 'Anuncio',
  'status.ready': 'Listo',

  // Avisos
  'notice.noVideo.title': 'Abre un vídeo de YouTube',
  'notice.noVideo.body': 'Cuando haya un vídeo en esta pestaña podré leer sus subtítulos.',
  'notice.noSubtitles.title': 'Este vídeo no tiene subtítulos',
  'notice.noSubtitles.body': 'No hay nada que leer aquí. Prueba con otro vídeo.',
  'notice.captureFailed.title': 'No pude obtener los subtítulos',
  'notice.captureFailed.body': 'Suele arreglarse encendiendo los subtítulos (CC) del vídeo.',
  'notice.captureFailed.action': 'Activar CC por mí',
  'notice.captureFailed.working': 'Activando…',
  'notice.ad.title': 'Anuncio en curso',
  'notice.ad.body': 'Me callo durante el anuncio y sigo leyendo después.',
  'notice.ready': 'Subtítulos listos · {count}',
  'notice.loading': 'Buscando los subtítulos del vídeo…',
  'count.phrases.one': '1 frase',
  'count.phrases.other': '{n} frases',

  // Ahora suena
  'now.label': 'Ahora suena',
  'now.untitled': 'Vídeo de YouTube',
  'now.waiting': 'Esperando la siguiente frase…',

  // Voz
  'voice.section': 'Voz',
  'voice.change': 'Cambiar voz',
  'voice.favorite': 'Favorita',
  'voice.markFavorite': 'Marcar {name} como favorita',
  'voice.unmarkFavorite': 'Quitar {name} de favoritas',
  'voice.listen': 'Oír',
  'voice.listenLabel': 'Oír una muestra de {name}',
  'voice.detail': '{lang} · del sistema · sin conexión',
  'voice.auto': 'automática',
  'voice.none': 'No hay voces instaladas para {lang}.',
  'voice.noneHint': 'Puedes añadir voces en la configuración de voz de tu sistema.',
  'voice.loading': 'Cargando voces…',
  'voice.picker.title': 'Elegir voz',
  'voice.picker.language': 'Idioma',
  'voice.picker.list': 'Voces disponibles para {lang}',
  'voice.picker.close': 'Cerrar',
  'voice.chosen': 'Voz elegida',
  'voice.choose': 'Usar {name}',
  'voice.sampleError': 'No se pudo reproducir la muestra.',

  // Velocidad y más opciones
  'speed.label': 'Velocidad',
  'more.toggle': 'Más opciones (tono, volumen, desfase)',
  'pitch.label': 'Tono',
  'volume.label': 'Volumen de la voz',
  'offset.label': 'Adelantar o atrasar la voz',
  'offset.hint': 'Negativo: la voz habla antes. Positivo: después.',

  // Idioma
  'lang.section': 'Idioma',
  'lang.track': 'Subtítulos del vídeo',
  'lang.noTracks': 'Sin pistas disponibles',
  'chip.auto': 'Automáticos',
  'chip.manual': 'Manuales',

  // Accesos rápidos
  'links.title': 'Accesos rápidos',
  'links.settings': 'Ajustes',
  'links.sync': 'Sincronización',
  'links.shortcuts': 'Atajos',

  // Página de opciones
  'options.title': 'Ajustes',
  'options.nav': 'Secciones de ajustes',
  'options.voice': 'Voz y lectura',
  'options.voice.intro': 'Qué voz te lee los subtítulos y cómo suena.',
  'options.sync': 'Sincronización',
  'options.sync.intro': 'Cómo encaja la voz con el vídeo.',
  'options.saved': 'Guardado',
  'options.saving': 'Guardando…',
  'options.saveError': 'No se pudo guardar. Inténtalo otra vez.',
  'options.voices': 'Voces',
  'options.reading': 'Lectura',
  'ducking.label': 'Bajar el volumen del vídeo mientras hablo',
  'ducking.hint': 'El vídeo vuelve a su volumen al terminar cada frase.',
  'dubbing.label': 'Modo doblaje',
  'dubbing.hint': 'Silencia el audio original mientras la lectura está encendida.',
  'lead.label': 'Empezar a hablar antes',
  'lead.hint': 'Compensa el pequeño retraso con el que arranca la voz.',
  'fit.label': 'Si una frase no cabe en su tiempo',
  'fit.speedup': 'Hablar un poco más rápido',
  'fit.speedup.hint': 'Recomendado. Como mucho, 1,5 veces tu velocidad.',
  'fit.pause': 'Pausar el vídeo hasta terminar la frase',
  'fit.pause.hint': 'No te pierdes nada, pero el vídeo se detiene a ratos.',
  'fit.skip': 'Saltar la frase',
  'fit.skip.hint': 'La voz nunca se retrasa, pero puede callar algunas frases.',
  'shortcuts.title': 'Atajos de teclado',
  'shortcuts.change': 'Cambiar atajos',
  'shortcuts.unset': 'Sin asignar',

  // Atajos (manifest) y avisos sobre el reproductor
  'command.toggle': 'Encender o apagar la lectura en voz alta',
  'command.pause': 'Pausar o reanudar el vídeo',
  'command.faster': 'Leer más rápido',
  'command.slower': 'Leer más lento',
  'announce.on': 'Lectura en voz alta activada',
  'announce.off': 'Lectura en voz alta desactivada',
  'announce.speed': 'Velocidad {value}',
  'announce.paused': 'Vídeo en pausa',
  'announce.playing': 'Vídeo en marcha',

  // Botón del reproductor
  'player.turnOn': 'Activar lectura en voz alta',
  'player.turnOff': 'Desactivar lectura en voz alta',

  // Traducción (prompt 5)
  'translate.section': 'Traducción',
  'translate.label': 'Traducir a {lang}',
  'translate.hint': 'Sin enviar nada a internet: se traduce en tu equipo.',
  'translate.target': 'Idioma de destino',
  'translate.source': 'Desde',
  'translate.noVideo': 'Se aplicará a los vídeos con subtítulos en otro idioma.',
  'translate.same': 'Los subtítulos ya están en {lang}: no hace falta traducir.',
  'translate.checking': 'Comprobando la traducción local…',
  'translate.ready': 'Listo para traducir sin conexión · {provider}',
  'translate.downloadable': 'Hace falta descargar el paquete {from} → {to} (una sola vez).',
  'translate.download': 'Descargar ahora',
  'translate.downloading': 'Descargando el paquete {from} → {to}…',
  'translate.progressLabel': 'Descarga del paquete {from} → {to}',
  'translate.unsupported': 'No hay traducción local de {from} a {to}.',
  'translate.error': 'No se pudo descargar el paquete de idioma.',
  'translate.retry': 'Reintentar',
  'translate.provider.chrome-translator': 'Traductor de Chrome',
  'translate.provider.bergamot': 'Bergamot',
  'translate.provider.fake': 'simulado',
  'options.translate': 'Traducción',
  'options.translate.intro':
    'Escucha en tu idioma vídeos con subtítulos en otro. Todo ocurre en tu equipo.',

  // Unidades
  'unit.times': '{value}×',
  'unit.seconds': '{value} s',
  'unit.ms': '{value} ms',
  'unit.percent': '{value} %',
  'pitch.normal': 'normal',

  // Muestras de voz por idioma
  'sample.es': 'Hola. Así sonará la lectura de los subtítulos.',
  'sample.en': 'Hello. This is how the subtitles will sound.',
  'sample.pt': 'Olá. É assim que a leitura das legendas vai soar.',
  'sample.fr': 'Bonjour. Voici comment sonnera la lecture des sous-titres.',
  'sample.de': 'Hallo. So klingt das Vorlesen der Untertitel.',
  'sample.it': 'Ciao. Ecco come suonerà la lettura dei sottotitoli.',
  'lang.unknown': 'idioma desconocido',
} as const;
