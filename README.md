# Vozía

Extensión de Chrome (MV3) que lee en voz alta los subtítulos de YouTube (antes «Lee YouTube»).
WXT + TypeScript estricto + Preact · Zod · Biome · Vitest · Playwright.

## Comandos

| Comando         | Qué hace                                                          |
| --------------- | ----------------------------------------------------------------- |
| `pnpm dev`      | Chrome con la extensión y recarga en caliente                     |
| `pnpm build`    | Build de producción en `.output/chrome-mv3`                       |
| `pnpm lint`     | Biome + `tsc --noEmit`                                            |
| `pnpm test`     | Tests unitarios (Vitest + happy-dom + fake-browser de WXT)        |
| `pnpm test:e2e` | Playwright con la extensión cargada (requiere `pnpm build` antes) |

Cargar desempaquetada: `chrome://extensions` → modo desarrollador → _Cargar descomprimida_ → `.output/chrome-mv3`.

## Estructura

```
src/
  entrypoints/
    background.ts            service worker (router "background/*")
    youtube.content.ts       content script, isolated world (router "content/*")
    youtube-main.content.ts  content script, MAIN world (puente postMessage)
    popup/                   popup (360 px): interruptor, estado, voz, velocidad, idioma
    options/                 opciones: App (contenedor), OptionsView y una sección por archivo
    sidepanel/               panel lateral: transcripción navegable (búsqueda, saltos, controles)
    offscreen/               documento offscreen (aún no se crea en runtime)
  lib/
    contracts/   Cue, Track, Voice (Zod) e interfaces de proveedores
    messaging/   protocol.ts (catálogo), bus.ts (router/envío), page-bridge.ts (MAIN ↔ isolated)
    settings/    esquema versionado, migración, store en chrome.storage.sync
    providers/   registro con prioridad
    subtitles/   parser json3, segmentador, orquestador y proveedores (captura, transcripción, DOM)
    speech/      voz del sistema (speechSynthesis), estimador de duración, voz simulada
    playback/    planificador (Scheduler), volumen (ducking/doblaje), controlador del content script
    youtube/     videoId, acceso al reproductor (MAIN world), botón de la barra del reproductor
    i18n/        t() y textos en español (toda cadena visible pasa por aquí)
    ui/          tokens de diseño, componentes compartidos (components/), estados, voces (voice/)
    commands.ts  atajos de teclado (chrome.commands)
tests/unit  tests/e2e  tests/fixtures (json3, respuesta del reproductor, get_transcript)
```

## Bus de mensajes

- Cada mensaje es `{ type: '<destino>/<acción>', ...payload }`; el catálogo está en
  `src/lib/messaging/protocol.ts` con el esquema Zod de la petición y de la respuesta.
- Cada contexto crea un router con `createRouter('<destino>', handlers)`; TypeScript exige un
  handler por cada mensaje de ese destino. El router valida al recibir: lo inválido se registra
  (`console.warn`) y se responde `{ ok: false, error }` sin romper el bus. La respuesta también se
  valida en el emisor (`sendMessage` / `sendToTab`).
- MAIN world ↔ content script: `window.postMessage` con un nonce por pestaña, ver
  `page-bridge.ts`.

## Reglas de contratos

- Los prompts siguientes **solo agregan campos opcionales**, con una migración en
  `src/lib/settings/migrate.ts` y `SETTINGS_SCHEMA_VERSION + 1`.
- Romper un contrato exige justificarlo por escrito en el prompt.
- `chrome.storage.sync` tiene 8 KB por clave: listas largas (diccionario, filtros, perfiles) van a
  `chrome.storage.local`.
- Desviación respecto al borrador: `TranslationProvider.availability` es asíncrono
  (`Promise<'ready' | 'downloadable' | 'no'>`) porque la Translator API de Chrome lo es.

## Subtítulos (prompt 2)

Todo corre en el **MAIN world** (`youtube-main.content.ts`), que ve el reproductor, `ytcfg` y las
peticiones de la página. El orquestador (`src/lib/subtitles/orchestrator.ts`) prueba en orden:

| Prioridad | Proveedor    | Cómo                                                                                                                                                                                                                                 |
| --------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 30        | `capture`    | Parchea `fetch`/XHR en `document_start` y copia la respuesta `timedtext` (`fmt=json3`) que pide el reproductor con su token. Si no la pidió, pulsa CC (ocultando los subtítulos), elige la pista, espera y lo deja todo como estaba. |
| 20        | `transcript` | `POST /youtubei/v1/get_transcript` con `INNERTUBE_CONTEXT` de `ytcfg` y los `params` de la página (o unos mínimos).                                                                                                                  |
| 10        | `dom`        | `MutationObserver` sobre `.ytp-caption-segment`; modo `live` (frases según se reproducen).                                                                                                                                           |

