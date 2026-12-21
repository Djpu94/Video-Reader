---

name: testing-strategy
description: Pirámide de tests de Lee YouTube y qué cubrir en cada nivel (unitario, contrato, componente, E2E, manual). Úsala al decidir dónde va un test, qué falta por cubrir en una feature, cómo testear un bug o cómo validar algo que el CI no puede ejecutar (voz real, modelos offline). Keywords: test strategy, test pyramid, unit, contract test, component test, integration, E2E, regression, fixtures, coverage, manual test.
---

# Estrategia de tests

## Pirámide

| Nivel              | Qué cubre                                           | Herramienta / dónde               | Ejemplos                                                                              |
| ------------------ | --------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------- |
| Unitario           | Lógica pura y máquinas de estado                    | Vitest · `tests/unit`             | `json3`, `segmenter`, `language`, `scheduler`, `volume`, `migrate`, `routeFor`        |
| Contrato           | Cada implementación cumple su interfaz y su schema  | Vitest con dobles                 | proveedores de subtítulos, `ChromeTranslatorProvider`, `BergamotProvider`, bus/router |
| Integración        | Varias piezas reales juntas con bordes falsos       | Vitest + happy-dom + fake-browser | `orchestrator`, `cue-translator` + Dexie falsa, `offscreen-jobs` con `portPair()`     |
| Componente         | Cada **estado** de cada vista                       | Vitest + Testing Library          | `popup-view`, `options-view`, `voice-ui`, `translate-control`                         |
| E2E                | 3–6 journeys críticos con la extensión real         | Playwright · `tests/e2e`          | lectura sincronizada, traducción, popup + axe, persistencia                           |
| Manual documentado | Lo que CI no puede: voces reales, modelos y offline | README                            | prueba offline de traducción                                                          |

## Reglas

### Dónde va un test

1. ¿Se puede reproducir con una función pura? → **unitario**.
2. ¿Depende de una interfaz con varias implementaciones? → **contrato** para cada una.
3. ¿Es la coordinación de piezas (tiempos, reintentos, caché)? → **integración** con dobles en los bordes.
4. ¿Es lo que ve el usuario en un estado concreto? → **componente**.
5. ¿Solo falla con la extensión cargada (permisos, contextos, manifest)? → **E2E**.
   Elige siempre **el nivel más bajo** que reproduce el comportamiento.

### Bugs

- Todo bug arreglado lleva un **test de regresión** que fallaba antes del arreglo, en el nivel más bajo posible.

### Qué no testear

- Las APIs de Chrome en sí: testea **tu mapeo** (p. ej. `availability` → `'ready' | 'downloadable' | 'no'`).
- Detalles privados (campos `#`, orden interno de llamadas sin efecto visible).
- DOM completo por snapshot: afirma roles, nombres y texto.

### Datos

- Fixtures **reales** (`tests/fixtures/json3/*.json`, `player-response-multi.json`,
  `transcript-response.json`) antes que datos inventados.
- Builders con defaults para el resto (`cue(id, startMs, endMs)`).

### Dobles

- Bordes doblados: tiempo (timers falsos + `FakeMedia`), voz (`FakeSpeech`), traducción
  (`StubProvider`, `FakeTranslationProvider`), storage (fake-browser), IndexedDB (`fake-indexeddb`),
  puertos (`portPair()`).
- Los dobles implementan la **interfaz real** (`implements MediaLike`) para que TypeScript avise si cambia.

### Criterios por feature (definición de hecho)

- [ ] Unitarios de la lógica nueva, incluidos casos límite (vacío, idioma `und`, fallo, cancelación).
- [ ] Contrato si hay implementación nueva de una interfaz.
- [ ] Test de componente por cada estado de UI nuevo.
- [ ] E2E solo si se añade o cambia un journey crítico.
- [ ] Prueba manual documentada si depende de algo que CI no tiene.
- [ ] `pnpm lint`, `pnpm test`, `pnpm build`, `pnpm test:e2e` verdes.

### Rendimiento y latencia

- Criterios medibles (cambio de velocidad audible < 1 s; primera frase neuronal < 1,5 s) se
  verifican con tests de tiempo simulado cuando dependen de nuestra lógica, y con benchmark manual
  documentado cuando dependen del motor.

### Cobertura

- Guía, no objetivo. Lógica de `playback/`, `subtitles/`, `translation/`, `messaging/`, `settings/`
  sin cubrir es un comentario de review; el cableado de entrypoints lo cubren los E2E.

## Legibilidad

Cada test dice qué protege y por qué existe. Si dos tests parecen iguales, uno de los dos está en
el nivel equivocado; si un E2E prueba un corte del segmentador, bájalo a unitario.
