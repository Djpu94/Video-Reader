---

name: dexie-opfs
description: Convenciones de IndexedDB con Dexie 4 y de OPFS para cachés, traducciones y modelos en Lee YouTube. Úsala al definir o cambiar el esquema de la base de datos, escribir migraciones, guardar blobs grandes (modelos de traducción o voz) o gestionar cuota. Keywords: Dexie, IndexedDB, OPFS, schema version, migration, upgrade, compound index, cache, quota, fake-indexeddb.
---

# Dexie + OPFS

## Estado vigente

`src/lib/translation/db.ts` define `VideoReaderDB` (nombre `video-reader`):

| Tabla          | Clave / índices                                              | Uso                                            |
| -------------- | ------------------------------------------------------------ | ---------------------------------------------- |
| `translations` | `[videoId+trackId+targetLang+cueId]`, `videoId`, `createdAt` | Caché de cues traducidos (valida `sourceText`) |
| `modelFiles`   | `url`, `savedAt`                                             | Modelos de Bergamot verificados por SHA-256    |
| `kv`           | `key`                                                        | Registro de modelos cacheado (fresco 7 días)   |

Acceso con nombre: `TranslationCache.getMany / putMany`, `ModelStore.hasFiles / getFiles`.
OPFS: **planificado** para pesos de voz Piper (ver `piper-onnx`).

## Reglas

### Esquema y versiones

- Una base de datos para la extensión (`video-reader`); tablas por dominio.
- **Declara cada versión** con `this.version(N).stores({...})`; Dexie las aplica en orden.
- Nunca edites una versión publicada: añade `version(N + 1)` con el cambio y, si transforma
  datos, `.upgrade(tx => ...)`.
- No borres versiones antiguas que tengan `upgrade`: la cadena es la historia de la base.
- **Nunca borres datos del usuario en una migración**; las cachés regenerables sí pueden limpiarse
  (dilo en un comentario).
- Indexa solo lo que filtras u ordenas (`videoId` para limpiar por vídeo, `createdAt` para LRU).
  Cada índice extra encarece las escrituras.

### Claves de caché

- La clave incluye todo lo que cambia el resultado: `videoId + trackId + targetLang + cueId`.
- Además guarda el dato de entrada (`sourceText`) y descarta la entrada si no coincide: protege
  contra pistas que cambian sin cambiar ids.
- Si cambia el formato del valor, sube la versión de la tabla o incluye una versión en la clave.

### Escrituras y lecturas

- Lotes: `bulkGet` / `bulkPut`, nunca un `put` por cue en un bucle.
- Transacciones (`db.transaction('rw', [a, b], ...)`) para escrituras en varias tablas.
- Sin arrays gigantes en un solo registro; trocea por cue o por archivo.
- Blobs grandes (modelos) → `Blob`/`ArrayBuffer` en Dexie hasta ~decenas de MB; para >50 MB y
  lectura en streaming, OPFS (`navigator.storage.getDirectory()`), con metadatos en Dexie.

### Cuota

- Guarda `createdAt`/`updatedAt` y aplica LRU cuando `navigator.storage.estimate()` se acerque al límite.
- Captura `QuotaExceededError` y muéstralo con acción clara ("Liberar espacio" en opciones).
- Pide `navigator.storage.persist()` solo tras una acción explícita (descargar un modelo).

### Contextos

- La base vive en el **origen de la extensión**: offscreen, popup y opciones la comparten; el content
  script **no** (corre en el origen de YouTube). El content script pide datos por mensajes/trabajos.

### Tests

- `fake-indexeddb` inyectado por opciones del constructor:
  `new VideoReaderDB(name, { indexedDB, IDBKeyRange })`; nombre único por test (`freshDb()` en
  `tests/unit/translation-fakes.ts`). No parchees globales.

## Anti-patrones

- `db.table('translations').where(...)` disperso por el código: usa el repositorio.
- Migraciones que dependen de código de la app que puede cambiar (copia la lógica al `upgrade`).
- Abrir la base desde el content script.

## Legibilidad

El archivo de la base se lee como una historia de versiones; los repositorios (`TranslationCache`,
`ModelStore`) se leen como frases del dominio: `cache.getMany(videoId, trackId, lang, cues)`.
