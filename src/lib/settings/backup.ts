import { z } from 'zod';
import { isRecord, upgradeRaw } from './migrate';
import { DEFAULT_SETTINGS, SETTINGS_SCHEMA_VERSION, type Settings, SettingsSchema } from './schema';

/*
 * Copia de los ajustes en un archivo JSON (prompt 9). Al importar no se arregla nada en
 * silencio: si un campo no es válido, se rechaza la copia entera y no cambia nada.
 */

export const BACKUP_KIND = 'lee-youtube/settings';
/** Una copia normal ocupa unos pocos KB; más de 1 MB no es nuestra. */
export const MAX_BACKUP_BYTES = 1_000_000;

const BackupSchema = z.object({
  kind: z.literal(BACKUP_KIND),
  exportedAt: z.string().optional(),
  settings: z.record(z.string(), z.unknown()),
});

export type BackupError =
  | { code: 'not-json' }
  | { code: 'not-ours' }
  | { code: 'newer'; version: number }
  | { code: 'invalid'; field: string };

export type BackupResult = { ok: true; settings: Settings } | { ok: false; error: BackupError };

export function createBackup(settings: Settings, now = new Date()): string {
  const backup = { kind: BACKUP_KIND, exportedAt: now.toISOString(), settings };
  return `${JSON.stringify(backup, null, 2)}\n`;
}

export function backupFileName(now = new Date()): string {
  return `lee-youtube-ajustes-${now.toISOString().slice(0, 10)}.json`;
}

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text.replace(/^﻿/, '')) };
  } catch {
    return { ok: false };
  }
}

/** Lee una copia: o unos ajustes válidos completos, o por qué no se puede importar. */
export function parseBackup(text: string): BackupResult {
  const json = parseJson(text);
  if (!json.ok) return { ok: false, error: { code: 'not-json' } };
  const backup = BackupSchema.safeParse(json.value);
  if (!backup.success) return { ok: false, error: { code: 'not-ours' } };

  const stored = backup.data.settings;
  const version = stored.schemaVersion;
  if (version !== undefined && (typeof version !== 'number' || !Number.isInteger(version))) {
    return { ok: false, error: { code: 'invalid', field: 'schemaVersion' } };
  }
  if (typeof version === 'number' && version > SETTINGS_SCHEMA_VERSION) {
    return { ok: false, error: { code: 'newer', version } };
  }

  const raw = upgradeRaw(stored);
  const shape: Record<string, z.ZodType> = SettingsSchema.shape;
  const result: Record<string, unknown> = { ...structuredClone(DEFAULT_SETTINGS) };
  for (const [key, fieldSchema] of Object.entries(shape)) {
    if (key === 'schemaVersion' || raw[key] === undefined) continue;
    const value =
      key === 'translate' && isRecord(raw[key])
        ? { ...DEFAULT_SETTINGS.translate, ...raw[key] }
        : raw[key];
    const parsed = fieldSchema.safeParse(value);
    if (!parsed.success)
      return { ok: false, error: { code: 'invalid', field: fieldPath(key, parsed.error) } };
    result[key] = parsed.data;
  }
  const settings = SettingsSchema.safeParse({ ...result, schemaVersion: SETTINGS_SCHEMA_VERSION });
  if (!settings.success) return { ok: false, error: { code: 'invalid', field: 'settings' } };
  return { ok: true, settings: settings.data };
}

/** "filters.2.pattern": dónde está el primer problema, para el mensaje. */
function fieldPath(key: string, error: z.ZodError): string {
  const path = error.issues[0]?.path ?? [];
  return [key, ...path.map(String)].join('.');
}
