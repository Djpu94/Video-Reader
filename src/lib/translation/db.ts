import Dexie, { type DexieOptions, type Table } from 'dexie';

/*
 * Base de datos local de la extensión (IndexedDB del origen chrome-extension://, no de YouTube).
 * Vive en el documento offscreen: allí se traduce y allí se guardan caché y modelos.
 */

export interface TranslationRow {
  videoId: string;
  trackId: string;
  targetLang: string;
  cueId: string;
  /** Texto original: si cambia, la entrada ya no vale. */
  sourceText: string;
  text: string;
  providerId: string;
  createdAt: number;
}

export interface ModelFileRow {
  /** URL del archivo en el registro de modelos. */
  url: string;
  sha256: string;
  size: number;
  data: ArrayBuffer;
  savedAt: number;
}

export interface KeyValueRow {
  key: string;
  value: unknown;
  savedAt: number;
}

export class VideoReaderDB extends Dexie {
  translations!: Table<TranslationRow, [string, string, string, string]>;
  modelFiles!: Table<ModelFileRow, string>;
  kv!: Table<KeyValueRow, string>;

  /** `options` permite inyectar otro IndexedDB (tests). */
  constructor(name = 'video-reader', options?: DexieOptions) {
    super(name, options);
    this.version(1).stores({
      // Clave: (videoId, trackId, targetLang, cueId)
      translations: '[videoId+trackId+targetLang+cueId], videoId, createdAt',
      modelFiles: 'url, savedAt',
      kv: 'key',
    });
  }
}

export type TranslationKey = Pick<TranslationRow, 'videoId' | 'trackId' | 'targetLang'>;

/** Caché persistente de traducciones por (videoId, trackId, targetLang, cueId). */
export class TranslationCache {
  constructor(private readonly db: VideoReaderDB) {}

  /** Traducciones guardadas para estas frases (solo si el texto original no cambió). */
  async getMany(
    key: TranslationKey,
    cues: readonly { id: string; text: string }[],
  ): Promise<Map<string, string>> {
    const rows = await this.db.translations.bulkGet(
      cues.map(
        (c) => [key.videoId, key.trackId, key.targetLang, c.id] as [string, string, string, string],
      ),
    );
    const out = new Map<string, string>();
    rows.forEach((row, i) => {
      const cue = cues[i];
      if (row && cue && row.sourceText === cue.text) out.set(cue.id, row.text);
    });
    return out;
  }

  async putMany(
    key: TranslationKey,
    providerId: string,
    items: readonly { id: string; sourceText: string; text: string }[],
  ): Promise<void> {
    const now = Date.now();
    await this.db.translations.bulkPut(
      items.map((it) => ({
        ...key,
        cueId: it.id,
        sourceText: it.sourceText,
        text: it.text,
        providerId,
        createdAt: now,
      })),
    );
  }
}