- Pasa al siguiente si un paso lanza, agota el tiempo (10 s) o devuelve 0 frases.
- **Nunca** se hace una petición propia a `timedtext`: sin token devuelve vacío.
- Pistas automáticas → segmentador: corta en `. ! ? …`, pausas > 700 ms, 20 palabras u 8 s.
- Idioma: el de la pista; si no hay (`und`), `LanguageDetector` de Chrome.
- Caché por sesión en memoria (vídeo + pista). Navegar a otro vídeo o cambiar de pista reinicia.
- Estado `subtitles:state` (`SubtitlesStateSchema` en `contracts/subtitles.ts`):
  MAIN → `main/subtitles-state` → content → `background/subtitles-state` → SW → `ui/subtitles-state`.
  La UI también puede pedirlo con `content/get-subtitles-state`.

### Depuración en la consola de YouTube (contexto `top`)

```js
__leeyt.state(); // { status, track, source, cueCount, mode, tracks }
__leeyt.dump(); // imprime las frases con tiempos y las devuelve
__leeyt.tracks(); // pistas disponibles
__leeyt.selectTrack('.es');
__leeyt.captured(); // respuestas timedtext capturadas
copy(__leeyt.rawJson3()); // json3 real de la última captura (para fixtures)
```

El popup acepta `popup.html?tabId=<id>` para apuntar a una pestaña concreta (lo usan los E2E).

### Prueba manual en YouTube real

En Chrome normal (en Chromium headless YouTube devuelve `timedtext` vacío y `get_transcript` 400,
así que ahí siempre acaba en el proveedor DOM):

1. Un vídeo con subtítulos manuales → `ready`, `manuales`, fuente `captura`.
2. Un vídeo solo con automáticos → `ready`, `automáticos`, fuente `captura`; `__leeyt.dump()` muestra frases.
3. Un vídeo sin subtítulos → `no-subtitles`.

Los fixtures de `tests/fixtures/json3` reproducen el formato json3 real; para sustituirlos por
capturas reales, guarda la salida de `copy(__leeyt.rawJson3())`.

## Lectura sincronizada (prompt 3)

Corre en el content script (isolated world). Las frases llegan del MAIN world por el puente
(`main/cues`: lista completa o lotes en modo live) y el `PlaybackController` crea un `Scheduler`
cuando el interruptor está encendido y hay `<video>`; al apagarlo lo destruye.

- **Voz:** `SystemSpeechProvider` (`speechSynthesis`), solo voces con `localService === true` y sin
  las "Google ...". Voz: la elegida para el idioma, si no la favorita, si no la que el sistema
  escoja para el idioma de la pista.
- **Estimador:** caracteres por segundo (15 al inicio) calibrados por voz con la duración real de
  cada frase leída.
- **Planificador:** `requestAnimationFrame` + `timeupdate`. Habla en `inicio + offsetMs − leadMs`;
  prepara la siguiente frase 2 s antes. La ventana de una frase llega hasta el inicio de la siguiente.
- **Eventos:** pausa → calla (al reanudar repite la frase si sigue en su ventana); `seeking` →
  cancela y se reubica (una frase empezada hace más de 300 ms no se lee); `ratechange` → velocidad
  efectiva = velocidad del usuario × velocidad del vídeo; anuncio (`#movie_player.ad-showing`) →
  calla y se reubica al terminar; cambio de vídeo → frases nuevas.
- **Si no cabe:** `speedup` (hasta 1,5× la velocidad del usuario), `pause` (pausa el vídeo hasta que
  acaba la voz) o `skip`.
- **Volumen:** ducking al 30 % mientras habla (vuelve 250 ms después); doblaje = vídeo en silencio.
  Al apagar, el volumen y el mute vuelven exactamente a los originales (si el usuario los cambia
  entretanto, cuenta el último valor que puso).
- **Texto:** hook `transformText(cue)` (identidad; los filtros llegan en el prompt 8).
- **Cambios en caliente:** si cambia la velocidad, el tono, el volumen o la voz mientras suena una
  frase, se corta y se repite con los valores nuevos (se oye al momento, no en la frase siguiente).
- **Evento `playback:state`** `{ status: 'reading'|'paused'|'ad'|'idle', currentCueId, currentText? }`:
  content → `background/playback-state` → SW → `ui/playback-state`; también
  `content/get-playback-state`.

Trazas en la consola de YouTube (nivel _Verbose_): `[Lee YouTube voz] start|end|cancel|skip <id>`.

Voz simulada para pruebas (sin audio, tarda lo que estima), desde una página de la extensión:
`chrome.storage.local.set({ 'lee-youtube:debug': { fakeSpeech: true } })`.

### Prueba manual de desfase

Con un vídeo de subtítulos manuales: activa _Verbose_ en la consola, reproduce y compara el instante
de cada `start` con el inicio de la frase (`__leeyt.dump()`). El objetivo es < 300 ms; ajusta
`leadMs` (150 por defecto) según la latencia de tu voz.

## Interfaz (prompt 4)

- **Popup (360 px):** interruptor "Leer en voz alta", pastilla de estado (punto + texto), aviso
  según el estado, "Ahora suena" (miniatura, título y frase), voz del idioma de los subtítulos
  (muestra "Oír", favorita, "Cambiar voz" abre el selector), velocidad 0,5–3× con marcas,
  "Más opciones" (tono, volumen, desfase), pista de subtítulos con chip "Automáticos"/"Manuales" y
  accesos rápidos (Ajustes, Sincronización, Atajos).
