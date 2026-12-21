---

name: playwright
description: Tests de extremo a extremo de Lee YouTube con Playwright 1.66 y la extensión cargada en Chromium. Úsala al escribir o depurar tests en tests/e2e, el harness de fixtures, la página falsa de YouTube, pruebas de accesibilidad con axe o fallos de E2E en CI. Keywords: Playwright, E2E, extension, launchPersistentContext, service worker, extensionId, fixture, axe, fake YouTube.
---

# Playwright + extensión

## Harness vigente

- `tests/e2e/fixtures.ts`: `test` extendido con `userDataDir` (temporal por test), `context`
  (`launchPersistentContext` con `--load-extension`), `extensionId` (leído del service worker) y
  `relaunch()` (reabre el mismo perfil: simula cerrar Chrome).
- `tests/e2e/fake-youtube.ts`: página local que imita el reproductor de YouTube y sirve json3 reales.
- Usa la **build de producción**: `npx pnpm@10 build` antes de `npx pnpm@10 test:e2e`. El fixture
  falla con un mensaje claro si falta.
- `workers: 1`, `timeout: 30 s`, `retries: 1` solo en CI, `trace: 'retain-on-failure'`.
- `HEADED=1` para ver el navegador.

## Reglas

### Arranque

- `launchPersistentContext` con perfil temporal (las extensiones no funcionan en contextos normales).
- `channel: 'chromium'`: el headless nuevo admite extensiones.
- **No hardcodees el extension ID**: `extensionId` del fixture (host de la URL del service worker).
- Páginas de extensión: `page.goto(\`chrome-extension://${extensionId}/popup.html\`)`.

### Entorno controlado

- Nunca YouTube real: la página falsa con `context.route` intercepta las URL de YouTube y responde con
  `tests/fixtures/*`. Así el test no depende de red, cuentas ni cambios del DOM de YouTube.
- Fuerza fallos de proveedores (respuesta vacía, 403, timeout) para probar el orden de respaldo.
- Voz y traducción simuladas con los flags de `storage.local` (`fakeSpeech`, `fakeTranslation`):
  Playwright no tiene voces ni Translator API.
- `--autoplay-policy=no-user-gesture-required` ya está en el fixture para el `<video>`.

### Locators y esperas

- Por **rol y nombre accesible**: `page.getByRole('switch', { name: 'Leer en voz alta' })`.
  Sin selectores CSS de internals; `data-testid` solo si no hay rol posible.
- Aserciones que esperan solas (`await expect(locator).toHaveText(...)`); sin `waitForTimeout`.
- Para estados internos, `expect.poll(() => ...)` sobre algo observable (p. ej. un cue concreto
  hablado, no "N inicios").

### Accesibilidad

- `@axe-core/playwright` sobre popup, opciones (cada sección) y modales: cero violaciones con
  `.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])`. Revísalo en claro y en oscuro
  (`page.emulateMedia({ colorScheme })`).
- Recorrido solo con teclado en el popup (Tab, Shift+Tab, Space, Enter, Escape).

### Independencia

- Cada test con su perfil temporal (lo hace el fixture); no compartas estado entre tests.
- Un journey por test; si pasa de ~15 pasos, pártelo o bájalo a un test de componente.

### Journeys críticos (mantenerlos verdes)

1. Pista manual → lectura sincronizada.
2. Pista automática → segmentación y lectura.
3. Traducción activada → cues `[es] …` en orden y con caché al volver.
4. Sin subtítulos → estado vacío con acción.
5. Anuncio → pausa y reanuda.
6. Popup y opciones: ajustes persisten tras `relaunch()`.

### Depuración

- Fallo en CI: descarga el artefacto `extension-y-trazas` y abre `npx playwright show-trace <trace.zip>`.
- Local: `npx pnpm@10 test:e2e -g "traducción"` y `HEADED=1`.
- Logs del SW: `context.serviceWorkers()[0].on('console', ...)`.

## Anti-patrones

- `page.waitForTimeout(2000)` para "dar tiempo".
- Depender del orden de ejecución entre archivos.
- Probar en E2E lo que un unitario cubre (cortes del segmentador, migraciones).

## Legibilidad

Un E2E se lee como una historia de usuario: "abre el vídeo, activa la lectura, oye la primera
frase". Los detalles de arranque y de la página falsa viven en fixtures, no en el test.
