import type { Voice } from '../contracts';

/** Subconjunto de SpeechSynthesisVoice (testeable sin navegador). */
export interface SystemVoiceLike {
  voiceURI: string;
  name: string;
  lang: string;
  localService: boolean;
  default?: boolean;
}

/** Solo voces locales; las "Google ..." son remotas aunque a veces se anuncien como locales. */
export function usableSystemVoices<V extends SystemVoiceLike>(voices: readonly V[]): V[] {
  return voices.filter((v) => v.localService && !v.name.startsWith('Google '));
}

export function toVoice(v: SystemVoiceLike): Voice {
  return {
    id: v.voiceURI,
    name: v.name,
    lang: v.lang,
    providerId: 'system',
    quality: 'system',
    installed: true,
  };
}

const norm = (lang: string) => lang.toLowerCase().replace('_', '-');
const base = (lang: string) => norm(lang).split('-')[0] ?? '';

/** Valor de un mapa idioma → x por idioma exacto o, si no, por idioma base ("es-419" → "es"). */
export function lookupByLang<T>(map: Record<string, T>, lang: string): T | undefined {
  const entries = Object.entries(map);
  return (
    entries.find(([k]) => norm(k) === norm(lang))?.[1] ??
    entries.find(([k]) => base(k) === base(lang))?.[1]
  );
}

/**
 * Voz para `lang`: la indicada (favorita/elegida) si existe; si no, una del mismo idioma exacto,
 * luego del idioma base (prefiriendo la predeterminada del sistema).
 */
export function pickVoice<V extends SystemVoiceLike>(
  voices: readonly V[],
  lang: string,
  preferredId?: string,
): V | undefined {
  if (preferredId) {
    const preferred = voices.find((v) => v.voiceURI === preferredId);
    if (preferred) return preferred;
  }
  const rank = (list: V[]) => list.find((v) => v.default) ?? list[0];
  return (
    rank(voices.filter((v) => norm(v.lang) === norm(lang))) ??
    rank(voices.filter((v) => base(v.lang) === base(lang)))
  );
}
