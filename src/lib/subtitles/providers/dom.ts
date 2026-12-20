import type { Cue, CueSource, CueSourceKind, SubtitleProvider, Track } from '../../contracts';
import {
  captionsButton,
  currentTimeMs,
  enableCaptions,
  getPlayer,
  SELECTORS,
} from '../../youtube/player';
import { normalizeText } from '../json3';
import { UNKNOWN_LANG } from '../language';
import { playerTracks } from './track-loading';

/*
 * Proveedor 3: lee los subtítulos que el reproductor pinta (.ytp-caption-segment) con un
 * MutationObserver. Es "live": solo conoce las frases a medida que se reproducen.
 */

interface ActiveLine {
  text: string;
  startMs: number;
}

/**
 * Convierte instantáneas de las líneas en pantalla en cues. Una línea que crece (ASR que añade
 * palabras) sigue siendo la misma; cuando desaparece o cambia, se cierra como cue.
 */
export class DomCaptionTracker {
  #active: ActiveLine[] = [];
  #count = 0;

  constructor(
    private readonly lang: string,
    private readonly source: CueSourceKind,
    private readonly idPrefix = 'd',
  ) {}

  update(lines: string[], nowMs: number): Cue[] {
    const remaining = [...this.#active];
    const next: ActiveLine[] = [];
    for (const raw of lines) {
      const text = normalizeText(raw);
      if (!text) continue;
      const i = remaining.findIndex((a) => text === a.text || text.startsWith(`${a.text} `));
      const prev = i >= 0 ? remaining.splice(i, 1)[0] : undefined;
      next.push({ text, startMs: prev?.startMs ?? nowMs });
    }
    this.#active = next;
    return remaining.map((a) => this.#cue(a, nowMs));
  }

  flush(nowMs: number): Cue[] {
    const out = this.#active.map((a) => this.#cue(a, nowMs));
    this.#active = [];
    return out;
  }

  #cue(line: ActiveLine, nowMs: number): Cue {
    return {
      id: `${this.idPrefix}${this.#count++}`,
      startMs: line.startMs,
      endMs: Math.max(line.startMs, nowMs),
      text: line.text,
      lang: this.lang,
      source: this.source,
    };
  }
}

/** Texto de cada línea visual de subtítulos en pantalla. */
export function readCaptionLines(root: ParentNode): string[] {
  const lines = [...root.querySelectorAll(SELECTORS.line)];
  if (lines.length) {
    return lines.map((line) =>
      [...line.querySelectorAll(SELECTORS.segment)].map((s) => s.textContent ?? '').join(' '),
    );
  }
  return [...root.querySelectorAll(SELECTORS.segment)].map((s) => s.textContent ?? '');
}

/** Pista sintética cuando no hay metadatos: el idioma se detecta después. */
export const DOM_FALLBACK_TRACK: Track = {
  id: 'dom',
  lang: UNKNOWN_LANG,
  label: 'Subtítulos en pantalla',
  kind: 'auto',
  isTranslatable: false,
};

export interface DomProviderOptions {
  doc?: Document;
  tracksTimeoutMs?: number;
}

export function createDomProvider(opts: DomProviderOptions = {}): SubtitleProvider {
  const doc = opts.doc ?? document;
  return {
    id: 'dom',
    priority: 10,
    async isAvailable() {
      return getPlayer(doc) !== null && captionsButton(doc) !== null;
    },
    async listTracks(videoId) {
      try {
        return await playerTracks(videoId, opts.tracksTimeoutMs ?? 3_000);
      } catch {
        return [DOM_FALLBACK_TRACK]; // sin respuesta del reproductor: leer lo que haya en pantalla
      }
    },
    async load(_videoId, track): Promise<CueSource> {
      const known = track.id === DOM_FALLBACK_TRACK.id ? undefined : track;
      const kind: CueSourceKind = track.kind === 'auto' ? 'auto' : 'manual';
      return {
        mode: 'live',
        subscribe(cb) {
          const restore = enableCaptions(known, { hide: false }, doc);
          const tracker = new DomCaptionTracker(track.lang, kind);
          const root = getPlayer(doc) ?? doc.body;
          let scheduled = false;
          const read = () => {
            scheduled = false;
            const cues = tracker.update(readCaptionLines(root), currentTimeMs(doc));
            if (cues.length) cb(cues);
          };
          const observer = new MutationObserver(() => {
            if (scheduled) return;
            scheduled = true;
            queueMicrotask(read);
          });
          observer.observe(root, { childList: true, subtree: true, characterData: true });
          read();
          return () => {
            observer.disconnect();
            restore();
          };
        },
      };
    },
  };
}
