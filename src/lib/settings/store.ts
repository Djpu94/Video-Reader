import { browser } from 'wxt/browser';
import { migrateSettings } from './migrate';
import { LOCAL_SETTING_KEYS, type Settings, type SettingsPatch, SettingsSchema } from './schema';

/*
 * Settings en dos áreas con la misma clave: lo de v1 en storage.sync (viaja entre equipos,
 * 8 KB por clave) y lo de v2 (LOCAL_SETTING_KEYS) en storage.local. Quien llama ve un solo
 * objeto ya migrado.
 */

/** Clave en chrome.storage.sync y en chrome.storage.local. */
export const SETTINGS_STORAGE_KEY = 'settings';

type Raw = Record<string, unknown>;
type AreaName = 'sync' | 'local';

const isLocalKey = (key: string) => (LOCAL_SETTING_KEYS as readonly string[]).includes(key);

function asRecord(value: unknown): Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};
}

/** Lo guardado en cada área → un objeto para migrar. undefined si nunca se guardó nada. */
function combine(synced: unknown, local: unknown): Raw | undefined {
  if (synced === undefined && local === undefined) return undefined;
  // Cada campo se lee solo de su área (por si otra versión guardó algo de más).
  const syncPart = Object.entries(asRecord(synced)).filter(([key]) => !isLocalKey(key));
  const localPart = Object.entries(asRecord(local)).filter(([key]) => isLocalKey(key));
  return Object.fromEntries([...syncPart, ...localPart]);
}

/** Reparte un Settings completo entre las dos áreas. */
function split(settings: Settings): Record<AreaName, Raw> {
  const sync: Raw = {};
  const local: Raw = {};
  for (const [key, value] of Object.entries(settings)) {
    if (isLocalKey(key)) local[key] = value;
    else sync[key] = value;
  }
  return { sync, local };
}

export async function getSettings(): Promise<Settings> {
  const [synced, local] = await Promise.all([
    browser.storage.sync.get(SETTINGS_STORAGE_KEY),
    browser.storage.local.get(SETTINGS_STORAGE_KEY),
  ]);
  return migrateSettings(combine(synced[SETTINGS_STORAGE_KEY], local[SETTINGS_STORAGE_KEY]));
}

async function save(next: Settings, areas: readonly AreaName[] = ['sync', 'local']) {
  const parts = split(next);
  await Promise.all(
    areas.map((area) => browser.storage[area].set({ [SETTINGS_STORAGE_KEY]: parts[area] })),
  );
}

/** Aplica un cambio parcial, valida el resultado y lo guarda. Lanza si el resultado es inválido. */
export async function updateSettings(patch: SettingsPatch): Promise<Settings> {
  const current = await getSettings();
  const next = SettingsSchema.parse({
    ...current,
    ...patch,
    translate: { ...current.translate, ...patch.translate },
    schemaVersion: current.schemaVersion,
  });
  // Solo se escribe el área que cambia: storage.sync tiene cuota de escrituras por minuto.
  const keys = Object.keys(patch);
  const areas: AreaName[] = [];
  if (keys.some((key) => !isLocalKey(key))) areas.push('sync');
  if (keys.some(isLocalKey)) areas.push('local');
  await save(next, areas);
  return next;
}

/** Reescribe lo guardado ya migrado (al instalar o actualizar la extensión). */
export async function saveMigratedSettings(): Promise<void> {
  await save(await getSettings());
}

/** Sustituye todos los ajustes (importar una copia). Lanza si no son válidos. */
export async function replaceSettings(settings: Settings): Promise<void> {
  await save(SettingsSchema.parse(settings));
}

export async function resetSettings(): Promise<void> {
  await Promise.all([
    browser.storage.sync.remove(SETTINGS_STORAGE_KEY),
    browser.storage.local.remove(SETTINGS_STORAGE_KEY),
  ]);
}

/** Notifica cada cambio (de este u otro contexto/equipo). Devuelve la función para desuscribirse. */
export function watchSettings(cb: (next: Settings, prev: Settings) => void): () => void {
  // Un cambio llega por un área; el objeto completo se vuelve a leer. En cadena: en orden.
  let last: Promise<Settings> = getSettings();
  let stopped = false;
  const listener = (changes: Record<string, unknown>, areaName: string) => {
    if ((areaName !== 'sync' && areaName !== 'local') || !(SETTINGS_STORAGE_KEY in changes)) {
      return;
    }
    last = last.then(async (prev) => {
      const next = await getSettings();
      if (!stopped && JSON.stringify(next) !== JSON.stringify(prev)) cb(next, prev);
      return next;
    });
  };
  browser.storage.onChanged.addListener(listener);
  return () => {
    stopped = true;
    browser.storage.onChanged.removeListener(listener);
  };
}
