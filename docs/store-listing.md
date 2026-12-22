# Ficha de Chrome Web Store

Textos listos para pegar en el panel de desarrollador. El nombre y la descripción corta salen
del manifest (`_locales/*/messages.json`, generados desde `src/lib/i18n/es.ts` y `en.ts`).

## Datos generales

| Campo                  | Valor                                                         |
| ---------------------- | ------------------------------------------------------------- |
| Nombre                 | Vozía                                                         |
| Categoría              | Accesibilidad                                                 |
| Idioma principal       | Español (con ficha en inglés)                                 |
| Política de privacidad | <https://github.com/Djpu94/Video-Reader/blob/main/PRIVACY.md> |
| Sitio / soporte        | <https://github.com/Djpu94/Video-Reader/issues>               |
| Icono                  | `public/icon/128.png` (128 × 128)                             |
| Paquete                | `.output/lee-youtube-1.0.0-chrome.zip` (`pnpm release`)       |

## Descripción corta (máx. 132 caracteres)

- **es:** Lee en voz alta los subtítulos de YouTube al ritmo del vídeo y en tu idioma. Todo en tu equipo, sin telemetría.
- **en:** Reads YouTube subtitles aloud in time with the video, in your language. All on your device, zero telemetry.

## Descripción larga · es

Vozía convierte los subtítulos de cualquier vídeo de YouTube en una voz que te los lee al
ritmo del vídeo. Ideal si te cuesta leer subtítulos, ves vídeos en otro idioma o quieres
escuchar mientras haces otra cosa.

- **Al ritmo del vídeo:** la voz sigue al vídeo, se calla en los anuncios y en las pausas, y
  puede bajar el volumen original mientras habla.
- **Traducción en tu equipo:** escucha en español vídeos con subtítulos en otro idioma, sin
  enviar nada a internet.
- **Voces naturales sin conexión:** además de las voces del sistema, voces neuronales que se
  descargan una vez.
- **Transcripción navegable** en el panel lateral: busca y salta a cualquier frase.
- **A tu manera:** reglas para quitar [Música] o emojis, diccionario de pronunciación y perfiles
  por canal con su propia voz y velocidad.
- **Tus archivos:** exporta la transcripción en SRT o TXT y carga tus propios SRT o VTT.
- **Accesible:** se maneja entera con teclado, con atajos configurables, y está diseñada para WCAG 2.2 AA.

Cero telemetría: sin cuentas, sin analítica, sin servidor propio. Todo pasa en tu equipo.

## Long description · en

Vozía turns the subtitles of any YouTube video into a voice that reads them to you in
time with the video. Great if reading subtitles is hard for you, you watch videos in another
language or you want to listen while doing something else.

- **In time with the video:** the voice follows the video, stays quiet during ads and pauses,
  and can lower the original volume while it speaks.
- **Translation on your device:** listen in your language to videos with subtitles in another
  one, without sending anything to the internet.
- **Natural offline voices:** besides system voices, neural voices you download once.
- **Browsable transcript** in the side panel: search and jump to any phrase.
- **Your way:** rules to remove [Music] or emojis, a pronunciation dictionary and per-channel
  profiles with their own voice and speed.
- **Your files:** export the transcript as SRT or TXT and load your own SRT or VTT files.
- **Accessible:** fully keyboard operable, with configurable shortcuts, and designed for WCAG 2.2 AA.

Zero telemetry: no accounts, no analytics, no server of our own. It all happens on your device.

## Prácticas de privacidad (formulario del panel)

- **Propósito único:** leer en voz alta (y opcionalmente traducir) los subtítulos de los vídeos
  de YouTube.
- **Datos recogidos:** ninguno. Marcar que la extensión no recoge ni usa datos de usuario.
- **Certificaciones:** no se venden datos a terceros; no se usan para fines ajenos al propósito
  único; no se usan para solvencia ni préstamos.
- **Código remoto:** no. Todo el código (incluido el WASM de Bergamot, Piper y onnxruntime) va
  en el paquete; solo se descargan _datos_ (modelos de traducción y de voz).

## Justificación de permisos

| Permiso                               | Justificación para el revisor                                                                                                                             |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage`                             | Guardar los ajustes de la persona (voz, velocidad, reglas, perfiles).                                                                                     |
| `offscreen`                           | Documento offscreen para la síntesis de voz neuronal (WASM) y la traducción Bergamot, que necesitan un documento y no pueden correr en el service worker. |
| `sidePanel`                           | Panel lateral con la transcripción navegable.                                                                                                             |
| `*://*.youtube.com/*`                 | Content scripts que leen los subtítulos del vídeo y añaden el botón al reproductor. Solo YouTube.                                                         |
| `https://bergamot.s3.amazonaws.com/*` | Descargar el registro y los paquetes de traducción Bergamot que la persona pide. Solo ese bucket.                                                         |

## Capturas (1280 × 800)

1. Popup sobre un vídeo leyendo (tema claro).
2. Panel de transcripción con la palabra resaltada.
3. Traducción: «Traducir a español» con el paquete listo.
4. Opciones → Texto que se lee, con la vista previa.
5. Bienvenida, paso 2 (voz y velocidad).

Se hacen con `pnpm dev` sobre un vídeo real con subtítulos (no con la página falsa de los E2E)
y la ventana a 1280 × 800.
