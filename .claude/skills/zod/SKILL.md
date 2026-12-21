---

name: zod
description: Validación en tiempo de ejecución y contratos con Zod 4 en Lee YouTube. Úsala al definir o cambiar mensajes del bus, settings, contratos de media (Cue, Track, Voice), trabajos del offscreen o al leer datos externos (YouTube, storage, red). Keywords: Zod, schema, safeParse, discriminatedUnion, z.infer, validation, contract, migration.
---

# Zod

## Dónde hay schemas hoy

| Contrato                                    | Archivo                                      |
| ------------------------------------------- | -------------------------------------------- |
| `Cue`, `Track`, `Voice`                     | `src/lib/contracts/media.ts`                 |
| Catálogo de mensajes (petición + respuesta) | `src/lib/messaging/protocol.ts` (`MESSAGES`) |
| Puente MAIN ↔ isolated                      | `src/lib/messaging/page-bridge.ts`           |
| Settings versionados                        | `src/lib/settings/schema.ts` + `migrate.ts`  |
| Trabajos del offscreen                      | `src/lib/offscreen/jobs.ts`                  |
| Traducción (payload/chunks/progreso)        | `src/lib/translation/protocol.ts`            |

## Reglas

### Definición

- **Un schema por contrato**; exporta el schema y el tipo inferido con el mismo nombre base:

  ```ts
  // src/lib/contracts/media.ts (resumido)
  export const CueSchema = z
    .object({
      id: z.string().min(1),
      startMs: z.number().int().nonnegative(),
      endMs: z.number().int().nonnegative(),
      text: z.string(),
      lang: z.string().min(1),
      source: CueSourceKindSchema, // 'manual' | 'auto' | 'translated' | 'file'
    })
    .refine((c) => c.endMs >= c.startMs, { message: 'endMs debe ser >= startMs', path: ['endMs'] });
  export type Cue = z.infer<typeof CueSchema>;
  ```
- `z.enum([...])` es la forma correcta de un conjunto de literales en un schema (no es un `enum` de TS).
- Nunca dupliques a mano un tipo que ya define un schema.
- `z.discriminatedUnion('kind' | 'type' | 'op', [...])` para mensajes, chunks y estados.
- Restricciones en el schema, no en el consumidor: `.min(0).max(1)` para progreso, `.max(500)` para lotes.
- `.default()` cuando hay un valor sensato; `.optional()` cuando la ausencia significa algo.
- Schemas largos → piezas con nombre (`TranslateOpSchema`, `PrepareOpSchema`) y se componen.

### Uso

- **`safeParse` en fronteras** (bus, `postMessage`, storage, respuestas de YouTube, registro de
  Bergamot). Registra (`console.warn`) y responde un error tipado; **no lances** dentro de un listener.
- `parse` solo donde un fallo es un bug del programa (p. ej. validar el resultado de `updateSettings`).
- `z.unknown()` solo si se estrecha después; los payloads de `tts` aún son `unknown` hasta el prompt 6.
- Validación cruzada con `.refine`/`.superRefine` y `path` para que el error caiga en el campo
  correcto (como `endMs >= startMs` en `CueSchema`).
- `z.coerce.number()` solo para strings de URL/query (`?fake=1`).

### Evolución de contratos

- Los contratos **solo crecen con campos opcionales**. Romper uno exige justificarlo por escrito
  en el PR (regla del README).
- Settings: cambiar la forma ⇒ `SETTINGS_SCHEMA_VERSION + 1` y una entrada en `MIGRATIONS`
  (`src/lib/settings/migrate.ts`). `migrateSettings` **nunca lanza**: campo inválido ⇒ su default,
  sin perder el resto.
- Mensajes: añadir uno ⇒ entrada en `MESSAGES` con schema de petición y de respuesta;
  TypeScript obligará a añadir el handler en el router de su destino.

### Errores

- Traduce issues de Zod a mensajes de dominio antes de llegar a la UI. El usuario nunca ve
  `Expected string, received number`.
- `z.prettifyError(error)` / `error.issues` solo en logs de depuración.

## Anti-patrones

- `as Cue` sobre datos sin validar.
- Un schema gigante con 30 campos sin agrupar.
- `.passthrough()`/`.loose()` para "no romper": oculta datos que nadie valida.
- Validar dos veces el mismo dato en el mismo contexto.

## Checklist

- [ ] Schema + `z.infer` exportados juntos.
- [ ] `safeParse` en cada entrada externa nueva.
- [ ] Cambio de settings ⇒ versión + migración + test en `tests/unit/settings.test.ts`.
- [ ] Mensaje nuevo ⇒ test de router en `tests/unit/bus.test.ts`.

## Legibilidad

Un schema es documentación ejecutable: debe leerse de arriba abajo como la especificación del
contrato. Si no se entiende de un vistazo, pártelo en piezas con nombre.
