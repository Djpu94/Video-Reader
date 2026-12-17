import type { CueSource, SubtitleProvider, Track } from '../../contracts';
import { enableCaptions, getPlayer } from '../../youtube/player';
import type { CapturedTimedText, TimedTextCapture } from '../capture-store';
import { cuesFromJson3, playerTracks } from './shared';

export interface CaptureProviderOptions {
  capture: TimedTextCapture;
  /** Cuánto esperar a que el reproductor pida la pista tras activar CC. */
  waitMs?: number;
  /** Ocultar los subtítulos mientras se activan solo para capturarlos. */
  hideCaptions?: boolean;
  doc?: Document;
}

/** ¿Esta captura corresponde a `track` de `videoId`? Se ignoran las traducciones (tlang). */
export function matchesTrack(item: CapturedTimedText, videoId: string, track: Track): boolean {
  return (
    item.videoId === videoId &&
    item.lang === track.lang &&
    (item.kind === 'asr') === (track.kind === 'auto') &&
    !item.tlang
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
      const match = (item: CapturedTimedText) => matchesTrack(item, videoId, track);
      let item = capture.find(match);
      if (!item) {
        const restore = enableCaptions(track, { hide: hideCaptions }, doc);
        try {
          item = await capture.waitFor(match, waitMs, signal);
        } finally {
          restore();
        }
      }
      return { mode: 'complete', cues: cuesFromJson3(item.body, track) };
    },
  };
}
