import type { PlaybackState, SubtitleSourceId, SubtitlesState } from '../contracts';
import { UNKNOWN_LANG } from '../subtitles/language';

const SOURCE_LABEL: Record<SubtitleSourceId, string> = {
  capture: 'captura',
  transcript: 'transcripción',
  dom: 'pantalla (en vivo)',
};

export function languageName(lang: string, uiLocale = 'es'): string {
  if (!lang || lang === UNKNOWN_LANG) return 'idioma desconocido';
  try {
    return new Intl.DisplayNames([uiLocale], { type: 'language' }).of(lang) ?? lang;
  } catch {
    return lang;
  }
}

/** "142 frases · inglés · automáticos · fuente: captura" */
export function describeSubtitles(state: SubtitlesState | null): string {
  if (!state) return 'Abre un vídeo de YouTube';
  switch (state.status) {
    case 'loading':
      return 'Buscando subtítulos…';
    case 'no-subtitles':
      return state.videoId ? 'Este vídeo no tiene subtítulos' : 'Abre un vídeo de YouTube';
    case 'capture-failed':
      return 'No se pudieron obtener los subtítulos';
    case 'ready': {
      const n = state.cueCount ?? 0;
      const parts = [`${n} ${n === 1 ? 'frase' : 'frases'}`];
      if (state.track) {
        parts.push(languageName(state.track.lang));
        parts.push(state.track.kind === 'auto' ? 'automáticos' : 'manuales');
      }
      if (state.source) parts.push(`fuente: ${SOURCE_LABEL[state.source]}`);
      return parts.join(' · ');
    }
  }
}

/** Estado de lectura para el panel de depuración. */
export function describePlayback(state: PlaybackState | null): string {
  switch (state?.status) {
    case 'reading':
      return state.currentCueId ? `Leyendo (frase ${state.currentCueId})` : 'Leyendo';
    case 'paused':
      return 'En pausa';
    case 'ad':
      return 'Anuncio: voz en silencio';
    default:
      return 'Lectura detenida';
  }
}
