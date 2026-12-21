import type { Cue, Transcript, TranscriptLine } from '../contracts';
import type { CuesUpdate } from './controller';

/*
 * Content script: la transcripción que consume el panel lateral (prompt 7).
 * Junta las frases originales (MAIN world) con su traducción (lo que entrega CueTranslator al
 * planificador) y numera cada cambio con una revisión: el panel pide solo lo nuevo.
 */

export interface TranscriptFeedOptions {
  /** Algo cambió; se agrupan los cambios seguidos (las traducciones llegan por lotes). */
  onChange?: (videoId: string | null, revision: number) => void;
  notifyDelayMs?: number;
}

interface Entry {
  line: TranscriptLine;
  /** Última revisión en la que cambió esta frase. */
  revision: number;
}

const NOTIFY_DELAY_MS = 250;

export class TranscriptFeed {
  readonly #opts: TranscriptFeedOptions;
  #videoId: string | null = null;
  #revision = 0;
  /** Revisión del último cambio que obliga a mandar la lista entera (otro vídeo, reordenación). */
  #resetRevision = 0;
  #entries: Entry[] = [];
  readonly #byId = new Map<string, Entry>();
  #lang: string | undefined;
  #translationLang: string | undefined;
  #notifyTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(opts: TranscriptFeedOptions = {}) {
    this.#opts = opts;
  }

  get revision(): number {
    return this.#revision;
  }

  /** Frases originales del vídeo: una lista nueva o (en vivo) un lote más. */
  setOriginal(update: CuesUpdate): void {
    const isNewList = !update.append || update.videoId !== this.#videoId;
    if (isNewList) this.#reset(update.videoId);
    const revision = isNewList ? this.#revision : ++this.#revision;
    let outOfOrder = false;
    for (const cue of update.cues) {
      const existing = this.#byId.get(cue.id);
      if (existing) {
        existing.line = { ...existing.line, ...lineTiming(cue), text: cue.text };
        existing.revision = revision;
        continue;
      }
      const last = this.#entries.at(-1);
      if (last && last.line.startMs > cue.startMs) outOfOrder = true;
      const entry = { line: { id: cue.id, ...lineTiming(cue), text: cue.text }, revision };
      this.#entries.push(entry);
      this.#byId.set(cue.id, entry);
    }
    if (outOfOrder) {
      this.#entries.sort((a, b) => a.line.startMs - b.line.startMs);
      this.#resetRevision = this.#revision;
    }
    this.#lang = update.cues[0]?.lang ?? this.#lang;
    this.#changed();
  }

  /**
   * Lo que se va a leer. Las frases `translated` aportan su traducción; `replace` (lista nueva)
   * descarta las traducciones anteriores (otro idioma destino, o se dejó de traducir).
   */
  setRead(cues: readonly Cue[], replace: boolean): void {
    const revision = ++this.#revision;
    if (replace) {
      this.#translationLang = undefined;
      for (const entry of this.#entries) {
        if (entry.line.translation === undefined) continue;
        const { translation: _dropped, ...line } = entry.line;
        entry.line = line;
        entry.revision = revision;
      }
    }
    for (const cue of cues) {
      if (cue.source !== 'translated') continue;
      this.#translationLang = cue.lang;
      const entry = this.#byId.get(cue.id);
      // Texto vacío: la traducción aún está en camino.
      if (!entry || !cue.text || entry.line.translation === cue.text) continue;
      entry.line = { ...entry.line, translation: cue.text };
      entry.revision = revision;
    }
    this.#changed();
  }

  /** Sin frases (otro vídeo cargando, sin subtítulos...). */
  clear(videoId: string | null = null): void {
    if (!this.#entries.length && videoId === this.#videoId) return;
    this.#reset(videoId);
    this.#changed();
  }

  /** Todo (`reset`) o solo lo cambiado después de `sinceRevision`. */
  snapshot(sinceRevision?: number): Transcript {
    const reset =
      sinceRevision === undefined ||
      sinceRevision < this.#resetRevision ||
      sinceRevision > this.#revision;
    const entries = reset ? this.#entries : this.#entries.filter((e) => e.revision > sinceRevision);
    return {
      videoId: this.#videoId,
      revision: this.#revision,
      reset,
      lines: entries.map((e) => e.line),
      ...(this.#lang ? { lang: this.#lang } : {}),
      ...(this.#translationLang ? { translationLang: this.#translationLang } : {}),
    };
  }

  dispose(): void {
    clearTimeout(this.#notifyTimer);
  }

  #reset(videoId: string | null) {
    this.#videoId = videoId;
    this.#entries = [];
    this.#byId.clear();
    this.#lang = undefined;
    this.#translationLang = undefined;
    this.#resetRevision = ++this.#revision;
  }

  #changed() {
    if (!this.#opts.onChange || this.#notifyTimer !== undefined) return;
    this.#notifyTimer = setTimeout(() => {
      this.#notifyTimer = undefined;
      this.#opts.onChange?.(this.#videoId, this.#revision);
    }, this.#opts.notifyDelayMs ?? NOTIFY_DELAY_MS);
  }
}

function lineTiming(cue: Cue): Pick<TranscriptLine, 'startMs' | 'endMs'> {
  return { startMs: cue.startMs, endMs: cue.endMs };
}
