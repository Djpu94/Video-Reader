import type { CueSource, SubtitleProvider, Track } from '../../contracts';
import { sameYoutubeLang } from '../../translation/langs';
import { enableCaptions, getPlayer } from '../../youtube/player';
import type { CapturedTimedText, TimedTextCapture } from '../capture-store';
import { cuesFromJson3, playerTracks } from './track-loading';

export interface CaptureProviderOptions {
  capture: TimedTextCapture;
  /** Cuánto esperar a que el reproductor pida la pista tras activar CC. */
  waitMs?: number;
  /** Ocultar los subtítulos mientras se activan solo para capturarlos. */
  hideCaptions?: boolean;
  doc?: Document;
}

/**
 * ¿Esta captura corresponde a `track` de `videoId`? Una traducción de YouTube (tlang) solo vale
 * para la pista traducida a ese idioma.
 */
export function matchesTrack(captured: CapturedTimedText, videoId: string, track: Track): boolean {
  const tlang = track.translatedFrom ? track.lang : null;
  return (
    captured.videoId === videoId &&
    captured.lang === (track.translatedFrom ?? track.lang) &&
    (captured.kind === 'asr') === (track.kind === 'auto') &&
    (tlang && captured.tlang ? sameYoutubeLang(captured.tlang, tlang) : captured.tlang === tlang)
  );
}

/**
 * Proveedor 1: reutiliza la respuesta timedtext (json3) que obtuvo el reproductor. Si aún no la
 * pidió, enciende los subtítulos (botón CC), elige la pista y espera la petición.
 */
export function createCaptureProvider(opts: CaptureProviderOptions): SubtitleProvider {
  const { capture, waitMs = 8_000, hideCaptions = true, doc = document } = opts;
  return {
    id: 'capture',
    priority: 30,
    async isAvailable() {
      return capture.installed && getPlayer(doc) !== null;
    },
    listTracks: (videoId) => playerTracks(videoId),
    async load(videoId, track, signal): Promise<CueSource> {
      const match = (captured: CapturedTimedText) => matchesTrack(captured, videoId, track);
      let captured = capture.find(match);
      if (!captured) {
        const restore = enableCaptions(track, { hide: hideCaptions }, doc);
        try {
          captured = await capture.waitFor(match, waitMs, signal);
        } finally {
          restore();
        }
      }
      return { mode: 'complete', cues: cuesFromJson3(captured.body, track) };
    },
  };
}
