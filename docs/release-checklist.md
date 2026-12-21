# Checklist de publicación

Antes de cada subida a Chrome Web Store. Marca cada punto; si alguno falla, no se sube.

## 1. Calidad (automático)

- [ ] `pnpm lint`: Biome y `tsc` sin errores.
- [ ] `pnpm test`: todos los tests unitarios en verde.
- [ ] `pnpm build && pnpm test:e2e`: todos los E2E en verde (incluye axe AA en popup, opciones,
      panel y bienvenida, y la interfaz en inglés).
- [ ] Voz natural real (opcional, sin red no corre): `PIPER_E2E_DIR=<carpeta> npx playwright test tests/e2e/neural.spec.ts`.
- [ ] `pnpm release`: comprueba el manifest (MV3, permisos, iconos, `default_locale`, longitud
      de la descripción), crea `.output/lee-youtube-<versión>-chrome.zip` y su `.sha256`.

## 2. Revisión de permisos

| Permiso / host                        | ¿Se usa? | Dónde                                               | Alternativa más estrecha       |
| ------------------------------------- | -------- | --------------------------------------------------- | ------------------------------ |
| `storage`                             | Sí       | `src/lib/settings/store.ts`, `src/lib/debug.ts`     | —                              |
| `offscreen`                           | Sí       | `src/entrypoints/offscreen/`, `src/lib/offscreen/`  | —                              |
| `sidePanel`                           | Sí       | `src/entrypoints/sidepanel/`, popup → Transcripción | —                              |
| `*://*.youtube.com/*`                 | Sí       | content scripts `youtube*.content.ts`               | Ya es solo YouTube             |
| `https://bergamot.s3.amazonaws.com/*` | Sí       | `src/lib/translation/bergamot/model-store.ts`       | Ya es solo ese bucket          |
| ~~`scripting`~~                       | **No**   | —                                                   | Quitado en 1.0.0 (no se usaba) |

- [ ] Ningún permiso nuevo sin fila en esta tabla, justificación en `docs/store-listing.md` y
      texto en Opciones → Privacidad.
- [ ] Sin `host_permissions` a `<all_urls>`, sin `tabs`, sin `webRequest`.
- [ ] CSP: `script-src 'self' 'wasm-unsafe-eval'` (necesario para el WASM empaquetado); sin
      `unsafe-eval` ni scripts remotos.
- [ ] Las descargas de Hugging Face y jsDelivr son datos (modelos) con CORS: no necesitan permiso.

## 3. Privacidad

- [ ] Sin telemetría, analítica ni llamadas a servidores propios (`grep -rn "fetch(" src`: solo
      YouTube, modelos y recursos de la extensión).
- [ ] `PRIVACY.md` al día (fecha, versión, hosts) y publicada en la URL de la ficha.
- [ ] Opciones → Privacidad coincide con `PRIVACY.md`.

## 4. Accesibilidad (manual, 10 minutos)

- [ ] Popup, panel, opciones y bienvenida solo con teclado (Tab, flechas, Esc en diálogos).
- [ ] Lector de pantalla (NVDA o VoiceOver): el estado y los errores se anuncian.
- [ ] Zoom al 200 %: nada se corta ni se solapa.
- [ ] Tema oscuro: contraste correcto.
- [ ] Lighthouse (Accesibilidad) en `options.html` y `onboarding.html`: sin problemas críticos.

## 5. Idiomas

- [ ] Chrome en español y en inglés: popup, opciones, panel, bienvenida y nombre de la
      extensión en `chrome://extensions`.
- [ ] Cada clave nueva está en `es.ts` y en `en.ts` (el tipo lo exige; el test de i18n también).

## 6. Paquete y subida

- [ ] `version` de `package.json` subida (semver) y novedades escritas.
- [ ] Cargar `.output/chrome-mv3` sin empaquetar en un perfil limpio: se abre la bienvenida, no
      hay errores en `chrome://extensions`.
- [ ] Subir el `.zip` en el panel de desarrollador. **Firma:** Chrome Web Store firma el paquete
      al publicarlo; no hay que firmarlo en local (un `.crx` firmado solo hace falta para
      distribución fuera de la tienda).
- [ ] Guardar el `.sha256` junto a la versión (por ejemplo, en la release de GitHub) para
      comprobar que lo subido es lo construido.
- [ ] Ficha y capturas actualizadas (`docs/store-listing.md`).
