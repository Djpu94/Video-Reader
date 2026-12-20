import { describe, expect, it } from 'vitest';
import {
  CATALOGS,
  chromeMessages,
  DEFAULT_LOCALE,
  localeFor,
  messageName,
  t,
  UI_LOCALE,
} from '@/lib/i18n';

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('i18n (español e inglés)', () => {
  it('los dos idiomas tienen exactamente las mismas claves', () => {
    expect(Object.keys(CATALOGS.en).sort()).toEqual(Object.keys(CATALOGS.es).sort());
  });

  it('cada traducción usa los mismos parámetros que el original', () => {
    for (const [key, text] of Object.entries(CATALOGS.es)) {
      const english = CATALOGS.en[key as keyof typeof CATALOGS.en];
      expect(placeholders(english), key).toEqual(placeholders(text));
    }
  });

  it('ningún texto vacío en ninguno de los dos idiomas', () => {
    for (const catalog of Object.values(CATALOGS)) {
      for (const [key, text] of Object.entries(catalog)) expect(text.trim(), key).not.toBe('');
    }
  });

  it('nombres válidos para chrome.i18n y sin choques', () => {
    const names = Object.keys(CATALOGS.es).map(messageName);
    for (const name of names) expect(name).toMatch(/^[A-Za-z0-9_]+$/);
    expect(new Set(names).size).toBe(names.length);
  });

  it('messages.json escapa el $ (chrome.i18n lo reserva)', () => {
    const messages = chromeMessages('es');
    expect(messages.text_rule_replacement?.message).toContain('$$1');
    expect(messages.manifest_name?.message).toBe('Lee YouTube');
    expect(messages.manifest_description?.message.length).toBeLessThanOrEqual(132);
    expect(chromeMessages('en').manifest_description?.message.length).toBeLessThanOrEqual(132);
  });

  it('idioma de la interfaz: es o en; cualquier otro, el de por defecto', () => {
    expect(localeFor('es-419')).toBe('es');
    expect(localeFor('en-GB')).toBe('en');
    expect(localeFor('fr')).toBe(DEFAULT_LOCALE);
    expect(localeFor(undefined)).toBe(DEFAULT_LOCALE);
  });

  it('sin chrome.i18n (tests, MAIN world) se usa el español', () => {
    expect(UI_LOCALE).toBe('es');
    expect(t('onboarding.step', { current: 1, total: 3 })).toBe('Paso 1 de 3');
  });
});
