# Lee YouTube

Extensión de Chrome (MV3) que lee en voz alta los subtítulos de YouTube.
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
    options/                 página de opciones: "Voz y lectura" y "Sincronización"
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
