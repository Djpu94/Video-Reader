import { browser } from 'wxt/browser';
import { migrateSettings } from './migrate';
import { type Settings, type SettingsPatch, SettingsSchema } from './schema';

/** Clave única en chrome.storage.sync. */
export const SETTINGS_STORAGE_KEY = 'settings';

export async function getSettings(): Promise<Settings> {
  const stored = await browser.storage.sync.get(SETTINGS_STORAGE_KEY);
  return migrateSettings(stored[SETTINGS_STORAGE_KEY]);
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
  await browser.storage.sync.set({ [SETTINGS_STORAGE_KEY]: next });
  return next;
}

/** Reescribe lo guardado ya migrado (al instalar o actualizar la extensión). */
export async function saveMigratedSettings(): Promise<void> {
  await browser.storage.sync.set({ [SETTINGS_STORAGE_KEY]: await getSettings() });
}

export async function resetSettings(): Promise<void> {
  await browser.storage.sync.remove(SETTINGS_STORAGE_KEY);
}

/** Notifica cada cambio (de este u otro contexto/equipo). Devuelve la función para desuscribirse. */
export function watchSettings(cb: (next: Settings, prev: Settings) => void): () => void {
  const listener = (
    changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
    areaName: string,
  ) => {
    if (areaName !== 'sync') return;
    const change = changes[SETTINGS_STORAGE_KEY];
    if (!change) return;
    cb(migrateSettings(change.newValue), migrateSettings(change.oldValue));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
