import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { migrateSettings } from '@/lib/settings/migrate';
import { DEFAULT_SETTINGS, SettingsSchema } from '@/lib/settings/schema';
import {
  getSettings,
  SETTINGS_STORAGE_KEY,
  updateSettings,
  watchSettings,
} from '@/lib/settings/store';

beforeEach(() => fakeBrowser.reset());

describe('migrateSettings', () => {
  it('los valores por defecto son válidos', () => {
    expect(SettingsSchema.parse(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  });

  it('devuelve los valores por defecto si no hay nada guardado', () => {
    expect(migrateSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(migrateSettings('basura')).toEqual(DEFAULT_SETTINGS);
  });

  it('conserva los campos válidos y repara solo los inválidos', () => {
    const s = migrateSettings({
      schemaVersion: 1,
      enabled: false,
      speed: 99,
      voiceByLang: { es: 'voz-1' },
      translate: { enabled: true },
    });
    expect(s.enabled).toBe(false);
    expect(s.speed).toBe(DEFAULT_SETTINGS.speed);
    expect(s.voiceByLang).toEqual({ es: 'voz-1' });
    expect(s.translate).toEqual({ enabled: true, target: DEFAULT_SETTINGS.translate.target });
  });

  it('tolera datos de una versión futura', () => {
    const s = migrateSettings({
      ...DEFAULT_SETTINGS,
      schemaVersion: 99,
      futuro: 1,
      enabled: false,
    });
    expect(s.schemaVersion).toBe(3);
    expect(s.enabled).toBe(false);
  });

  it('v2 → v3: activa la lectura en el idioma de la persona y respeta el idioma elegido', () => {
    const s = migrateSettings({
      ...DEFAULT_SETTINGS,
      schemaVersion: 2,
      translate: { enabled: false, target: 'fr' },
    });
    expect(s.schemaVersion).toBe(3);
    expect(s.translate).toEqual({ enabled: true, target: 'fr' });
  });

  it('v3: si la persona apaga la traducción, se queda apagada', () => {
    const s = migrateSettings({ ...DEFAULT_SETTINGS, translate: { enabled: false, target: 'fr' } });
    expect(s.translate).toEqual({ enabled: false, target: 'fr' });
  });

  it('v1 → v2: conserva lo de antes y estrena las reglas incluidas', () => {
    const s = migrateSettings({ schemaVersion: 1, speed: 1.5, voiceByLang: { es: 'voz-1' } });
    expect(s).toMatchObject({ schemaVersion: 3, speed: 1.5, voiceByLang: { es: 'voz-1' } });
    expect(s.filters.map((rule) => rule.id)).toEqual(['sound-tags', 'emojis', 'acronyms']);
    expect(s).toMatchObject({
      dictionary: [],
      channelProfiles: {},
      ccOnly: false,
      audioOnly: false,
    });
  });

  it('en listas y perfiles solo descarta lo inválido', () => {
    const good = { id: 'a', word: 'NASA', say: 'nasa', caseSensitive: false };
    const s = migrateSettings({
      ...DEFAULT_SETTINGS,
      dictionary: [good, { id: 'b', word: '', say: 'x', caseSensitive: false }, 42],
      channelProfiles: { UCbueno: { name: 'Bueno', updatedAt: 1 }, UCmalo: { name: 3 } },
    });
    expect(s.dictionary).toEqual([good]);
    expect(Object.keys(s.channelProfiles)).toEqual(['UCbueno']);
  });
});

describe('store (chrome.storage.sync + local)', () => {
  it('lee, escribe y fusiona cambios parciales', async () => {
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
    await updateSettings({ enabled: false, translate: { target: 'en' } });
    const s = await getSettings();
    expect(s.enabled).toBe(false);
    expect(s.translate).toEqual({ enabled: true, target: 'en' });
    const raw = await fakeBrowser.storage.sync.get(SETTINGS_STORAGE_KEY);
    expect(raw[SETTINGS_STORAGE_KEY]).toMatchObject({ schemaVersion: 3, enabled: false });
  });

  it('lo de v2 va a storage.local y no toca sync', async () => {
    await updateSettings({ ccOnly: true });
    const local = await fakeBrowser.storage.local.get(SETTINGS_STORAGE_KEY);
    const synced = await fakeBrowser.storage.sync.get(SETTINGS_STORAGE_KEY);

    expect(local[SETTINGS_STORAGE_KEY]).toMatchObject({ ccOnly: true, filters: expect.any(Array) });
    expect(synced[SETTINGS_STORAGE_KEY]).toBeUndefined();
    expect((await getSettings()).ccOnly).toBe(true);
  });

  it('en sync nunca se cuelan los campos locales (ni al leerlos de vuelta)', async () => {
    await fakeBrowser.storage.sync.set({
      [SETTINGS_STORAGE_KEY]: { schemaVersion: 2, ccOnly: true },
    });
    expect((await getSettings()).ccOnly).toBe(false);
  });

  it('rechaza un cambio inválido sin guardar nada', async () => {
    await expect(updateSettings({ volume: 5 })).rejects.toThrow();
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('notifica los cambios a los suscriptores', async () => {
    const cb = vi.fn();
    const stop = watchSettings(cb);
    await updateSettings({ speed: 1.5 });
    await vi.waitFor(() => expect(cb).toHaveBeenCalledOnce());
    expect(cb.mock.calls[0]?.[0].speed).toBe(1.5);
    await updateSettings({ audioOnly: true }); // también los de storage.local
    await vi.waitFor(() => expect(cb).toHaveBeenCalledTimes(2));
    expect(cb.mock.calls[1]?.[0].audioOnly).toBe(true);
    stop();
    await updateSettings({ speed: 2 });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(cb).toHaveBeenCalledTimes(2);
  });
});
