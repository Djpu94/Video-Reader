import type { Cue, Track } from '../../contracts';
import { waitForPlayerResponse } from '../../youtube/player';
import { parseJson3 } from '../json3';
import { segmentAutoCues } from '../segmenter';
import { tracksFromPlayerResponse } from '../tracks';

export class EmptySubtitlesError extends Error {
  constructor(message = 'La respuesta no trae subtítulos') {
    super(message);
    this.name = 'EmptySubtitlesError';
  }
}

/** Pistas del reproductor para `videoId` (espera a que exista su respuesta). */
export async function playerTracks(videoId: string, timeoutMs = 10_000): Promise<Track[]> {
  return tracksFromPlayerResponse(await waitForPlayerResponse(videoId, undefined, timeoutMs));
}

/** Las pistas automáticas se segmentan en frases; las manuales se respetan tal cual. */
export function finishCues(cues: Cue[], track: Track): Cue[] {
  return track.kind === 'auto' ? segmentAutoCues(cues) : cues;
}

export function cuesFromJson3(body: string, track: Track): Cue[] {
  if (!body.trim()) throw new EmptySubtitlesError('timedtext devolvió un cuerpo vacío');
  return finishCues(parseJson3(body, { lang: track.lang, kind: track.kind }), track);
}
