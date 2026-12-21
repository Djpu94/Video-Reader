/** "en-US" → "en". Los proveedores trabajan con el idioma base. */
export const baseLang = (lang: string) => lang.toLowerCase().split(/[-_]/)[0] || lang;

export const sameLang = (a: string, b: string) => baseLang(a) === baseLang(b);

/**
 * Idiomas de lectura que ofrece la interfaz (prompt 11: todos los que traduce YouTube). La
 * traducción local (Translator API de Chrome o Bergamot) cubre una parte; para el resto se usa
 * la traducción automática de YouTube.
 */
export const TARGET_LANGS = [
  'af',
  'am',
  'ar',
  'az',
  'be',
  'bg',
  'bn',
  'bs',
  'ca',
  'ceb',
  'co',
  'cs',
  'cy',
  'da',
  'de',
  'el',
  'en',
  'eo',
  'es',
  'et',
  'eu',
  'fa',
  'fi',
  'fil',
  'fr',
  'fy',
  'ga',
  'gd',
  'gl',
  'gu',
  'ha',
  'haw',
  'he',
  'hi',
  'hmn',
  'hr',
  'ht',
  'hu',
  'hy',
  'id',
  'ig',
  'is',
  'it',
  'ja',
  'jv',
  'ka',
  'kk',
  'km',
  'kn',
  'ko',
  'ku',
  'ky',
  'la',
  'lb',
  'lo',
  'lt',
  'lv',
  'mg',
  'mi',
  'mk',
  'ml',
  'mn',
  'mr',
  'ms',
  'mt',
  'my',
  'ne',
  'nl',
  'no',
  'ny',
  'or',
  'pa',
  'pl',
  'ps',
  'pt',
  'ro',
  'ru',
  'rw',
  'sd',
  'si',
  'sk',
  'sl',
  'sm',
  'sn',
  'so',
  'sq',
  'sr',
  'st',
  'su',
  'sv',
  'sw',
  'ta',
  'te',
  'tg',
  'th',
  'tk',
  'tr',
  'tt',
  'ug',
  'uk',
  'ur',
  'uz',
  'vi',
  'xh',
  'yi',
  'yo',
  'zh-Hans',
  'zh-Hant',
  'zu',
] as const;

const TRADITIONAL_CHINESE_REGIONS = new Set(['tw', 'hk', 'mo']);

/**
 * Idioma de lectura para una etiqueta BCP 47 del navegador: el idioma base ("pt-BR" → "pt"),
 * salvo el chino, que distingue escritura ("zh-TW" → "zh-Hant").
 */
export function readingLangFor(tag: string): string {
  const [first = '', ...rest] = tag.toLowerCase().split(/[-_]/);
  if (first !== 'zh') return first || 'es';
  const traditional = rest.includes('hant') || rest.some((p) => TRADITIONAL_CHINESE_REGIONS.has(p));
  return traditional ? 'zh-Hant' : 'zh-Hans';
}

/** Código que usa YouTube para traducir (`tlang`): algunos idiomas siguen con el código antiguo. */
const YOUTUBE_CODES: Record<string, string> = { he: 'iw', jv: 'jw' };

export const youtubeLangCode = (lang: string) => YOUTUBE_CODES[baseLang(lang)] ?? lang;

/** ¿Es la misma lengua, contando los códigos antiguos de YouTube ("iw" = "he")? */
export function sameYoutubeLang(a: string, b: string): boolean {
  return sameLang(youtubeLangCode(a), youtubeLangCode(b));
}