- **Estados** (`src/lib/ui/status.ts`, una sola función para pastilla y aviso):

  | Situación                   | Pastilla                | Aviso                                    |
  | --------------------------- | ----------------------- | ---------------------------------------- |
  | Pestaña sin vídeo           | Sin vídeo               | "Abre un vídeo de YouTube"               |
  | Interruptor apagado         | Apagado                 | solo problemas de subtítulos             |
  | `loading`                   | Buscando subtítulos…    | discreto                                 |
  | `no-subtitles`              | Sin subtítulos          | "Este vídeo no tiene subtítulos"         |
  | `capture-failed`            | Sin acceso a subtítulos | error + botón **Activar CC por mí**      |
  | `ready` + `reading`         | Leyendo ahora… (pulso)  | —                                        |
  | `ready` + `paused` / `idle` | En pausa / Listo        | discreto: "Subtítulos listos · N frases" |
  | `ready` + `ad`              | Anuncio                 | "Me callo durante el anuncio…"           |

  "Activar CC por mí" → `content/enable-cc` → puente `isolated/enable-cc`: el MAIN world pulsa
  CC si estaba apagado y vuelve a cargar los subtítulos.
- **Botón en el reproductor**, justo antes de CC: altavoz con ondas (encendido, con subrayado) o
  altavoz tachado (apagado); `aria-pressed`, `aria-label` y tooltip con la acción
  ("Activar/Desactivar lectura en voz alta"). YouTube rehace la barra al navegar: se comprueba cada
  segundo que siga ahí.
- **Opciones:** menú lateral; "Voz y lectura" (voces por idioma con muestra y favorita, velocidad,
  tono, volumen, bajar el vídeo, doblaje) y "Sincronización" (desfase, anticipación, qué hacer si
  una frase no cabe, atajos). Autoguardado con indicador "Guardado".
- **Atajos** (`chrome.commands`, se cambian en `chrome://extensions/shortcuts`):
  Alt+Shift+L encender/apagar · Alt+Shift+P pausar/reanudar el vídeo · Alt+Shift+. más rápido ·
  Alt+Shift+, más lento (pasos de 0,1×). Cada atajo muestra un aviso breve sobre el vídeo.
- **Voces:** el popup y las opciones listan las mismas voces locales que usa la lectura. Elegir una
  voz la guarda en `voiceByLang` (por idioma base); marcarla favorita también la elige.
- **Guardado:** cambios optimistas; las barras escriben en `storage.sync` 200–300 ms después de
  moverse (y al soltar, al momento) para no pasar de ~120 escrituras/min. Con el reinicio de la
  frase en el Scheduler, un cambio de velocidad o voz se oye en menos de 1 s (E2E).
- **Tema:** claro/oscuro según el sistema; tokens en `src/lib/ui/tokens.css`. Componentes
  compartidos en `src/lib/ui/components`: `Switch`, `Slider`, `Select`, `Chip`, `StatusPill`,
  `Toast`, `Notice`, `Modal`.
- **Accesibilidad:** cada control tiene nombre accesible y foco visible (3 px); el popup se usa
  solo con teclado; axe (WCAG 2.1 AA) sin infracciones en claro y oscuro (`tests/e2e/ui.spec.ts`).
- **Textos:** todos pasan por `t()` (`src/lib/i18n`); solo español por ahora.

## Traducción local (prompt 5)

Escuchar en otro idioma vídeos con subtítulos ajenos **sin enviar nada a internet**: el texto se
traduce en el equipo. Solo se descargan, una vez, los paquetes/modelos de idioma.

- **Dónde corre:** en el documento offscreen (contexto de la extensión, no de la página). El SW lo
  crea bajo demanda (`chrome.offscreen`, motivo `WORKERS`) y lo vuelve a crear si Chrome lo cerró;
  mientras hay trabajos, el offscreen avisa al SW cada 20 s (`background/keepalive`).
- **Contrato `OffscreenJob`** `{ kind: 'translate' | 'tts', id, payload }` (`src/lib/offscreen`):
  el cliente abre un puerto `job` hacia el SW, que lo reenvía por un puerto `offscreen-job`; las
  respuestas llegan por partes (`chunk`* y `done` | `error`). Cerrar el puerto cancela el trabajo.
  El prompt 6 añade el payload de `tts`.
- **Proveedores** (en orden; se prefiere uno **listo** a uno que haya que descargar):
  1. `ChromeTranslatorProvider`: Translator API de Chrome (`availability` / `create` con avance
     de descarga).
  2. `BergamotProvider`: respaldo con Bergamot (WASM de `@browsermt/bergamot-translator`) en un
     worker del offscreen. Registro y modelos de `bergamot.s3.amazonaws.com`, verificados con
     SHA-256 y guardados en IndexedDB (Dexie). Los pares sin modelo directo pivotan por inglés.
     Cubre en/es/fr/de/it/pt/ru/uk/cs/bg/et (con el inglés como origen o destino).
