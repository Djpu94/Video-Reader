---

name: typescript
description: Convenciones de TypeScript estricto (tsc 7, exactOptionalPropertyTypes, noUncheckedIndexedAccess) para Lee YouTube. Úsala al escribir o revisar archivos .ts/.tsx, definir tipos, modelar estado o arreglar errores de tsc. Keywords: TypeScript, strict, no any, discriminated union, satisfies, exactOptionalPropertyTypes, type narrowing, tsconfig.
---

# TypeScript estricto

## Configuración vigente (`tsconfig.json`)

`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`,
`noFallthroughCasesInSwitch`, `verbatimModuleSyntax`, JSX de Preact. **No se relajan**: si una
opción molesta, el código está modelando mal algo.

`tsc --noEmit` corre dentro de `pnpm lint`. Alias `@/` → `src/`.

## Reglas

### Tipos de datos

- **Cero `any`.** En fronteras usa `unknown` y estrecha con Zod (`schema.safeParse`) o un type guard.
- **Uniones discriminadas** para estados y mensajes, con discriminante literal (`kind`, `type`, `op`, `phase`):

  ```ts
  type TranslateChunk =
    | { kind: 'translations'; translations: Translation[]; cached: number }
    | { kind: 'failed'; ids: string[]; reason: string }
    | { kind: 'unsupported'; from: string; to: string };
  ```
- `switch` exhaustivo con `never`:

  ```ts
  default: {
    const unreachable: never = chunk;
    throw new Error(`Chunk desconocido: ${JSON.stringify(unreachable)}`);
  }
  ```
- **Sin `enum`.** `as const` + unión de literales: `const TARGET_LANGS = ['es', 'en'] as const; type TargetLang = (typeof TARGET_LANGS)[number];`
- `satisfies` para catálogos y configuraciones: conserva literales y comprueba la forma
  (ver `MESSAGES` en `src/lib/messaging/protocol.ts`).
- Alias con significado cuando el primitivo es ambiguo: `type CueId = string`, `type Ms = number`.

### `exactOptionalPropertyTypes`

- `prop?: T` **no** acepta `undefined` explícito. Si el valor puede venir como `undefined`
  (p. ej. de `chrome.runtime.MessageSender`), declara `prop?: T | undefined`.
- Para no pasar claves undefined: `...(signal ? { signal } : {})`.
- `useRef<T | undefined>(undefined)` explícito en Preact.

### `noUncheckedIndexedAccess`

- `arr[0]` es `T | undefined`: desestructura y comprueba (`const [first] = cues; if (!first) return;`).
- Para `Record` usa `Map` cuando la clave es dinámica; las lecturas ya devuelven `T | undefined`.

### Nulos y aserciones

- **Prohibido `!`** (Biome `noNonNullAssertion: error`). Demuéstralo con un guard o cambia el tipo.
- `as` solo en fronteras ya validadas o para tipos de librerías mal tipadas, con comentario.
- `??` y `?.` sí; `||` para valores por defecto solo si `''`/`0` deben caer al default.

### Clases y módulos

- Campos privados con `#field` (privacidad real en runtime), como en `Scheduler` y `SystemSpeech`.
- `readonly` en propiedades que no cambian; `ReadonlyArray<T>` / `readonly T[]` en parámetros.
- `import type` para tipos (lo exige `verbatimModuleSyntax` + Biome `useImportType`).
- Tipos de retorno **anotados** en funciones exportadas; inferidos en privadas pequeñas.
- `type` para uniones/alias/derivados; `interface` para contratos de objetos implementables
  (`SubtitleProvider`, `SpeechProvider`, `TranslationProvider`).

### Genéricos

- Solo si conectan tipos de entrada y salida (`Handlers<T extends MessageTarget>`). Un genérico
  que aparece una sola vez en la firma sobra.
- Nombres descriptivos si hay más de uno: `<K extends MessageType>`, no `<T, U, V>`.

## Errores frecuentes de `tsc` y su arreglo

| Error                                                   | Causa habitual               | Arreglo                                           |
| ------------------------------------------------------- | ---------------------------- | ------------------------------------------------- |
| `undefined` no asignable a `string` en props opcionales | `exactOptionalPropertyTypes` | `prop?: string \| undefined` o spread condicional |
| `Object is possibly 'undefined'` tras `arr[i]`          | `noUncheckedIndexedAccess`   | Guard o desestructurar                            |
| `This import is never used as a value`                  | `verbatimModuleSyntax`       | `import type`                                     |
| Tipo de handler incompleto en `createRouter`            | Falta un mensaje del destino | Añadir el handler (el catálogo manda)             |

## Anti-patrones

- `// @ts-ignore` / `@ts-expect-error` sin explicación y sin issue.
- Barrels nuevos que reexportan todo (los existentes `contracts/index.ts` y `ui/components/index.ts` son la excepción acotada; ver `code-organization`).
- Tipos duplicados a mano de un schema Zod: usa `z.infer<typeof Schema>`.
- Funciones con firma `(...args: any[])`.

## Checklist

- [ ] `pnpm lint` sin errores de tipos.
- [ ] Sin `any`, `!`, `enum`, `@ts-ignore`.
- [ ] Uniones con `switch` exhaustivo.
- [ ] Tipos derivados de Zod, no duplicados.

## Legibilidad

Un tipo bien nombrado documenta mejor que un comentario. Si un tipo necesita explicación larga,
probablemente mezcla dos conceptos: pártelo en una unión con nombres.
