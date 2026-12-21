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
    expect(s.schemaVersion).toBe(1);
    expect(s.enabled).toBe(false);
  });
});

describe('store (chrome.storage.sync)', () => {
  it('lee, escribe y fusiona cambios parciales', async () => {
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
    await updateSettings({ enabled: false, translate: { target: 'en' } });
    const s = await getSettings();
    expect(s.enabled).toBe(false);
    expect(s.translate).toEqual({ enabled: false, target: 'en' });
    const raw = await fakeBrowser.storage.sync.get(SETTINGS_STORAGE_KEY);
    expect(raw[SETTINGS_STORAGE_KEY]).toMatchObject({ schemaVersion: 1, enabled: false });
  });

  it('rechaza un cambio inválido sin guardar nada', async () => {
    await expect(updateSettings({ volume: 5 })).rejects.toThrow();
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('notifica los cambios a los suscriptores', async () => {
    const cb = vi.fn();
    const stop = watchSettings(cb);
    await updateSettings({ speed: 1.5 });
    expect(cb).toHaveBeenCalledOnce();
    expect(cb.mock.calls[0]?.[0].speed).toBe(1.5);
    stop();
    await updateSettings({ speed: 2 });
    expect(cb).toHaveBeenCalledOnce();
  });
});