- **Decisión anotada:** la Translator API solo **descarga** un paquete nuevo con un gesto del
  usuario, y el offscreen no lo tiene. Por eso el popup y las opciones descargan el paquete de
  Chrome ellos mismos al activar "Traducir a…" o pulsar "Descargar ahora". Con el paquete ya
  disponible, el offscreen traduce sin gesto. Si en este contexto no existe la API o falla, se usa
  Bergamot (que sí descarga desde el offscreen).
- **Content script** (`CueTranslator`): las frases se entregan al planificador al momento, con los
  **mismos tiempos**, `source: 'translated'` y el texto pendiente. Cada segundo se pide la
  traducción de lo que falte en la ventana de los **próximos 60 s**; cada traducción se aplica en
  cuanto llega (`Scheduler.patchCues`). Una frase pendiente se espera dentro de su ventana y, si no
  llega a tiempo, se salta. Si un trabajo se corta, solo se vuelven a pedir las frases que faltaban
  (3 intentos). En vivo (proveedor DOM), cada lote se entrega ya traducido. Si ningún proveedor
  traduce el par, se leen las frases originales.
- **Servicio** (offscreen): primero la caché; después lotes de 16 frases; si un lote falla, se
  reintenta frase a frase y, si el proveedor no traduce ninguna, pasa al siguiente.
- **Caché persistente** en Dexie con clave `(videoId, trackId, targetLang, cueId)`; una entrada
  solo vale si el texto original no cambió. Volver a ver un vídeo no traduce nada de nuevo.
- **Ajuste:** la frase traducida entra al mismo Scheduler: si no cabe, se aplica la política del
  prompt 3 (`speedup`, `pause` o `skip`). La voz es la del idioma destino.
- **UI:** "Traducir a {idioma}" e idioma de destino en el popup (sección Traducción) y en
  Opciones → Traducción (con el idioma de origen para descargar por adelantado). Estado: listo,
  hace falta descargar, descargando con barra de progreso (`role="progressbar"`, difundido como
  `ui/translation-progress`), sin traducción local para el par, o error con "Reintentar".
- **Manifest:** `host_permissions` para `https://bergamot.s3.amazonaws.com/*` (solo modelos) y CSP
  con `'wasm-unsafe-eval'` para el WASM. Los archivos del worker se copian a `/bergamot/` en la build.
- **Pruebas simuladas:** con `{ fakeTranslation: true }` en la clave de depuración, el offscreen
  traduce como `[es] texto` (lo usan los E2E de `tests/e2e/translation.spec.ts`).

### Prueba manual: traducción sin conexión

1. En Chrome (normal, no headless), abre un vídeo con subtítulos en inglés y, en el popup, activa
   **Traducir a español**. Espera a que el estado diga _Listo para traducir sin conexión_ (la
   primera vez muestra el avance de descarga del paquete).
2. Comprueba que se descargó: `chrome://extensions` → Video Reader → _Inspeccionar vistas:
   offscreen.html_ → Application → IndexedDB → `video-reader` (`modelFiles` si usó Bergamot; con
   la Translator API el paquete lo guarda Chrome).
3. Deja el vídeo cargado y en pausa, y **desconecta la red** (modo avión, o DevTools de la pestaña
   → Network → _Offline_ y en el offscreen igual).
4. En Opciones → Traducción cambia el destino a otro idioma ya descargado (o vuelve a uno
   descargado) y reanuda el vídeo dentro de la parte ya almacenada: la voz lee la traducción.
   En la consola de la pestaña (nivel _Verbose_) aparece `[Lee YouTube traducción] N frases
   traducidas`, sin errores de red.
5. Con un par nunca descargado, sin red, el estado dice _No hay traducción local…_ y se leen las
   frases originales.

El caso Bergamot sin red está cubierto también por un test unitario (`translation-providers.test.ts`).

## Voz natural sin conexión (prompt 6)

Voces "Natural" (Piper, VITS en ONNX) que leen el vídeo **en el equipo**, sin internet, una vez
descargadas. Aparecen en el selector de voz con un botón "Descargar 63 MB".

- **Dónde corre:** en el documento offscreen (motivos `WORKERS` y `AUDIO_PLAYBACK`). El content
  script usa `NeuralSpeech` (`src/lib/speech/neural/neural-speech.ts`), que habla con el
  offscreen por el trabajo `tts` (`TtsPayloadSchema` / `TtsChunkSchema` en `protocol.ts`):
  `synthesize` (síntesis adelantada, devuelve la duración real) y `speak` (suena y avisa con
  `started`). Cerrar el puerto corta la reproducción.
- **Motor** (`engine.ts`, `onnx-runtime.ts`): `piper_phonemize` (eSpeak NG en WASM, en `/piper/`)
  convierte el texto en ids de fonemas; onnxruntime-web (solo WASM, un hilo) genera el audio;
  `audio-output.ts` lo reproduce como WAV en un `<audio>` con `preservesPitch`. Una sola voz
  cargada a la vez; lo que debe sonar ya pasa delante de lo adelantado.
