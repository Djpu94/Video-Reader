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
    youtube/     extracción y seguimiento del videoId
tests/unit  tests/e2e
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
