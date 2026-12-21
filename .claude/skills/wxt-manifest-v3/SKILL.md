---

name: wxt-manifest-v3
description: Arquitectura de la extensión con WXT 0.21 y Manifest V3. Úsala al tocar entrypoints (background, content scripts MAIN/isolated, popup, options, offscreen), wxt.config.ts, permisos, CSP, atajos o mensajería entre contextos. Keywords: WXT, MV3, manifest, service worker, content script, MAIN world, offscreen document, permissions, runtime messaging, ports.
---

# WXT + Manifest V3

## Mapa de contextos

| Contexto           | Archivo                         | Puede                                                             | No puede                                               |
| ------------------ | ------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------ |
| Service worker     | `src/entrypoints/background.ts` | `browser.*` completo, crear offscreen, relay de puertos, comandos | DOM, audio, estado duradero en memoria                 |
| Content (isolated) | `youtube.content.ts`            | DOM, `runtime`/`storage`, `speechSynthesis`, scheduler            | Ver variables de la página (`ytcfg`, player)           |
| Content (MAIN)     | `youtube-main.content.ts`       | Reproductor, `ytcfg`, parchear `fetch`/XHR                        | APIs de extensión (solo `postMessage` al isolated)     |
| Offscreen          | `offscreen/main.ts`             | DOM/Web APIs, workers WASM, Translator API (si existe)            | Solo `runtime` de las APIs de extensión (ni `storage`) |
| Popup / Options    | `popup/`, `options/`            | `browser.*`, gestos de usuario (descargas de modelos)             | Vivir más que su ventana                               |

## Reglas

### Configuración

- El manifest **se genera** desde `wxt.config.ts`; nunca edites `.output/**/manifest.json`.
- `imports: false`: importa explícitamente (`import { browser } from 'wxt/browser'`,
  `import { defineContentScript } from 'wxt/utils/define-content-script'`). El código se lee igual en tests y editores.
- Assets que deben copiarse tal cual (workers WASM de Bergamot) → hook `build:publicAssets`.
- CSP de páginas de extensión: `'wasm-unsafe-eval'` solo porque hay WASM. No añadas `unsafe-eval`.

### Permisos

- Actuales: `storage`, `offscreen`, `sidePanel`, `scripting`; hosts: `*://*.youtube.com/*` y
  `https://bergamot.s3.amazonaws.com/*` (el registro de modelos no envía CORS).
- Cada permiso nuevo se justifica en el PR y en un comentario en `wxt.config.ts`.
- Prohibidos `tabs`, `<all_urls>`, `webRequest` "por si acaso".

### API del navegador

- Usa `browser` de `wxt/browser` por defecto. `chrome.*` solo para tipos (`chrome.runtime.Port`)
  o APIs que el polyfill no cubre; no mezcles ambos en la misma función.

### Service worker

- **Sin estado en memoria que importe**: puede morir tras ~30 s de inactividad. Lo que deba
  sobrevivir va a `storage` o se reconstruye (p. ej. `ensureOffscreen` consulta `runtime.getContexts`).
- Temporizadores largos → `browser.alarms`. Nada de `setInterval` para mantenerlo vivo salvo el
  `background/keepalive` acotado que envía el offscreen mientras hay trabajos.
- Registra listeners **síncronamente** en el arranque del módulo (si no, se pierden eventos al despertar).

### Mensajería

- **Petición/respuesta** → bus tipado (`createRouter`, `sendMessage`, `sendToTab`) con el catálogo
  `MESSAGES` de `src/lib/messaging/protocol.ts`. Ver skill `zod`.
- **Avisos sin respuesta** (difusión a la UI, keepalive, anuncios) → `notify` / `notifyTab`: que no
  haya receptor es normal y queda en `console.debug`. Nunca `.catch(() => {})` suelto.
- Lógica de un evento del SW (p. ej. atajos) → función en `lib/` con dependencias inyectadas
  (`runCommand(command, deps)` en `src/lib/commands.ts`); el SW solo cablea.
- **Flujos** (progreso, resultados por lotes) → un **puerto por trabajo**: `runOffscreenJob`
  (`src/lib/offscreen/client.ts`) → relay en el SW → `createJobServer` en el offscreen. El puerto
  muere con el trabajo; nunca se reutiliza ni se guarda estado ligado a él.
- MAIN ↔ isolated: `page-bridge.ts`, `window.postMessage` con **nonce por pestaña** y validación Zod.
  Nunca confíes en mensajes de la página sin nonce.

### Offscreen document

- Uno a la vez por extensión. Crear bajo demanda con mutex (`offscreenCreator`) y comprobar antes
  con `runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })`.
- Razón declarada acorde al uso (`WORKERS` para Bergamot; `AUDIO_PLAYBACK` cuando llegue TTS neuronal).
- Sin `storage`: flags de depuración por query string (`offscreen.html?fake=1`).
- Reutilizable: cada `OffscreenJob = { kind: 'translate' | 'tts', id, payload }` se enruta a su handler.

### Entrypoints como _composition root_

- Un entrypoint construye adaptadores y los cablea; la lógica vive en `src/lib/<dominio>/`.
- > ~150 líneas en un entrypoint es señal de lógica que debería ir a `lib/`.

## Anti-patrones

- `let currentVideo` en el SW usado entre eventos.
- Lógica del scheduler o de traducción dentro de `youtube.content.ts`.
- Peticiones propias a `timedtext` (sin el token del reproductor devuelven vacío).
- Puertos de larga vida entre popup y SW como canal de estado.

## Checklist

- [ ] ¿El cambio requiere permiso nuevo? Justificado.
- [ ] ¿El SW sobrevive a un reinicio en mitad del flujo?
- [ ] ¿Mensajes nuevos en `MESSAGES` con schema de petición y respuesta?
- [ ] `pnpm build` y revisar `.output/chrome-mv3/manifest.json`.
- [ ] E2E que cubre el contexto tocado.

## Legibilidad

Cada contexto tiene un archivo de entrada que se lee como un índice de qué se conecta con qué.
Si para entenderlo hace falta un diagrama, extrae piezas a `lib/` con nombres de dominio.