- **Decisión anotada — sin WebGPU:** medido con `es_ES-davefx-medium` en Chromium, el paquete
  WebGPU de onnxruntime (`.wasm` de 28,7 MB) tardaba ~5 s en cargar la voz y ~3 s más en la
  primera frase (shaders); el de solo WASM (14,8 MB) la carga en ~2,7 s y sintetiza ~8× más
  rápido que el tiempo real, de sobra con la síntesis adelantada. Además la build pasa de
  35,5 MB a 21,5 MB.
- **Catálogo** incluido (`src/lib/speech/neural/catalog.json`): 8 voces (es-ES, es-MX, en-US,
  en-GB, pt-BR, fr-FR, de-DE, it-IT), ~63 MB cada una, de Hugging Face (`rhasspy/piper-voices`,
  revisión fijada) con URL, tamaño y SHA-256. Los datos de eSpeak (18 MB, jsDelivr) se descargan
  con la primera voz y se borran con la última. Ambos servidores envían CORS: no hace falta
  `host_permissions`.
- **Descarga** (`voice-store.ts`): desde el popup u opciones, con progreso (%), cancelación y
  verificación SHA-256 **antes** de guardar en OPFS (`voices/`). Al cargar se verifica de nuevo:
  un archivo dañado nunca llega al motor.
- **Sincronía:** el planificador adelanta las `PREFETCH_COUNT = 3` frases siguientes (en los
  próximos 30 s), también con el vídeo en pausa, y usa la **duración real** de cada clip para la
  política de ajuste (`speedup`, `pause`, `skip`). La velocidad se aplica con `playbackRate`; si
  cambia mucho (≥ 1,35×) se vuelve a sintetizar lo adelantado. El tono no se aplica a estas voces.
- **Fallback:** si la voz falta, está dañada o el motor falla, se usa la voz del sistema
  automáticamente y el botón del reproductor lo anuncia ("La voz natural Dave está dañada…").
  Un corte pasajero (offscreen cerrado) solo afecta a esa frase. Cambiar o descargar voces vuelve
  a intentarlo.
- **UI:** estados _Descargando voz… N %_ y _Lista sin conexión_; en Opciones → Voz se pueden
  borrar las voces descargadas. Sin otros ajustes nuevos.

### Latencia medida

Chromium de Playwright 1.66 (headless), Windows 11, WASM de un hilo, `es_ES-davefx-medium`:

| Situación                                                  | Desde | Hasta que suena                                |
| ---------------------------------------------------------- | ----- | ---------------------------------------------- |
| Voz en caché (el offscreen la cargó con el vídeo en pausa) | play  | **15 ms** (luego 3–5 ms por frase)             |
| En frío (play nada más cargar la página)                   | play  | ~3,5 s (offscreen ~1 s + cargar la voz ~2,7 s) |

La E2E `tests/e2e/neural.spec.ts` lo mide con el modelo real. No corre en CI (63 MB):

```bash
# carpeta con es_ES-davefx-medium.onnx y es_ES-davefx-medium.onnx.json
PIPER_E2E_DIR=/ruta/a/la/voz pnpm build && PIPER_E2E_DIR=/ruta/a/la/voz pnpm test:e2e neural
```

Descarga la voz desde Opciones (Hugging Face y jsDelivr servidos desde disco), corta esos
servidores, reproduce el vídeo simulado y exige: sin fallback, y primera frase < 1,5 s.
El caso **modelo corrupto** (error claro y voz del sistema) está en
`tests/unit/neural-speech.test.ts`, de punta a punta por los puertos del offscreen.

### Prueba manual: voz natural sin conexión

1. En Chrome, Opciones → Voz → Voces naturales → **Descargar 63 MB** en _Dave_. Espera a _Lista
   sin conexión_ (el botón muestra el % y se puede cancelar).
2. Elige _Dave_ como voz y abre un vídeo con subtítulos. Ponlo en pausa unos segundos.
3. **Desconecta la red** (modo avión) y dale a play: se lee con la voz natural, sincronizada.
   En la consola de la pestaña (nivel _Verbose_): `[Lee YouTube voz neuronal] suena en N ms`.
4. Dañar el modelo: `chrome://extensions` → _Inspeccionar vistas: offscreen.html_ → consola:
   `const d = await navigator.storage.getDirectory(); const v = await d.getDirectoryHandle('voices'); const w = await (await v.getFileHandle('es_ES-davefx-medium.onnx')).createWritable(); await w.write('roto'); await w.close(); location.reload();`
   Al volver a reproducir, el botón del reproductor avisa de que la voz está dañada y suena la del
   sistema. Bórrala y descárgala de nuevo desde Opciones.

## Panel de transcripción (prompt 7)

Un panel lateral (`chrome.sidePanel`, `src/entrypoints/sidepanel/`) para ver, buscar y recorrer lo
que se está leyendo. Se abre desde el popup → **Transcripción** y sigue a la pestaña activa de su
ventana.

- **Solo por el bus:** el panel no toca la página. Pide `content/get-transcript` (la primera vez
  completa; después solo lo cambiado desde su `revision`) cuando llega `ui/transcript-changed`,
  sigue `ui/playback-state` y `ui/speech-word`, y salta con `content/seek`. En el content script,
  `TranscriptFeed` (`src/lib/playback/transcript-feed.ts`) junta las frases originales con su
  traducción y agrupa los avisos (250 ms).
