import type { WordRange } from '../contracts/transcript';

/*
 * Palabras de una frase para resaltar la que suena (prompt 7).
 * - Voz del sistema: `onboundary` da el índice; si no da la longitud, se completa aquí.
 * - Voz neuronal (sin eventos de palabra): estimación proporcional a la duración real.
 */

const WORD = /[\p{L}\p{N}](?:[\p{L}\p{N}'’-]*[\p{L}\p{N}])?/gu;

export function wordRanges(text: string): WordRange[] {
  return Array.from(text.matchAll(WORD), (match) => ({
    charIndex: match.index,
    charLength: match[0].length,
  }));
}

/** La palabra que empieza en `charIndex` o lo contiene (o la siguiente, si cae en un espacio). */
export function wordAt(text: string, charIndex: number): WordRange | undefined {
  return wordRanges(text).find((w) => charIndex < w.charIndex + w.charLength);
}

export interface TimedWord {
  /** ms desde que empieza a sonar la frase. */
  atMs: number;
  word: WordRange;
}

/** Cada palabra empieza en la misma proporción de la duración que de los caracteres. */
export function proportionalTimeline(text: string, durationMs: number): TimedWord[] {
  const total = Math.max(text.length, 1);
  return wordRanges(text).map((word) => ({
    atMs: Math.round((durationMs * word.charIndex) / total),
    word,
  }));
}

/** Avisa de cada palabra a su tiempo estimado hasta que `signal` se aborta. */
export function playWordTimeline(
  text: string,
  durationMs: number,
  onWord: (word: WordRange) => void,
  signal: AbortSignal,
): void {
  if (signal.aborted) return;
  const timers = proportionalTimeline(text, durationMs).map(({ atMs, word }) =>
    setTimeout(() => onWord(word), atMs),
  );
  signal.addEventListener('abort', () => timers.forEach(clearTimeout), { once: true });
}
