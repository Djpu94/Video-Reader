/** "en-US" → "en". Los proveedores trabajan con el idioma base. */
export const baseLang = (lang: string) => lang.toLowerCase().split(/[-_]/)[0] || lang;

export const sameLang = (a: string, b: string) => baseLang(a) === baseLang(b);

/** Idiomas destino que ofrece la interfaz (los cubre al menos el respaldo Bergamot vía inglés). */
export const TARGET_LANGS = ['es', 'en', 'fr', 'de', 'it', 'pt', 'ru', 'uk', 'cs', 'bg', 'et'];
