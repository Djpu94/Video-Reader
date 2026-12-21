# Skills del proyecto (Lee YouTube)

Skills para agentes de código (Claude Code, Cursor…) en formato `SKILL.md`: frontmatter YAML
(`name`, `description`) + Markdown. Claude Code las carga desde `.claude/skills/` **bajo demanda**:
el agente solo ve la `description` hasta que la tarea encaja; entonces lee el cuerpo.

- Descripciones en español con _keywords_ en inglés (para que el enrutado las active bien).
- Cuerpos en español; identificadores y código en inglés; comentarios del código en español.
- Todas heredan **`readable-code`**: el código se lee muchas más veces de las que se escribe.

## Catálogo

| Skill                | Cuándo se activa                                                        |
| -------------------- | ----------------------------------------------------------------------- |
| `readable-code`      | Siempre que se escribe, refactoriza o revisa código (constitución).     |
| `typescript`         | `.ts/.tsx`, tipos, errores de `tsc`.                                    |
| `wxt-manifest-v3`    | Entrypoints, service worker, offscreen, permisos, manifest, mensajería. |
| `preact`             | Componentes, hooks, estado de popup/opciones.                           |
| `zod`                | Contratos, mensajes, settings, datos externos.                          |
| `web-speech`         | `speechSynthesis`, voces del sistema.                                   |
| `piper-onnx`         | Voz neuronal local (planificado, prompt 6).                             |
| `chrome-translator`  | Translator API, LanguageDetector, Bergamot.                             |
| `chrome-storage`     | `storage.sync/local`, settings, migraciones.                            |
| `dexie-opfs`         | IndexedDB (Dexie), cachés, modelos, OPFS.                               |
| `vitest`             | Tests unitarios, dobles, timers falsos.                                 |
| `playwright`         | E2E con la extensión cargada.                                           |
| `biome`              | Lint y formato.                                                         |
| `github-actions`     | CI.                                                                     |
| `paddle-licensing`   | Premium, checkout y licencias (planificado).                            |
| `code-organization`  | Dónde vive el código; pocos archivos por feature.                       |
| `naming-conventions` | Nombres de archivos, tipos, funciones, tests, mensajes.                 |
| `ui-ux-design`       | Tokens, accesibilidad, copy, estados de UI.                             |
| `testing-strategy`   | Qué nivel de test cubre qué.                                            |
| `agent-loop-guard`   | Sesiones largas, reintentos, ahorro de tokens.                          |

## Composición típica

| Tarea                               | Skills                                                                             |
| ----------------------------------- | ---------------------------------------------------------------------------------- |
| Añadir un proveedor de subtítulos   | wxt-manifest-v3 · typescript · zod · code-organization · testing-strategy · vitest |
| Nueva pantalla o sección de UI      | preact · ui-ux-design · typescript · testing-strategy · playwright                 |
| Cambiar el planificador (scheduler) | readable-code · typescript · testing-strategy · vitest                             |
| Voz neuronal                        | piper-onnx · web-speech · wxt-manifest-v3 · dexie-opfs                             |
| Nuevo ajuste de usuario             | zod · chrome-storage · preact · naming-conventions                                 |
| CI roto                             | github-actions · biome · vitest · playwright · agent-loop-guard                    |
| Refactor grande                     | readable-code · code-organization · naming-conventions                             |

## Mapa rápido del proyecto

```text
src/entrypoints/   background.ts · youtube.content.ts · youtube-main.content.ts · popup/ · options/ · offscreen/
src/lib/<dominio>/ contracts · messaging · settings · subtitles · speech · playback · translation · offscreen · ui · i18n · youtube
tests/unit/        Vitest (happy-dom + fake-browser de WXT)   tests/e2e/  Playwright   tests/fixtures/  json3 reales
```

Comandos: `npx pnpm@10 lint` · `npx pnpm@10 test` · `npx pnpm@10 build` · `npx pnpm@10 test:e2e` (tras build).

## Mantenimiento

- Una skill = una preocupación. Si el `SKILL.md` pasa de ~150 líneas, mueve detalle a
  `references/<tema>.md` y deja en `SKILL.md` las reglas y el checklist.
- Si una regla contradice el código real, **gana el código** hasta que un PR cambie ambos.
- Las secciones "Planificado" describen intención, no código existente: verifica antes de citarlas.
