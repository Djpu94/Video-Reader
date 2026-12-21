---

name: chrome-storage
description: Uso de chrome.storage (sync/local/session) para ajustes y estado ligero en Lee YouTube. Úsala al añadir o leer ajustes, migrar el esquema de settings, sincronizar entre contextos o decidir entre storage.sync, storage.local e IndexedDB. Keywords: chrome.storage, storage.sync, storage.local, settings, schemaVersion, migration, quota, onChanged.
---

# chrome.storage

## Estado vigente

| Qué                                                     | Dónde             | Archivo                                      |
| ------------------------------------------------------- | ----------------- | -------------------------------------------- |
| Settings del usuario (una clave `settings`, versionada) | `storage.sync`    | `src/lib/settings/{schema,migrate,store}.ts` |
| Flags de depuración (`fakeSpeech`, `fakeTranslation`)   | `storage.local`   | `src/lib/debug.ts`                           |
| Traducciones, modelos de Bergamot                       | IndexedDB (Dexie) | `src/lib/translation/db.ts`                  |

API pública (`src/lib/settings/store.ts`): `getSettings()`, `updateSettings(patch)`,
`resetSettings()`, `watchSettings(cb)`, `saveMigratedSettings()` (al instalar/actualizar).
Rangos ajustables por la persona: `USER_RANGES` en `schema.ts` (popup, opciones y atajos).
Importa del archivo concreto (`settings/schema`, `settings/store`, `settings/migrate`): no hay barrel.
En UI: `useSettings()` (optimista, debounce, escrituras serializadas, `saveState`).

## Reglas

### Elegir almacén

- **`sync`**: preferencias pequeñas del usuario que deben seguirle entre equipos.
  Límites: ~8 KB por clave, ~100 KB en total, ~120 escrituras/min.
- **`local`**: datos del equipo o listas largas (diccionario, filtros, perfiles, flags). ~10 MB.
- **`session`**: estado efímero del SW que debe sobrevivir a que se duerma, no a un reinicio del navegador.
- **IndexedDB/OPFS**: cachés, transcripciones, modelos, blobs. Nunca en `storage`.
- Secretos (tokens de licencia) jamás en `sync`; en `local` y mínimos (ver `paddle-licensing`).

### Leer

- **Valida al leer**: el storage es entrada no confiable (otra versión, otro equipo, edición manual).
  `migrateSettings(raw)` nunca lanza; campos inválidos vuelven a su default uno a uno.
- Migra **al leer**, no en un paso de arranque aparte. Una versión más nueva (otro equipo
  actualizado) se lee en modo compatible sin degradarla.

### Escribir

- `updateSettings(patch)` fusiona, valida con `SettingsSchema.parse` y guarda. Objetos anidados se
  fusionan explícitamente (`translate: { ...current.translate, ...patch.translate }`).
- Debounce en controles continuos (sliders): `useSettings({ debounceMs })`. Nunca una escritura por tecla.
- Serializa escrituras desde un mismo contexto para no pisar cambios.

### Reaccionar

- `storage.onChanged` (vía `watchSettings`) para propagar a content script, popup y opciones.
  Nunca _polling_.
- Filtra por `areaName` y por clave; ignora cambios ajenos.

### Evolucionar el esquema

1. Añadir el campo **opcional o con `.default()`** en `schema.ts`.
2. `SETTINGS_SCHEMA_VERSION + 1`.
3. Entrada en `MIGRATIONS` (`N: raw => ({ ...raw, schemaVersion: N, nuevo: valor })`).
4. Test de migración desde la versión anterior en `tests/unit/settings.test.ts`.
5. Comprobar que el JSON resultante sigue < 8 KB.

## Anti-patrones

- `browser.storage.sync.get` desde componentes, scheduler o proveedores: solo el módulo `settings`.
- Una clave por cada ajuste suelto (multiplica escrituras y cuota de operaciones).
- Guardar estado derivado (estado de la pestaña, voces disponibles) en storage.
- `storage.sync.set` en un bucle.

## Legibilidad

Nadie fuera de `src/lib/settings/` conoce claves ni áreas de storage: piden y reciben `Settings`
tipados. Si ves `'settings'` como string fuera de ese módulo, es una fuga.
