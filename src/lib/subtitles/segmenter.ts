import type { Cue } from '../contracts';
import { normalizeText } from './json3';

export interface SegmenterOptions {
  /** Silencio entre palabras que corta la frase. */
  pauseMs?: number;
  maxWords?: number;
  maxDurationMs?: number;
  idPrefix?: string;
}

export const SEGMENTER_DEFAULTS = {
  pauseMs: 700,
  maxWords: 20,
  maxDurationMs: 8_000,
  idPrefix: 's',
} as const;

interface AbsWord {
  start: number;
  end: number;
  text: string;
}

/** Fin de frase: . ! ? … (y equivalentes CJK), con comillas o paréntesis de cierre opcionales. */
const SENTENCE_END = /[.!?…。！？]["'”’»)\]]*$/;
/** Idiomas que no separan palabras con espacios. */
const NO_SPACES = /^(ja|zh|th|lo|my|km)\b/i;

/** Palabras con tiempo absoluto. Si un cue no trae `words`, reparte su texto de forma lineal. */
function flatten(cues: Cue[]): AbsWord[] {
  const out: AbsWord[] = [];
  for (const cue of cues) {
    const words =
      cue.words && cue.words.length > 0
        ? cue.words
        : (() => {
            const tokens = cue.text.split(/\s+/).filter(Boolean);
            const step = (cue.endMs - cue.startMs) / Math.max(1, tokens.length);
            return tokens.map((text, i) => ({ offsetMs: Math.round(i * step), text }));
          })();
    const base = out.length;
    words.forEach((w, i) => {
      const start = cue.startMs + w.offsetMs;
      const next = words[i + 1];
      const end = next ? cue.startMs + next.offsetMs : cue.endMs;
      out.push({ start, end: Math.max(start, end), text: w.text });
    });
    // Los eventos ASR se solapan (la ventana sigue en pantalla): el fin real de la última palabra
    // no puede pasar del inicio de la siguiente.
    const prevLast = out[base - 1];
    const first = out[base];
    if (prevLast && first && prevLast.end > first.start) {
      prevLast.end = Math.max(prevLast.start, first.start);
    }
  }
  return out;
}

/**
 * Une las palabras de subtítulos automáticos en frases: corta en puntuación final, en pausas
 * mayores que `pauseMs` y al superar `maxWords` palabras o `maxDurationMs`.
 * Conserva los tiempos por palabra (relativos al inicio de cada frase nueva).
 */
export function segmentAutoCues(cues: Cue[], options: SegmenterOptions = {}): Cue[] {
  const opts = { ...SEGMENTER_DEFAULTS, ...options };
  const first = cues[0];
  if (!first) return [];
  const { lang, source } = first;
  const sep = NO_SPACES.test(lang) ? '' : ' ';
  const words = flatten([...cues].sort((a, b) => a.startMs - b.startMs));

  const out: Cue[] = [];
  let current: AbsWord[] = [];
  const flush = () => {
    const head = current[0];
    const tail = current[current.length - 1];
    if (!head || !tail) return;
    out.push({
      id: `${opts.idPrefix}${out.length}`,
      startMs: head.start,
      endMs: tail.end,
      text: normalizeText(current.map((w) => w.text).join(sep)),
      words: current.map((w) => ({ offsetMs: w.start - head.start, text: w.text })),
      lang,
      source,
    });
    current = [];
  };

  for (const word of words) {
    const head = current[0];
    const prev = current[current.length - 1];
    if (head && prev) {
      const pause = word.start - prev.end > opts.pauseMs;
      const tooMany = current.length >= opts.maxWords;
      const tooLong = word.end - head.start > opts.maxDurationMs;
      if (pause || tooMany || tooLong) flush();
    }
    current.push(word);
    if (SENTENCE_END.test(word.text)) flush();
  }
  flush();
  return out;
}
