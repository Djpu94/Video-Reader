import { es } from './es';

/*
 * Traducción mínima: por ahora solo español (la i18n completa no entra en este prompt).
 * Toda cadena visible pasa por `t()`, así añadir otro idioma será añadir un diccionario.
 */

export type MessageKey = keyof typeof es;
export type MessageParams = Record<string, string | number>;

export const UI_LOCALE = 'es';

export function t(key: MessageKey, params?: MessageParams): string {
  const template: string = es[key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : match,
  );
}

export function hasMessage(key: string): key is MessageKey {
  return Object.hasOwn(es, key);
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

/** Frase de muestra para oír una voz de `lang` (inglés si no hay una para ese idioma). */
export function sampleText(lang: string): string {
  const key = `sample.${lang.toLowerCase().split(/[-_]/)[0]}`;
  return t(hasMessage(key) ? key : 'sample.en');
}
