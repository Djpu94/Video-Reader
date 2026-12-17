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
    popup/  options/         UI en Preact
    offscreen/               documento offscreen (aún no se crea en runtime)
  lib/
    contracts/   Cue, Track, Voice (Zod) e interfaces de proveedores
    messaging/   protocol.ts (catálogo), bus.ts (router/envío), page-bridge.ts (MAIN ↔ isolated)
    settings/    esquema versionado, migración, store en chrome.storage.sync
    providers/   registro con prioridad
    subtitles/   parser json3, segmentador, orquestador y proveedores (captura, transcripción, DOM)
    speech/      voz del sistema (speechSynthesis), estimador de duración, voz simulada
    playback/    planificador (Scheduler), volumen (ducking/doblaje), controlador del content script
    youtube/     extracción y seguimiento del videoId, acceso al reproductor (MAIN world)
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

El popup muestra un panel de depuración **temporal** con el resumen
(`142 frases · inglés · automáticos · fuente: captura`) y un selector de pista. Acepta
`popup.html?tabId=<id>` para apuntar a una pestaña concreta (lo usan los E2E).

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
  las "Google ...". Voz: la favorita del idioma, la elegida, o una del idioma de la pista.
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
- **Evento `playback:state`** `{ status: 'reading'|'paused'|'ad'|'idle', currentCueId }`:
  content → `background/playback-state` → SW → `ui/playback-state`; también
  `content/get-playback-state`. El panel de depuración del popup lo muestra.

Trazas en la consola de YouTube (nivel _Verbose_): `[Lee YouTube voz] start|end|cancel|skip <id>`.

Voz simulada para pruebas (sin audio, tarda lo que estima), desde una página de la extensión:
`chrome.storage.local.set({ 'lee-youtube:debug': { fakeSpeech: true } })`.

### Prueba manual de desfase

Con un vídeo de subtítulos manuales: activa _Verbose_ en la consola, reproduce y compara el instante
de cada `start` con el inicio de la frase (`__leeyt.dump()`). El objetivo es < 300 ms; ajusta
`leadMs` (150 por defecto) según la latencia de tu voz.
