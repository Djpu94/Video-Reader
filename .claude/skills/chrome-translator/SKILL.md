---

name: chrome-translator
description: Traducción local de subtítulos con la Translator API de Chrome y el respaldo Bergamot (WASM) en Lee YouTube. Úsala al tocar src/lib/translation/, detección de idioma, disponibilidad y descarga de modelos, caché de traducciones o la UI "Traducir a…". Keywords: Translator API, LanguageDetector, Bergamot, translation, availability, downloadable, offline, cache, fallback, batch.
---

# Traducción local

## Arquitectura vigente

```text
youtube.content.ts ── CueTranslator (cue-translator.ts) ── runOffscreenJob('translate') ──▶ offscreen
   └ scheduler (patchCues / isPending)                                                     └ TranslationService (service.ts)
                                                                                              ├ TranslationCache (db.ts, Dexie)
                                                                                              ├ ChromeTranslatorProvider (chrome-translator.ts)
                                                                                              └ BergamotProvider (bergamot/provider.ts → engine.ts, model-store.ts)
popup/opciones ── TranslateControl ── useTranslationStatus ── prepare (gesto del usuario)
```

## Reglas

### Disponibilidad y descarga

- Siempre `availability()` antes de `create()`. Mapeo del proyecto:
  `available → 'ready'`, `downloadable | downloading → 'downloadable'`, `unavailable → 'no'`.
- `Translator.create()` que **descarga** requiere activación de usuario: se hace desde popup u
  opciones (`prepare`), con `monitor` para el progreso. El offscreen solo traduce cuando el par ya está `ready`.
- `create()` puede lanzar `NotAllowedError`/`NotSupportedError`: estado claro en la UI con acción siguiente.
- La API puede no existir en el offscreen o en Chromium de Playwright: `globalTranslator()` devuelve
  `undefined` y el servicio pasa al siguiente proveedor.

### Enrutado de proveedores

- `TranslationService` ordena candidatos: primero los `ready`, luego los `downloadable`; si uno
  responde `'no'` o falla el lote entero, pasa al siguiente.
- Bergamot: par directo si existe; si no, **pivote por inglés** (`routeFor`). Modelos desde el
  registro de S3, verificados por SHA-256 y guardados en Dexie (`ModelStore`).
- Misma interfaz `TranslationProvider` para todos; devuelve `string[]` **en el mismo orden** y
  longitud que la entrada. Nada de `undefined` silenciosos.

### Lotes, ventana y reintentos

- Modo completo: placeholders vacíos con los tiempos originales; un _pump_ cada 1 s traduce la
  ventana `[t − 2 s, t + 60 s]` (máximo 60 cues por trabajo, lotes de 16 dentro del servicio).
- Fallo de lote ⇒ reintento cue a cue; hasta 3 intentos por cue; luego el original.
- Modo live (DOM): cada lote se traduce y se añade.
- Par no soportado ⇒ pasar los originales (no bloquear la lectura).
- **Nunca** bloquees la reproducción esperando traducción: `isPending(cue)` espera dentro de la
  ventana del cue y lo salta cuando termina.

### Caché

- Dexie, clave `[videoId+trackId+targetLang+cueId]`; válida solo si `sourceText` coincide.
- Volver a ver un vídeo usa la caché (hay test). Log de depuración: "N frases desde la caché".
- Los cues traducidos son `source: 'translated'` con los **tiempos originales** y pasan por el mismo
  scheduler y la misma política de ajuste.

### Idioma

- Idioma de la pista primero; `LanguageDetector` solo si la pista es `und`.
- `sameLang(a, b)` compara idioma base (`es-419` ≈ `es`): no traduzcas a sí mismo.
- Destinos ofrecidos: `TARGET_LANGS` en `langs.ts`.

### Privacidad

- Nada de texto sale del equipo. La única red es la descarga de modelos (registro de Bergamot o
  los packs de Chrome). No añadas APIs de traducción en la nube.

### UI

- Copy llano: "Traducir a francés", "Descargando idioma… 42 %", "Listo sin conexión".
  Nunca nombres de API ("Bergamot", "Translator API") en la interfaz.

## Tests

- Proveedores con dobles: `tests/unit/translation-providers.test.ts`.
- Enrutado y fallback cuando el primero responde `'no'`: `translation-service.test.ts`.
- Ventana, reintentos y caché: `cue-translator.test.ts` (con `fake-indexeddb`).
- E2E con `fakeTranslation` (`[es] texto`): `tests/e2e/translation.spec.ts`.
- Offline real: prueba manual documentada en el README.

## Legibilidad

Cada pieza responde a una pregunta: el servicio "¿quién traduce esto?", el proveedor "¿cómo?",
el `CueTranslator` "¿qué y cuándo?". Si una función responde a dos, pártela.
