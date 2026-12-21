import type { Cue, CueSource, SubtitleProvider, Track } from '../../contracts';
import type { TimedText } from '../formats';
import { UNKNOWN_LANG } from '../language';

/*
 * Proveedor 0 (prompt 9): subtítulos de un archivo SRT o VTT que carga la persona. Cuando hay
 * archivo para el vídeo, va antes que los demás (prioridad más alta). Vive en memoria: al
 * recargar la pestaña se vuelve a los subtítulos de YouTube.
 */

export interface SubtitleFile {
  name: string;
  cues: TimedText[];
  /** Idioma si se sabe; si no, el orquestador lo detecta con el texto. */
  lang?: string | undefined;
}

export const FILE_PROVIDER_PRIORITY = 100;

/** Archivos cargados, por vídeo. */
export class SubtitleFileStore {
  readonly #files = new Map<string, SubtitleFile>();

  set(videoId: string, file: SubtitleFile): void {
    this.#files.set(videoId, file);
  }
  get(videoId: string): SubtitleFile | undefined {
    return this.#files.get(videoId);
  }
  delete(videoId: string): boolean {
    return this.#files.delete(videoId);
  }
}

export function fileTrack(file: SubtitleFile): Track {
  return {
    id: `file:${file.name}`,
    lang: file.lang ?? UNKNOWN_LANG,
    label: file.name,
    kind: 'manual',
    isTranslatable: true,
  };
}

export function createFileProvider(store: SubtitleFileStore): SubtitleProvider {
  return {
    id: 'file',
    priority: FILE_PROVIDER_PRIORITY,
    isAvailable: async ({ videoId }) => store.get(videoId) !== undefined,
    listTracks: async (videoId) => {
      const file = store.get(videoId);
      return file ? [fileTrack(file)] : [];
    },
    async load(videoId, track): Promise<CueSource> {
      const file = store.get(videoId);
      if (!file) return { mode: 'complete', cues: [] };
      const cues: Cue[] = file.cues.map((cue, i) => ({
        id: `f${i + 1}`,
        startMs: cue.startMs,
        endMs: cue.endMs,
        text: cue.text,
        lang: track.lang,
        source: 'file',
      }));
      return { mode: 'complete', cues };
    },
  };
}
