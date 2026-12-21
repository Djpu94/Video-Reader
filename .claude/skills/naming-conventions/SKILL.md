---

name: naming-conventions
description: Reglas de nombrado de Lee YouTube para archivos, tipos, funciones, variables, booleanos, mensajes del bus, claves i18n, clases CSS, tokens y tests. Úsala al crear o renombrar cualquier cosa o al revisar nombres en un PR. Keywords: naming, camelCase, PascalCase, kebab-case, file names, booleans, units, message types, i18n keys, test names.
---

# Nombrado

Idioma: **identificadores en inglés**; comentarios, textos de UI y nombres de test en **español**.

## Tabla de convenciones

| Constructo                | Convención                                    | Ejemplo real                                                 |
| ------------------------- | --------------------------------------------- | ------------------------------------------------------------ |
| Variables y funciones     | `camelCase`                                   | `remainingMs`, `migrateSettings()`                           |
| Booleanos                 | `is/has/should/can` + adjetivo                | `isPending`, `hasFiles`, `isTranslatable`                    |
| Tipos, interfaces, clases | `PascalCase`                                  | `SubtitleProvider`, `TranslationService`                     |
| Schemas Zod               | `<Tipo>Schema`                                | `CueSchema`, `OffscreenJobSchema`                            |
| Constantes de módulo      | `UPPER_SNAKE_CASE`                            | `SETTINGS_STORAGE_KEY`, `TARGET_LANGS`                       |
| Archivos TS               | `kebab-case.ts`                               | `cue-translator.ts`, `page-bridge.ts`                        |
| Componentes Preact        | `PascalCase.tsx`                              | `VoicePicker.tsx`, `TranslateControl.tsx`                    |
| Hooks                     | `use-<cosa>.ts` / `use<Cosa>()`               | `use-settings.ts` → `useSettings()`                          |
| Entrypoints WXT           | lo que exige WXT                              | `youtube.content.ts`, `youtube-main.content.ts`              |
| Tests unitarios           | `<subject>.test.ts(x)`                        | `scheduler.test.ts`                                          |
| Tests E2E                 | `<journey>.spec.ts`                           | `translation.spec.ts`                                        |
| Dobles de test            | `Fake<X>` / `Stub<X>`                         | `FakeMedia`, `StubProvider`                                  |
| Mensajes del bus          | `'<destino>/<acción-kebab>'`                  | `'content/enable-cc'`, `'ui/translation-progress'`           |
| Claves i18n               | `area.clave[.parte]` (camelCase por segmento) | `main.label`, `translate.target`, `notice.noSubtitles.title` |
| Tokens CSS                | `--vr-<rol>`                                  | `--vr-accent-fill`, `--vr-danger-text`                       |
| Clases CSS                | `kebab-case` con prefijo `vr-`                | `vr-btn`, `vr-modal-head`, `vr-notice-title`                 |

## Reglas

### Contenido del nombre

- **Unidades en el nombre** cuando el número tiene unidad: `startMs`, `timeoutMs`, `sizeBytes`,
  `progress` (0..1), `rate` (multiplicador). Nunca `time` o `size` a secas.
- Colecciones en plural (`cues`, `voices`); mapas con la relación (`voiceById`, `cuesByTrack`).
- Ids con sufijo `Id` (`videoId`, `trackId`, `cueId`, `voiceId`).
- Abreviaturas permitidas: `id`, `ms`, `url`, `api`, `lang`, `tts`, `cc`. El resto, completo.

### Verbos de funciones

| Verbo                                                 | Significa                                                                  |
| ----------------------------------------------------- | -------------------------------------------------------------------------- |
| `get`                                                 | lectura barata o de storage (`getSettings`)                                |
| `load` / `fetch`                                      | I/O lento o de red (`load(videoId, track)`)                                |
| `save` / `update` / `put`                             | escritura (`updateSettings`, `putMany`)                                    |
| `parse` / `segment` / `compute` / `derive` / `format` | puras (`parseJson3`, `deriveStatus`, `formatSpeed`)                        |
| `create` / `build`                                    | fabrican objetos (`createRouter`, `createJobServer`)                       |
| `ensure`                                              | idempotente: crea si falta (`ensureOffscreen`)                             |
| `watch` / `on`                                        | suscripción que devuelve un `unsubscribe` (`watchSettings`, `onUiMessage`) |
| `to` / `from`                                         | conversión (`toVoice`)                                                     |

### Booleanos

- Afirmativos: `isEnabled`, no `isNotDisabled`.
- En opciones, nombres con significado en lugar de banderas: `{ mode: 'live' }` mejor que `{ live: true }`
  cuando hay o puede haber más de dos estados.

### Prohibidos

- `data`, `info`, `item`, `obj`, `tmp`, `res`, `val`, `stuff`, `thing`.
- `manager`, `helper`, `handler` genéricos, `utils`, `common`, `misc`.
- Prefijo `I` en interfaces (`ICue`) y sufijo `Type` en tipos (`CueType`).
- Números en nombres (`cues2`, `newNewState`).

### Tests

- `describe('<Unidad>: <aspecto>')` y `it('<comportamiento en español>')`:
  `it('salta el cue cuando la traducción no llega a tiempo')`.

## Renombrar

- Renombra cuando el nombre miente: es la refactorización más barata y la de más retorno.
- Si cambia un nombre público (mensaje del bus, clave de storage, campo de contrato), es un cambio
  de contrato: migración o compatibilidad (ver `zod`, `chrome-storage`).

## Legibilidad

Un nombre debe permitir predecir el cuerpo sin leerlo. Si hay que abrir el archivo para saber qué
hace `process()`, el nombre está mal — y probablemente la función hace más de una cosa.
