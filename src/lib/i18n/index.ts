import { readingLangFor } from '../translation/langs';
import { en } from './en';
import { es } from './es';

/*
 * Textos de la interfaz en español e inglés (prompt 9) con chrome.i18n: el idioma es el de la
 * interfaz de Chrome y los textos salen de _locales/<idioma>/messages.json, que se generan en la
 * build a partir de es.ts y en.ts. Donde no hay chrome.i18n (MAIN world, tests) se usan los
 * mismos diccionarios. `{nombre}` se sustituye por el parámetro del mismo nombre.
 */

export type MessageKey = keyof typeof es;
export type MessageParams = Record<string, string | number>;
export type UiLocale = 'es' | 'en';

export const CATALOGS: Record<UiLocale, Readonly<Record<MessageKey, string>>> = { es, en };
/** Idioma por defecto del manifest: el que ve quien no tiene Chrome en español ni en inglés. */
export const DEFAULT_LOCALE: UiLocale = 'en';

interface NativeI18n {
  getMessage(name: string): string;
  getUILanguage(): string;
}

/** chrome.i18n si existe y funciona (no en el MAIN world ni en el navegador falso de los tests). */
function nativeI18n(): NativeI18n | undefined {
  const api = (globalThis as { chrome?: { i18n?: Partial<NativeI18n> } }).chrome?.i18n;
  if (typeof api?.getMessage !== 'function' || typeof api.getUILanguage !== 'function') {
    return undefined;
  }
  try {
    api.getUILanguage();
    return api as NativeI18n;
  } catch {
    // El doble de pruebas lanza "no implementado": se usan los diccionarios.
    return undefined;
  }
}

const native = nativeI18n();

/** Idioma de la interfaz a partir de una etiqueta BCP 47 ("es-419" → es; "fr" → en). */
export function localeFor(tag: string | undefined): UiLocale {
  const base = (tag ?? '').toLowerCase().split(/[-_]/)[0];
  if (base === 'es' || base === 'en') return base;
  return DEFAULT_LOCALE;
}

/** Sin chrome.i18n (MAIN world, tests unitarios) los textos salen en español. */
export const UI_LOCALE: UiLocale = localeFor(native?.getUILanguage() ?? 'es');

/**
 * Idioma de la persona (prompt 11): el de Chrome, sea cual sea, aunque la interfaz de la
 * extensión solo esté en español o inglés. Es el idioma de lectura por defecto.
 */
export const USER_LANG: string = readingLangFor(native?.getUILanguage() ?? 'es');

/** Nombre en messages.json: solo letras, números y _ ("voice.picker.title" → "voice_picker_title"). */
export function messageName(key: string): string {
  return key.replace(/[^A-Za-z0-9_]/g, '_');
}

function template(key: MessageKey): string {
  return native?.getMessage(messageName(key)) || CATALOGS[UI_LOCALE][key];
}

export function t(key: MessageKey, params?: MessageParams): string {
  const text = template(key);
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : match,
  );
}

export function hasMessage(key: string): key is MessageKey {
  return Object.hasOwn(es, key);
}

/** messages.json de un idioma (lo usa la build). En chrome.i18n un `$` se escribe `$$`. */
export function chromeMessages(locale: UiLocale): Record<string, { message: string }> {
  return Object.fromEntries(
    Object.entries(CATALOGS[locale]).map(([key, message]) => [
      messageName(key),
      { message: message.replaceAll('$', '$$$$') },
    ]),
  );
}

const numberFormats = new Map<string, Intl.NumberFormat>();
function format(value: number, maxDigits: number, minDigits = 0): string {
  const id = `${maxDigits}:${minDigits}`;
  let nf = numberFormats.get(id);
  if (!nf) {
    nf = new Intl.NumberFormat(UI_LOCALE, {
      maximumFractionDigits: maxDigits,
      minimumFractionDigits: minDigits,
    });
    numberFormats.set(id, nf);
  }
  return nf.format(value);
}

/** 1.2 → "1,2×" */
export const formatSpeed = (value: number) => t('unit.times', { value: format(value, 2) });

/** 500 → "+0,5 s"; 0 → "0 s" */
export function formatOffset(ms: number): string {
  const s = format(Math.abs(ms) / 1000, 1);
  return t('unit.seconds', { value: `${signOf(ms)}${s}` });
}

/** Signo tipográfico: "+", "−" (menos, no guion) o nada para el cero. */
function signOf(value: number): string {
  if (value > 0) return '+';
  if (value < 0) return '−';
  return '';
}

/** 63221984 → "63 MB" (decimal, como los tamaños de descarga). */
export function formatBytes(bytes: number): string {
  const megabytes = bytes / 1_000_000;
  return new Intl.NumberFormat(UI_LOCALE, {
    style: 'unit',
    unit: 'megabyte',
    maximumFractionDigits: megabytes < 10 ? 1 : 0,
  }).format(megabytes);
}

export const formatMs = (ms: number) => t('unit.ms', { value: format(ms, 0) });

/** 0.8 → "80 %" */
export const formatPercent = (ratio: number) =>
  t('unit.percent', { value: format(Math.round(ratio * 100), 0) });

/** 1 → "normal"; 1.2 → "1,2" */
export const formatPitch = (value: number) =>
  Math.abs(value - 1) < 0.001 ? t('pitch.normal') : format(value, 1);

export function formatCount(n: number): string {
  return n === 1 ? t('count.phrases.one') : t('count.phrases.other', { n: format(n, 0) });
}

/** Nombre del idioma en español ("en" → "inglés"). */
export function languageName(lang: string | undefined): string {
  if (!lang || lang === 'und') return t('lang.unknown');
  try {
    return new Intl.DisplayNames([UI_LOCALE], { type: 'language' }).of(lang) ?? lang;
  } catch {
    return lang;
  }
}

/** Nombre del idioma como etiqueta de lista: "Español (España)". */
export function languageLabel(lang: string | undefined): string {
  return languageName(lang).replace(/^./, (c) => c.toLocaleUpperCase(UI_LOCALE));
}

/** Opciones de un selector de idiomas, en orden alfabético del idioma de la interfaz. */
export function languageOptions(langs: readonly string[]): { value: string; label: string }[] {
  return langs
    .map((lang) => ({ value: lang, label: languageLabel(lang) }))
    .sort((a, b) => a.label.localeCompare(b.label, UI_LOCALE));
}

/** Frase de muestra para oír una voz de `lang` (inglés si no hay una para ese idioma). */
export function sampleText(lang: string): string {
  const key = `sample.${lang.toLowerCase().split(/[-_]/)[0]}`;
  return t(hasMessage(key) ? key : 'sample.en');
}
