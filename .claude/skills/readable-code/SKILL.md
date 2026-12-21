---

name: readable-code
description: Reglas base de legibilidad para todo el código de Lee YouTube. Úsala al escribir, refactorizar o revisar cualquier archivo, y como criterio de desempate entre otras skills. Keywords: readability, clean code, naming, small functions, comments, complexity, guard clauses, human-first.
---

# Código legible para humanos

El código se lee muchas más veces de las que se escribe. Optimiza para la próxima persona que
abra el archivo sin contexto (incluido tú dentro de tres meses), no para el compilador ni para
ahorrar líneas.

## Principios

1. **Predecible por la firma.** Alguien que no conoce el módulo debe adivinar qué hace una
   función leyendo solo su nombre, sus parámetros y su tipo de retorno.
2. **Un nivel de abstracción por función.** Orquestar (`loadTrack → segment → schedule`) y
   manipular detalles (`cue.text.replace(...)`) no conviven en el mismo cuerpo.
3. **Lo explícito gana a lo ingenioso.** Si hay que pararse a descifrarlo, reescríbelo.
4. **Lo local gana a lo global.** El estado, los tipos y los helpers viven lo más cerca posible
   de quien los usa.

## Reglas

### Nombres

- Dicen el **qué**, no el **cómo**: `remainingMs`, `isCueVisible`, `pendingTranslations`.
- Unidades en el nombre: `startMs`, `timeoutMs`, `sizeBytes`, `rate` (multiplicador).
- Detalle completo en `naming-conventions`.

### Funciones

- Retorno temprano (_guard clauses_) en lugar de `if` anidados.
- ~40 líneas es una señal para extraer, no una ley. Extrae cuando el bloque tiene un nombre
  natural ("chooseVoice", "buildRetryBatch").
- Máximo ~3 parámetros posicionales; a partir de ahí, un objeto de opciones con nombre.
- **Prohibidos los booleanos posicionales**: `speak(cue, true, false)` → `speak(cue, { interrupt: true })`.
- Funciones puras siempre que se pueda; el I/O (storage, mensajes, red) en los bordes.

### Flujo

- Sin ternarios anidados. Sin `&&`/`||` como sentencia (`ok && doThing()`).
- `switch` exhaustivo sobre uniones discriminadas (ver `typescript`).
- Async: `await` lineal; nada de cadenas `.then().then()` salvo para encolar en una promesa.
- Cancelación con `AbortSignal` explícito, como en `SubtitleProvider.load(videoId, track, signal)`.

### Comentarios

- Solo para el **por qué** (restricciones del navegador, bugs de Chrome, decisiones de producto):

  ```ts
  // Chrome corta la utterance si se llama a speak() justo tras cancel(): deja un tick.
  ```
- Si un comentario explica **qué** hace un bloque, conviértelo en una función con ese nombre.
- JSDoc corto (`/** ... */`) en exports públicos cuando el nombre no basta: unidades, invariantes,
  quién llama. Ver `src/lib/contracts/providers.ts` como referencia de tono.
- Los comentarios se escriben en español; los identificadores, en inglés.

### Errores

- Falla pronto y con un mensaje que diga qué hacer:
  `throw new Error('Falta la build: ejecuta `pnpm build`antes de`pnpm test:e2e`.')`.
- Errores de dominio con código (`BusError`, `JobError`) cuando el llamador debe decidir según el tipo.
- Nunca `catch {}` silencioso salvo en caminos _best effort_ documentados (con comentario del porqué).

### Abstracción

- Regla de tres: duplica dos veces; abstrae a la tercera cuando el patrón ya es evidente.
- Una interfaz existe porque hay ≥2 implementaciones reales o un doble de test necesario
  (`SpeechProvider` → `SystemSpeech` + `FakeSpeech`). No antes.
- Nada de capas "por si acaso" (`AbstractBaseProviderFactory`).

### Tamaño

- > 250 líneas por archivo o >40 por función son **señales** para revisar, no leyes.
  `scheduler.ts` (~475) es aceptable porque es una sola máquina de estados cohesionada.

## Anti-patrones

| Evita                                   | Prefiere                                                   |
| --------------------------------------- | ---------------------------------------------------------- |
| `utils.ts`, `helpers.ts`, `manager.ts`  | Archivo con nombre de dominio: `segmenter.ts`, `volume.ts` |
| `handleStuff()` que hace tres cosas     | Tres funciones con verbo concreto                          |
| `// incrementa el contador`             | Nada, o el porqué                                          |
| `data`, `info`, `obj`, `res2`           | `trackList`, `cueBatch`, `translated`                      |
| Estado mutable compartido entre módulos | Estado privado (`#field`) + métodos                        |
| `any` para "salir del paso"             | `unknown` + narrowing o Zod                                |

## Checklist de revisión

- [ ] ¿Puedo explicar cada función en una frase sin "y"?
- [ ] ¿Algún comentario describe el _qué_? → renombrar/extraer.
- [ ] ¿Hay booleanos posicionales o >3 parámetros?
- [ ] ¿Hay anidamiento >2 niveles que un retorno temprano aplanaría?
- [ ] ¿Algún nombre genérico (`data`, `handle`, `process`)?
- [ ] ¿Los errores dicen qué hacer al que los lee?

## Legibilidad

La prueba final: alguien que no conoce el módulo predice qué hace una función leyendo solo su
nombre y su firma, y el cuerpo confirma la predicción sin sorpresas.
