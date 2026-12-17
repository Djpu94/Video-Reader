import type { z } from 'zod';
import { DEFAULT_SETTINGS, SETTINGS_SCHEMA_VERSION, type Settings, SettingsSchema } from './schema';

type Raw = Record<string, unknown>;

/**
 * Migraciones por versión: la clave N convierte datos v(N-1) → vN.
 * Ejemplo futuro: `2: (raw) => ({ ...raw, schemaVersion: 2, nuevoCampo: valorPorDefecto })`.
 */
const MIGRATIONS: Record<number, (raw: Raw) => Raw> = {};

function isRecord(value: unknown): value is Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Convierte cualquier cosa guardada en un Settings válido de la versión actual.
 * Nunca lanza: los campos inválidos o ausentes vuelven a su valor por defecto, uno a uno,
 * para no perder el resto de la configuración del usuario.
 */
export function migrateSettings(stored: unknown): Settings {
  if (!isRecord(stored)) return structuredClone(DEFAULT_SETTINGS);

  let raw: Raw = { ...stored };
  // Versión más nueva (sync con otro equipo actualizado): se lee lo compatible.
  let version = Math.min(
    typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 1,
    SETTINGS_SCHEMA_VERSION,
  );
  while (version < SETTINGS_SCHEMA_VERSION) {
    version += 1;
    const step = MIGRATIONS[version];
    if (step) raw = step(raw);
  }

  const defaults: Raw = structuredClone(DEFAULT_SETTINGS);
  const shape: Record<string, z.ZodType> = SettingsSchema.shape;
  const result: Raw = { schemaVersion: SETTINGS_SCHEMA_VERSION };
  for (const [key, fieldSchema] of Object.entries(shape)) {
    if (key === 'schemaVersion') continue;
    const fallback = defaults[key];
    let value = raw[key];
    // Objetos anidados: completar los campos ausentes con los por defecto antes de validar.
    if (isRecord(fallback) && isRecord(value) && key === 'translate') {
      value = { ...fallback, ...value };
    }
    const parsed = fieldSchema.safeParse(value);
    result[key] = parsed.success ? parsed.data : fallback;
  }
  return SettingsSchema.parse(result);
}
