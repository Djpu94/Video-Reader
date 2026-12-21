---

name: code-organization
description: Mantén cada feature de Lee YouTube en pocos archivos cohesionados y evita decenas de archivos por feature. Úsala al añadir una feature, decidir dónde vive un código nuevo, partir un archivo que creció o revisar un PR que crea muchos archivos. Keywords: code organization, vertical slice, colocation, file count, feature folder, cohesion, barrel, utils, module boundaries.
---

# Pocos archivos, mucha cohesión

Objetivo: entender una feature abriendo **uno o dos archivos**, no navegando un árbol.
Menos archivos no significa archivos gigantes: cada archivo tiene un nombre que cabe en la cabeza
y una sola razón para cambiar.

## Estructura vigente

```text
src/entrypoints/          composition roots (cablean, no deciden)
src/lib/<dominio>/        un dominio = una carpeta: contracts, messaging, settings, subtitles,
                          speech, playback, translation, offscreen, ui, i18n, youtube
src/lib/<dominio>/<sub>/  solo cuando el dominio tiene variantes reales:
                          subtitles/providers/, translation/bergamot/, ui/components/, ui/voice/
tests/unit/<subject>.test.ts    tests/e2e/<journey>.spec.ts    tests/fixtures/
```

## Regla por defecto: un archivo por unidad con nombre de dominio

Un archivo contiene **sus tipos, su lógica y su export**. Ejemplos reales:

| Archivo                  | Una responsabilidad                        |
| ------------------------ | ------------------------------------------ |
| `subtitles/segmenter.ts` | cortar palabras auto en frases             |
| `subtitles/json3.ts`     | parsear el formato json3                   |
| `playback/volume.ts`     | ducking / doblaje del volumen del vídeo    |
| `translation/langs.ts`   | idiomas soportados y comparación           |
| `translation/service.ts` | elegir proveedor, caché, lotes, reintentos |

Los tipos que solo usa ese módulo viven **dentro** de ese archivo. Un tipo pasa a
`src/lib/contracts/` solo cuando cruza contextos o lo implementan varios módulos.

## Cuándo partir un archivo

Parte cuando se cumple **alguna**:

- supera ~250 líneas **y** tiene partes que se entienden por separado;
- tiene **2+ razones independientes para cambiar** (p. ej. descarga de modelos vs. inferencia);
- un consumidor importa una parte y arrastra dependencias pesadas que no usa (WASM, Dexie).

Parte **por responsabilidad**, nunca por tipo de código. ✅ `model-store.ts` + `engine.ts` +
`provider.ts`. ❌ `types.ts` + `constants.ts` + `helpers.ts`.

## Cuándo una carpeta

Solo si la feature tiene **≥3 archivos con responsabilidades distintas** o variantes de una
misma interfaz (`subtitles/providers/{capture,transcript,dom}.ts`). Una carpeta con un archivo sobra.

## Prohibido por defecto

- `utils.ts`, `helpers.ts`, `constants.ts`, `types.ts` creados por reflejo.
  (`src/lib/util/` existe solo para primitivas genéricas de verdad — `async.ts`, `channel.ts` — y no
  admite lógica de dominio.)
- **Barrels nuevos** (`index.ts` que reexporta). Los existentes (`contracts/index.ts`,
  `ui/components/index.ts`) son APIs públicas pequeñas y estables; no añadas más.
- Una carpeta por clase o por componente.
- Archivos de una línea que reexportan o envuelven otra función sin añadir nada.

## Reglas de decisión (en orden)

1. ¿Es una función pequeña que solo usa este módulo? → **dentro del archivo**, sin exportar.
2. ¿Lo usan 2 módulos? → que uno lo exporte y el otro lo importe. **Duplicar** también vale.
3. ¿Lo usan 3+ módulos de dominios distintos? → muévelo al dominio dueño, o a `util/` si es genérico.
4. ¿Es un adaptador de una interfaz? → un archivo por adaptador junto a sus hermanos.
5. ¿Es UI? → componente compartido en `ui/components/` solo si lo usan popup **y** opciones; si no,
   junto a su feature (`ui/translation/TranslateControl.tsx`).

## Tamaño de un PR de feature

- Una feature típica: 1–3 archivos de `lib/`, 0–2 de UI, cambios en 1–2 entrypoints, 1–2 tests.
- > 8 archivos nuevos en una feature es una señal: revisa si hay archivos que se pueden inlinar.

## Prueba de fuego

"¿Puedo borrar este archivo e inlinar su contenido en su único consumidor sin que éste sea más
difícil de leer?" Si sí, el archivo sobra.

## Checklist

- [ ] Cada archivo nuevo tiene nombre de dominio, no de tipo de código.
- [ ] Ningún archivo nuevo de <30 líneas con un solo consumidor.
- [ ] Ningún barrel nuevo; imports directos al archivo concreto.
- [ ] Entrypoints sin lógica nueva de dominio.

## Legibilidad

La estructura de carpetas debe contar qué hace la extensión (subtítulos, voz, traducción), no
cómo está hecha (servicios, helpers, tipos). Si al ver el árbol no se adivina la feature, se ha
organizado por tipo en vez de por dominio.
