import { z } from 'zod';
import {
  DEFAULT_FILTERS,
  DEFAULT_SETTINGS,
  SETTINGS_SCHEMA_VERSION,
  type Settings,
  SettingsSchema,
} from './schema';

type Raw = Record<string, unknown>;

/** Migraciones por versión: la clave N convierte datos v(N-1) → vN. */
const MIGRATIONS: Record<number, (raw: Raw) => Raw> = {
  // v2 (prompt 8): personalización de la lectura. Quien venía de v1 estrena las reglas
  // incluidas; diccionario, perfiles y los dos interruptores empiezan vacíos o apagados.
  // Lo que ya haya (storage.local se escribe aparte de sync) se respeta.
  2: (raw) => ({
    filters: DEFAULT_FILTERS.map((rule) => ({ ...rule })),
    dictionary: [],
    channelProfiles: {},
    ccOnly: false,
    audioOnly: false,
    ...raw,
    schemaVersion: 2,
  }),
  // v3 (prompt 11): leer siempre en el idioma de la persona. Se activa la traducción (solo
  // traduce si los subtítulos están en otro idioma); el idioma elegido se respeta.
  3: (raw) => ({
    ...raw,
    translate: { ...(isRecord(raw.translate) ? raw.translate : {}), enabled: true },
    schemaVersion: 3,
  }),
};

/** En listas y mapas solo se descarta lo inválido: una regla rota no borra las demás. */
function keepValidItems(fieldSchema: z.ZodType, value: unknown): unknown {
  if (fieldSchema instanceof z.ZodArray && Array.isArray(value)) {
    const itemSchema = fieldSchema.element as z.ZodType;
    return value.filter((item) => itemSchema.safeParse(item).success);
  }
  if (fieldSchema instanceof z.ZodRecord && isRecord(value)) {
    const valueSchema = fieldSchema.valueType as z.ZodType;
    return Object.fromEntries(
      Object.entries(value).filter(([, item]) => valueSchema.safeParse(item).success),
    );
  }
  return value;
}

/** Aplica las migraciones pendientes (sin validar). Una versión más nueva se lee tal cual. */
export function upgradeRaw(stored: Raw): Raw {
  let raw: Raw = { ...stored };
  let version = Math.min(
    typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 1,
    SETTINGS_SCHEMA_VERSION,
  );
  while (version < SETTINGS_SCHEMA_VERSION) {
    version += 1;
    const step = MIGRATIONS[version];
    if (step) raw = step(raw);
  }
  return raw;
}

export function isRecord(value: unknown): value is Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Convierte cualquier cosa guardada en un Settings válido de la versión actual.
 * Nunca lanza: los campos inválidos o ausentes vuelven a su valor por defecto, uno a uno,
 * para no perder el resto de la configuración del usuario.
 */
export function migrateSettings(stored: unknown): Settings {
  if (!isRecord(stored)) return structuredClone(DEFAULT_SETTINGS);

  // Versión más nueva (sync con otro equipo actualizado): se lee lo compatible.
  const raw = upgradeRaw(stored);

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
    const parsed = fieldSchema.safeParse(keepValidItems(fieldSchema, value));
    result[key] = parsed.success ? parsed.data : fallback;
  }
  return SettingsSchema.parse(result);
}
