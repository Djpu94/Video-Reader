---

name: vitest
description: Tests unitarios y de componentes con Vitest 5 (happy-dom, fake-browser de WXT, @testing-library/preact) en Lee YouTube. Úsala al escribir, revisar o depurar tests en tests/unit, crear dobles (fakes), fixtures o usar timers falsos. Keywords: Vitest, unit test, describe, it, expect, vi.fn, fake timers, fakeBrowser, happy-dom, testing-library, fixtures.
---

# Vitest

## Configuración vigente (`vitest.config.ts`)

- `include: tests/unit/**/*.test.{ts,tsx}`; entorno `happy-dom` con URL `https://www.youtube.com/`.
- Plugin `WxtVitest()`: `browser.*` es el **fake-browser** de WXT (storage en memoria, runtime falso).
- `restoreMocks: true`.
- Ejecutar: `npx pnpm@10 test` (todo) o `npx pnpm@10 vitest run tests/unit/scheduler.test.ts -t "pausa"`.

## Dobles disponibles (reutiliza antes de crear)

| Archivo                                                        | Ofrece                                                                                                          |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `tests/unit/playback-fakes.ts`                                 | `FakeMedia`, `FakeAds`, `FakeSpeech` (registra `requests`, `cancels`), builder `cue(id, startMs, endMs, text?)` |
| `tests/unit/translation-fakes.ts`                              | `StubProvider`, `portPair()`, `freshDb()` (fake-indexeddb)                                                      |
| `tests/unit/ui-fixtures.ts`                                    | `VIDEO`, `TRACK_*`, estados `SUBTITLES[status]` y `PLAYBACK[status]` para vistas                                |
| `tests/unit/fixtures.ts`                                       | `fixtureText` / `fixtureJson` para `tests/fixtures/*` reales                                                    |
| `src/lib/speech/fake-speech.ts`, `src/lib/translation/fake.ts` | dobles de producción (también E2E)                                                                              |

## Reglas

### Qué testear

- **Comportamiento observable**, no implementación: qué cue se habla, qué mensaje se envía, qué ve el usuario.
- No mockees la unidad bajo test; dobla sus **dependencias** (reloj, media, voz, proveedores, storage, puertos).
- Funciones puras (parser json3, segmentador, `deriveStatus`, `routeFor`) directamente y sin DOM.

### Estructura

- Un archivo por módulo: `<subject>.test.ts(x)`.
- `describe` por unidad o comportamiento; `it` con una **frase en español** que se lea como
  especificación: `it('salta el cue si la traducción no llega antes de que termine')`.
- Arrange–Act–Assert separados por una línea en blanco; un comportamiento por test.
- `it.each` / `test.each` para tablas (idiomas, cortes del segmentador).
- Builders/fábricas con valores por defecto (`cue('c1', 1000, 2000)`) mejor que literales de 10 campos.
- Un `setup()` local por archivo que devuelve los dobles y helpers (`{ media, speech, step }`).

### Tiempo

- `vi.useFakeTimers()` en `beforeEach`; avanza con `await vi.advanceTimersByTimeAsync(ms)`
  (la versión async deja correr las promesas entre ticks).
- Avanza el vídeo con un helper `step(ms)` que mueve `media.currentTime`, avanza timers en pasos de
  50 ms y emite `timeupdate` (ver `setup()` en `scheduler.test.ts`); `afterEach(() => vi.useRealTimers())`.
- Nunca `setTimeout` real ni `sleep`.

### Navegador y DOM

- Storage: el fake-browser se resetea por test (`fakeBrowser.reset()` en `beforeEach` si el archivo lo usa).
- Componentes: `@testing-library/preact` — `render`, `screen.getByRole('switch', { name: /traducir/i })`,
  `fireEvent`/`userEvent`. Consulta **por rol y nombre accesible**, no por clase CSS.
- IndexedDB: `freshDb()`; nunca la global.

### Determinismo

- Sin red, sin timers reales, sin audio real, sin depender del orden de los tests.
- Si un test es intermitente, es un bug del test o del código: no se reintenta, se arregla.

### Snapshots

- No para lógica ni para DOM completo. Solo para salidas serializadas estables y pequeñas, si acaso.

### Cobertura

- Alta en `playback/`, `subtitles/`, `translation/`, `messaging/`, `settings/`.
- No persigas el 100 % en el cableado de entrypoints (lo cubren los E2E).

## Ejemplo (estilo de `scheduler.test.ts`)

```ts
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('Scheduler: sincronización básica', () => {
  it('lee cada frase cuando el vídeo llega a ella', async () => {
    const { media, speech, step } = setup();

    media.play();
    await step(1_050);

    expect(speech.requests.map((r) => r.text)).toEqual(['aaaaaaaaaa']);
  });
});
```

## Anti-patrones

- `expect(fn).toHaveBeenCalledTimes(3)` como única aserción de un comportamiento visible.
- Tests que comprueban campos privados.
- Fixtures inventadas cuando existe un json3 real en `tests/fixtures`.
- `any` en dobles: tipa los fakes con la interfaz real (`implements MediaLike`).

## Checklist

- [ ] El nombre del test describe el comportamiento en una frase.
- [ ] Un bug arreglado ⇒ test de regresión que fallaba antes.
- [ ] Sin tiempo real ni red.
- [ ] `pnpm test` verde y `pnpm lint` (los tests también se tipan).

## Legibilidad

Un test se lee como la especificación que protege. Si necesita un comentario para entenderse,
cambia el nombre del test o extrae el _setup_ a un builder con nombre.