- **Lista virtualizada** (`src/lib/ui/virtual-list.ts`): solo se pintan las filas visibles más un
  margen; las alturas se miden con `ResizeObserver` y se recuerdan por frase y vista. Sigue a la
  frase que suena hasta que la persona se desplaza (rueda, arrastre, teclado o búsqueda); entonces
  aparece **Volver a la frase actual** si esa frase quedó fuera de la vista.
- **Palabra que suena:** el planificador emite eventos `word` (`SpeechHooks.onWord`). Voz del
  sistema: `onboundary` (si la voz no da la longitud, se completa con la palabra del texto). Voz
  neuronal: estimación proporcional a la duración real del clip (`playWordTimeline`).
- **Búsqueda** sin mayúsculas ni tildes, con "N de M" y anterior/siguiente (Intro / Mayús+Intro).
  Clic o Intro en una frase salta el vídeo a su inicio y la lectura sigue desde ahí.
- **Original / traducción** cuando se traduce; una traducción aún en camino se ve en cursiva con
  el original.
- **Controles rápidos:** pausar/reanudar, velocidad y desfase por pasos (los clics seguidos se
  guardan juntos). Anuncio, sin subtítulos y error de captura (con "Activar CC por mí") se avisan
  dentro del panel.
- **Teclado:** una sola parada de tabulación en la lista; flechas, Re Pág/Av Pág, Inicio/Fin.
  La frase actual lleva `aria-current="true"`; cada fila, `aria-posinset`/`aria-setsize`.
- **Rendimiento:** la E2E `tests/e2e/transcript.spec.ts` carga 2.000 frases, se desplaza con la
  rueda y salta al final con el teclado sin ninguna tarea larga (> 50 ms) y con menos de 80 filas
  en el DOM.

### Prueba manual

1. En un vídeo con subtítulos, popup → **Transcripción**: se abre el panel lateral.
2. Dale a play: la frase que suena se marca y su palabra se resalta; la lista la sigue.
3. Desplázate con la rueda: aparece **Volver a la frase actual**. Busca una palabra y recorre los
   resultados con Intro. Haz clic en una frase: el vídeo salta y la voz sigue desde ahí.
4. Con "Traducir a…" activo, alterna **Original / Traducción**.

## Personalización de la lectura (prompt 8)

Qué se lee y cómo, por persona y por canal. Opciones → **Texto que se lee** y **Canales**; en
**Voz y lectura**, «Leer solo si los subtítulos (CC) están activos» y «Modo solo audio».

- **Settings v2** (`src/lib/settings/`): `filters[]`, `dictionary[]`, `channelProfiles{}`,
  `ccOnly` y `audioOnly` viven en `chrome.storage.local` (`LOCAL_SETTING_KEYS`); el resto sigue en
  `storage.sync`. La migración 1 → 2 añade los valores por defecto sin pisar lo que ya hubiera, y
  los elementos de lista no válidos se descartan uno a uno (no todo el campo).
- **`transformText`** (`src/lib/playback/text-transform.ts`), en este orden:
  1. **Diccionario** de pronunciación: palabras completas (bordes Unicode), la más larga primero,
     con o sin distinguir mayúsculas.
  2. **Reglas** activas, de arriba abajo. Incluidas: etiquetas de sonido (`[Música]`, `♪`),
     emojis y deletrear siglas (ONU → O N U, apagada por defecto). Las propias son expresiones
     regulares con `$1`… en el reemplazo.
  3. **Limpieza:** espacios repetidos y antes de la puntuación. Si no queda ninguna letra ni
     número, la frase no se lee.

  Una regla mal escrita se ignora y queda en `problems` (aviso en la consola, una vez); una regla
  que tarda más de 25 ms en una frase se deja de aplicar. El resaltado del panel se lleva del texto
  dicho al texto de la frase (`mapWordToSource`).
- **Editor** con validación al escribir (no se guarda una expresión inválida), orden con ↑/↓ y
  **vista previa** en vivo; el diccionario tiene **Oír** para cada palabra.
- **Perfiles por canal** (`src/lib/settings/profiles.ts`): voz por idioma, velocidad y traducción.
  El MAIN world lee `videoDetails.channelId/author` y lo manda por el puente (`main/video-info`);
  el content script calcula los ajustes efectivos (`effectiveSettings`) sin cambiar los guardados.
  En el popup, cambiar voz, velocidad o traducción en un canal sin perfil ofrece **Recordar para
  este canal**; con perfil, esos cambios van al perfil. Opciones → **Canales** muestra una tarjeta
  por perfil.
- **Solo con CC:** con el botón CC apagado la voz se calla (y el botón del reproductor lo avisa una
  vez por vídeo). Un `MutationObserver` mira `aria-pressed`; no cuenta mientras la extensión tiene
  los subtítulos encendidos y ocultos para capturarlos.
- **Solo audio:** con la pestaña oculta el planificador avanza con temporizadores de 100 ms
  (`requestAnimationFrame` se detiene) y el MAIN world baja la calidad al mínimo
  (`setPlaybackQualityRange`); al volver a la pestaña recupera la de antes.
