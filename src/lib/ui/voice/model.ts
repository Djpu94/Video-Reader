import type { Voice } from '../../contracts';
import { languageLabel, languageName, UI_LOCALE } from '../../i18n';
import type { Settings } from '../../settings/schema';
import { lookupByLang } from '../../speech/voices';

/** "es-ES" → "es". Los ajustes de voz se guardan por idioma base. */
export const baseLang = (lang: string) => lang.toLowerCase().split(/[-_]/)[0] || lang;

export function voicesFor(voices: readonly Voice[], lang: string): Voice[] {
  const b = baseLang(lang);
  return voices
    .filter((v) => baseLang(v.lang) === b)
    .sort((a, z) => a.name.localeCompare(z.name, UI_LOCALE));
}

/** Idiomas base con al menos una voz (más `extra`), ordenados por su nombre en español. */
export function languagesOf(voices: readonly Voice[], extra?: string): string[] {
  const set = new Set(voices.map((v) => baseLang(v.lang)));
  if (extra) set.add(baseLang(extra));
  return [...set].sort((a, z) => languageName(a).localeCompare(languageName(z), UI_LOCALE));
}

export const chosenVoiceId = (s: Settings, lang: string) => lookupByLang(s.voiceByLang, lang);
export const favoriteVoiceId = (s: Settings, lang: string) =>
  lookupByLang(s.favoriteVoiceByLang, lang);

export interface EffectiveVoice {
  voice: Voice | undefined;
  /** true: no hay voz elegida ni favorita; se usa la que el sistema escoja para el idioma. */
  auto: boolean;
}

/** La voz que sonará para `lang` (misma precedencia que el Scheduler: elegida > favorita). */
export function effectiveVoice(
  voices: readonly Voice[],
  s: Settings,
  lang: string,
  autoId?: string,
): EffectiveVoice {
  const id = chosenVoiceId(s, lang) ?? favoriteVoiceId(s, lang);
  const found = id ? voices.find((v) => v.id === id) : undefined;
  if (found) return { voice: found, auto: false };
  // Sin preferencia suena una voz ya instalada (una natural sin descargar no puede sonar).
  const list = voicesFor(voices, lang).filter((v) => v.installed);
  return { voice: list.find((v) => v.id === autoId) ?? list[0], auto: true };
}

/** Mapa idioma → voz con `lang` sustituido (y sin variantes del mismo idioma base). */
export function withLang(
  map: Record<string, string>,
  lang: string,
  id: string | undefined,
): Record<string, string> {
  const b = baseLang(lang);
  const next = Object.fromEntries(Object.entries(map).filter(([k]) => baseLang(k) !== b));
  if (id) next[b] = id;
  return next;
}

/** Cambios para elegir una voz. */
export const chooseVoice = (s: Settings, lang: string, id: string) => ({
  voiceByLang: withLang(s.voiceByLang, lang, id),
});

/** Marcar/desmarcar favorita. Marcarla también la elige: lo que se marca es lo que suena. */
export function toggleFavorite(s: Settings, lang: string, id: string) {
  const isFav = favoriteVoiceId(s, lang) === id;
  return isFav
    ? { favoriteVoiceByLang: withLang(s.favoriteVoiceByLang, lang, undefined) }
    : {
        favoriteVoiceByLang: withLang(s.favoriteVoiceByLang, lang, id),
        voiceByLang: withLang(s.voiceByLang, lang, id),
      };
}

/** "Español (España)" para "es-ES". */
export function voiceLanguage(v: Voice): string {
  return languageLabel(v.lang);
}
