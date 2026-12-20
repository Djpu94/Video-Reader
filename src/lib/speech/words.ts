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

/**
 * Pasa una palabra de lo que se dice (`spoken`, ya con filtros y diccionario) al texto de la
 * frase (`source`), que es lo que se ve en el panel. Busca la misma palabra cerca de su
 * posición proporcional; si no está (el diccionario la cambió), usa la palabra equivalente
 * por orden.
 */
export function mapWordToSource(
  spoken: string,
  source: string,
  word: WordRange,
): WordRange | undefined {
  if (spoken === source) return word;
  const sourceWords = wordRanges(source);
  if (!sourceWords.length) return undefined;
  const spokenWords = wordRanges(spoken);
  const order = Math.max(
    spokenWords.findIndex((w) => w.charIndex + w.charLength > word.charIndex),
    0,
  );
  const expected = Math.min(
    Math.round((order * sourceWords.length) / Math.max(spokenWords.length, 1)),
    sourceWords.length - 1,
  );
  const needle = spoken.slice(word.charIndex, word.charIndex + word.charLength).toLowerCase();
  let best: { word: WordRange; distance: number } | undefined;
  sourceWords.forEach((candidate, i) => {
    const text = source.slice(candidate.charIndex, candidate.charIndex + candidate.charLength);
    if (text.toLowerCase() !== needle) return;
    const distance = Math.abs(i - expected);
    if (!best || distance < best.distance) best = { word: candidate, distance };
  });
  return best?.word ?? sourceWords[expected];
}