- **Pruebas:** `tests/unit/text-transform.test.ts` (31 casos, incluidas reglas mal escritas y
  lentas), perfiles, editores y ayudantes. La E2E `tests/e2e/personalization.spec.ts` comprueba
  que un perfil se aplica en menos de 500 ms tras «listo» (con su voz y su traducción), la oferta
  «Recordar», «solo con CC» y el editor (con axe).

### Prueba manual

1. Opciones → **Texto que se lee**: escribe en la vista previa `[Música] Hola 😀`. Añade una regla
   con `(eh` (avisa del error) y luego `\s*eh\b`. Añade `GIF → yif` y pulsa **Oír**.
2. En un vídeo, cambia la velocidad en el popup y pulsa **Recordar para este canal**. Abre otro
   canal (velocidad general) y vuelve: el popup muestra «Perfil de …» y suena con su velocidad.
3. Activa «Leer solo si los subtítulos (CC) están activos»: con CC apagado no se lee; enciéndelo.
4. Activa «Modo solo audio», cambia de pestaña: la lectura sigue y la calidad baja a 144p.

## Archivos, bienvenida, idiomas y publicación (prompt 9)

- **Exportar la transcripción** (panel lateral → **Archivos**): SRT o TXT, con el original, la
  traducción o ambas (`src/lib/subtitles/formats.ts`). Se descarga con un enlace `download`, sin
  permisos extra.
- **Cargar SRT o VTT** para el vídeo actual: el panel lee y valida el archivo, y el MAIN world lo
  sirve con `FileSubtitleProvider` (`src/lib/subtitles/providers/file.ts`), un `SubtitleProvider`
  más con la prioridad más alta (100) cuando hay archivo para ese vídeo. El orquestador no cambia;
  el idioma se detecta con el texto. **Volver a los de YouTube** lo quita.
- **Copia de los ajustes** (Opciones → **Copia y restablecer**): JSON con
  `{ kind: 'lee-youtube/settings', exportedAt, settings }` (`src/lib/settings/backup.ts`). Al
  importar se migra de versión y se valida con Zod **sin arreglar nada en silencio**: si un campo
  no es válido, se avisa con el campo concreto y no cambia nada. **Restablecer** pide
  confirmación en un diálogo.
- **Bienvenida** de 3 pasos (`src/entrypoints/onboarding/`), que se abre al instalar y se puede
  saltar: qué hace, voz y velocidad, y «Probar ahora» (muestra y abrir YouTube).
- **i18n con `chrome.i18n`** (español e inglés): `es.ts` y `en.ts` tienen las mismas claves (lo
  exige el tipo) y la build genera `_locales/{es,en}/messages.json` (`chromeMessages`). El
  manifest (nombre, descripción, atajos y título del botón) usa `__MSG_…__`; `default_locale` es
  `en` para quien tenga Chrome en otro idioma. Sin `chrome.i18n` (MAIN world, tests unitarios)
  se usan los diccionarios, en español.
- **Privacidad:** Opciones → **Privacidad** («cero telemetría», qué se guarda, a qué servidores
  se conecta y para qué es cada permiso) y [`PRIVACY.md`](PRIVACY.md) en español e inglés.
  Se quitó el permiso `scripting`, que no se usaba.
- **Publicación:** iconos en `public/icon/` (generados con `node scripts/icons.mjs` desde
  `scripts/icon.svg`), versión 1.0.0, `pnpm release` (comprueba el manifest, crea el `.zip` y su
  `.sha256`), ficha en [`docs/store-listing.md`](docs/store-listing.md) y checklist en
  [`docs/release-checklist.md`](docs/release-checklist.md).
- **Pruebas:**
  - `tests/unit/subtitle-files.test.ts`: exportar e importar un SRT da las mismas frases; también
    VTT y bloques rotos.
  - `backup.test.ts`: copias válidas e inválidas, y que una inválida no cambia nada.
  - `i18n.test.ts`: mismas claves y parámetros en los dos idiomas, y nombres válidos.
  - La E2E `tests/e2e/release.spec.ts` cubre la bienvenida, la interfaz en inglés, exportar y
    volver a cargar un SRT y la importación inválida, con axe en cada pantalla.
  - Los E2E arrancan Chromium en español (`--lang=es-ES`) y cierran la bienvenida salvo en su
    propio test.

## Rediseño Vozía (prompt 10)

Nueva identidad y sistema visual a partir de las láminas «Vozía · Sistema de diseño y layout».

- **Marca:** nombre **Vozía** en la interfaz y en el manifest (es/en); isotipo teal con bocadillo
  y ondas (`scripts/icon.svg` → `node scripts/icons.mjs`; a 16/32 px el trazo engorda a 2,2).
  Los prefijos de consola (`[Lee YouTube …]`) y el formato de copia `lee-youtube/settings` se
  mantienen para no romper trazas ni copias ya exportadas.
- **Tokens** (`src/lib/ui/tokens.css`): primario teal #0E7C7B (#3DB5B3 en oscuro para mantener AA),
  coral para favoritas, estados ok/aviso/error con pares de contraste, rejilla de 8 px, radios
  10/14/18, foco de 3 px. **Inter** variable empaquetada (latin + latin-ext, 133 KB, SIL OFL).
