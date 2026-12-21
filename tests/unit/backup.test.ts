import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { BACKUP_KIND, backupFileName, createBackup, parseBackup } from '@/lib/settings/backup';
import { DEFAULT_SETTINGS, type Settings } from '@/lib/settings/schema';
import { getSettings, replaceSettings, resetSettings, updateSettings } from '@/lib/settings/store';

beforeEach(() => fakeBrowser.reset());

const custom: Settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  speed: 1.4,
  voiceByLang: { es: 'neural:es_ES-davefx-medium' },
  dictionary: [{ id: 'd1', word: 'GIF', say: 'yif', caseSensitive: false }],
  channelProfiles: { UC1: { name: 'Cocina', speed: 1.2, updatedAt: 5 } },
  ccOnly: true,
};
const backupOf = (settings: unknown) => JSON.stringify({ kind: BACKUP_KIND, settings });

describe('copia de los ajustes', () => {
  it('exportar e importar devuelve los mismos ajustes', () => {
    const result = parseBackup(createBackup(custom, new Date('2026-12-20T10:00:00Z')));
    expect(result).toEqual({ ok: true, settings: custom });
  });

  it('el archivo lleva tipo y fecha; el nombre, la fecha', () => {
    const json = JSON.parse(createBackup(custom, new Date('2026-12-20T10:00:00Z')));
    expect(json).toMatchObject({ kind: BACKUP_KIND, exportedAt: '2026-12-20T10:00:00.000Z' });
    expect(backupFileName(new Date('2026-12-20T10:00:00Z'))).toBe(
      'lee-youtube-ajustes-2026-12-20.json',
    );
  });

  it('una copia de la versión 1 se migra (estrena las reglas incluidas)', () => {
    const result = parseBackup(backupOf({ schemaVersion: 1, speed: 2, enabled: false }));
    expect(result.ok && result.settings).toMatchObject({
      speed: 2,
      enabled: false,
      schemaVersion: 3,
      filters: DEFAULT_SETTINGS.filters,
    });
  });

  it('los campos que faltan toman su valor por defecto', () => {
    const result = parseBackup(backupOf({ schemaVersion: 2, speed: 0.8 }));
    expect(result.ok && result.settings.volume).toBe(DEFAULT_SETTINGS.volume);
  });

  it.each([
    ['no es JSON', '{ esto no', { code: 'not-json' }],
    ['JSON de otra cosa', JSON.stringify({ hola: 1 }), { code: 'not-ours' }],
    ['tipo distinto', JSON.stringify({ kind: 'otra', settings: {} }), { code: 'not-ours' }],
    ['versión futura', backupOf({ schemaVersion: 99 }), { code: 'newer', version: 99 }],
    [
      'velocidad imposible',
      backupOf({ schemaVersion: 2, speed: 50 }),
      { code: 'invalid', field: 'speed' },
    ],
    [
      'regla rota',
      backupOf({ schemaVersion: 2, filters: [{ id: 'x', label: 'x', pattern: '' }] }),
      { code: 'invalid', field: 'filters.0.pattern' },
    ],
    [
      'versión no numérica',
      backupOf({ schemaVersion: 'dos' }),
      { code: 'invalid', field: 'schemaVersion' },
    ],
  ])('%s → error claro', (_name, text, error) => {
    expect(parseBackup(text)).toEqual({ ok: false, error });
  });

  it('una copia inválida no cambia nada; una válida sustituye todo', async () => {
    await updateSettings({ speed: 1.7 });
    const before = await getSettings();
    const invalid = parseBackup(backupOf({ schemaVersion: 2, speed: 'rápido' }));
    expect(invalid.ok).toBe(false);
    expect(await getSettings()).toEqual(before);

    const valid = parseBackup(createBackup(custom));
    if (!valid.ok) throw new Error('debería ser válida');
    await replaceSettings(valid.settings);
    expect(await getSettings()).toEqual(custom);
    // Lo largo sigue en storage.local, no en sync.
    const synced = await fakeBrowser.storage.sync.get('settings');
    expect(synced.settings).not.toHaveProperty('dictionary');

    await resetSettings();
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
  });
});