- **Popup:** cabecera con isotipo y pastilla, tarjeta principal teal al encender, estados vacíos
  centrados con icono (sin vídeo, sin subtítulos, error de captura con «Activar CC por mí»,
  anuncio), pista y traducción arriba, voz con botón ▶ de icono, «Más opciones» con +/−, pie con
  Sincronización/Atajos y botones de icono para Transcripción y Ajustes.
- **Botón del reproductor:** cuadrado redondeado con el glifo de Vozía; relleno teal al leer,
  anillo teal con foco, tooltip claro con la acción («Leer subtítulos en voz alta» / «Detener
  lectura en voz alta») y punto ámbar cuando «Leer solo con CC» está activo y CC apagado.
- **Selector de voces:** «Elige una voz · Escúchalas antes de decidir», filas con radio, ▶ y
  estrella; nota de voces Natural sin conexión.
- **Opciones:** barra lateral con isotipo y «Opciones», título de sección grande, «Guardado
  automáticamente» como pastilla, barras en columnas e interruptores como fichas.
- **Panel:** «Transcripción» + «N frases · idioma → idioma», búsqueda con icono y contador,
  control segmentado Original/Traducida, frase actual con barra teal, palabra que suena subrayada,
  controles al pie (Pausar voz, velocidad, desfase) y «Volver a la frase actual» a todo el ancho.
- **Bienvenida:** una tarjeta por paso con progreso en guiones: «¿Qué hace Vozía?» → «Elige voz y
  velocidad» (tarjetas de voz con muestra) → «¡Todo listo!» (reproductor con el botón, atajo en
  teclas) con «Probar ahora» y «Lo haré después».
- **Arreglo:** la fuente y el tamaño base se fijan en `body`; antes la hoja por defecto de Chrome
  para extensiones dejaba las páginas en Segoe UI a 10,5 px.
- **Fuera de este cambio:** la «Prueba Premium» de las láminas (popup, opciones y bienvenida) no se
  muestra: necesita licencias y pago reales (skill `paddle-licensing`) y un botón sin función
  sería engañoso. Tampoco se añadió la búsqueda del selector de voces ni el «Usar a…» diferido.

## Idioma de la persona y doblaje con Kokoro (prompt 11)

- **Solo con la lectura activada:** apagada (o con «Leer solo con CC» y CC apagado) no se buscan
  subtítulos: no se enciende CC, no se pide la transcripción y el estado es `off`. Al activarla se
  buscan al momento (`isolated/set-active` del content script al MAIN world).
- **Siempre en el idioma de la persona:** el idioma de lectura por defecto es el de Chrome, sea
  cual sea (`USER_LANG`), y la traducción viene activada (ajustes v3; la migración la activa y
  respeta el idioma elegido). Se elige la pista manual en ese idioma, luego la automática en ese
  idioma; si no hay, la del idioma hablado y se traduce. Se cambia en «Idioma de lectura», con el
  interruptor «Traducir a…» o eligiendo otra pista.
- **Todos los idiomas:** «Idioma de lectura» ofrece los ~110 idiomas que traduce YouTube. Primero
  se traduce en el equipo (Translator API de Chrome o Bergamot); si no hay traducción local para
  el par (o no traduce ni una frase), se pide la traducción automática de YouTube de esa pista
  (`translationLanguage` del reproductor → `tlang`), que la página ya obtiene por su cuenta.
- **Doblaje con Kokoro-82M:** «Doblar el vídeo» (popup y opciones → Voz) silencia el audio
  original y lee con una voz Kokoro del idioma de lectura; si no está, la descarga una vez (modelo
  q8 compartido de 92 MB + 0,5 MB por voz, de `onnx-community/Kokoro-82M-v1.0-ONNX` con revisión,
  tamaño y SHA-256 fijos) y la elige al terminar. Apache 2.0, gratis, sin límite y sin conexión.
  Voces: inglés (EE. UU. y R. U.), español, francés, hindi, italiano y portugués de Brasil; en el
  resto se dobla con la voz elegida (Piper o del sistema). Japonés y chino no: Kokoro necesita
  ahí otro fonemizador que eSpeak.
- **Cómo suena:** el mismo eSpeak NG de Piper da los fonemas (ids de Piper → IPA → vocabulario de
  Kokoro, con las uniones de misaki: tʃ → ʧ, eɪ → A…), el vector de estilo según la longitud y
  onnxruntime-web en el offscreen. Las páginas de la extensión van aisladas (COOP/COEP en el
  manifest) para usar varios hilos: medido en Chromium con el modelo q8, 1 hilo ≈ 1,47× el tiempo
  real (no llega), 4 hilos ≈ 0,65×, 8 ≈ 0,58×. WebGPU (fp16) no mejora en una GPU media. ORT se
  carga desde `/ort/` para que los hilos no arranquen el chunk del offscreen.

### Prueba de punta a punta

```bash
KOKORO_E2E_DIR=<carpeta con model_quantized.onnx y ef_dora.bin> pnpm test:e2e kokoro
```
