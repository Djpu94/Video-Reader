import type { SpeechWord, Transcript, TranscriptLine } from '@/lib/contracts';
import { UI_LOCALE } from '@/lib/i18n';

/*
 * Lógica pura del panel de transcripción: fusión de cambios por revisión, qué texto se ve,
 * búsqueda (sin mayúsculas ni tildes), resaltados y formato del tiempo. Sin DOM.
 */

export interface TranscriptData {
  videoId: string | null;
  lines: readonly TranscriptLine[];
  lang?: string | undefined;
  translationLang?: string | undefined;
}

export const EMPTY_TRANSCRIPT: TranscriptData = { videoId: null, lines: [] };

/** Aplica una respuesta de `content/get-transcript` (completa o solo cambios). */
export function mergeTranscript(previous: TranscriptData, update: Transcript): TranscriptData {
  const meta = {
    videoId: update.videoId,
    lang: update.lang,
    translationLang: update.translationLang,
  };
  if (update.reset) return { ...meta, lines: update.lines };
  const lines = [...previous.lines];
  const indexById = new Map(lines.map((line, index) => [line.id, index]));
  let appended = false;
  for (const line of update.lines) {
    const index = indexById.get(line.id);
    if (index === undefined) {
      indexById.set(line.id, lines.push(line) - 1);
      appended = true;
    } else {
      lines[index] = line;
    }
  }
  if (appended) lines.sort((a, b) => a.startMs - b.startMs);
  return { ...meta, lines };
}

export type TranscriptView = 'original' | 'translated';

/** Texto de la frase en la vista elegida; sin traducción aún, el original. */
export function lineText(line: TranscriptLine, view: TranscriptView): string {
  return view === 'translated' ? (line.translation ?? line.text) : line.text;
}

/** ¿La vista muestra exactamente el texto que se está leyendo? (para resaltar la palabra). */
export function showsSpokenText(
  line: TranscriptLine,
  view: TranscriptView,
  word: SpeechWord,
): boolean {
  if (word.cueId !== line.id) return false;
  return word.translated ? view === 'translated' && line.translation !== undefined : true;
}

/** Texto plegado (minúsculas, sin tildes) y, por cada carácter, su posición en el original. */
function fold(text: string): { folded: string; origin: number[] } {
  let folded = '';
  const origin: number[] = [];
  let index = 0;
  for (const char of text) {
    const plain = char.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase(UI_LOCALE);
    for (const unit of plain) {
      folded += unit;
      origin.push(index);
    }
    index += char.length;
  }
  origin.push(index);
  return { folded, origin };
}

function foldQuery(query: string): string {
  return fold(query.trim()).folded;
}

export interface TextRange {
  start: number;
  end: number;
}

/** Apariciones de `query` en `text` (posiciones del texto original). */
export function findInText(text: string, query: string): TextRange[] {
  const needle = foldQuery(query);
  if (!needle) return [];
  const { folded, origin } = fold(text);
  const ranges: TextRange[] = [];
  for (
    let at = folded.indexOf(needle);
    at !== -1;
    at = folded.indexOf(needle, at + needle.length)
  ) {
    ranges.push({ start: origin[at] ?? 0, end: origin[at + needle.length] ?? text.length });
  }
  return ranges;
}

export interface SearchMatch extends TextRange {
  lineIndex: number;
}

/** Todas las apariciones en la transcripción, en orden. */
export function searchLines(
  lines: readonly TranscriptLine[],
  view: TranscriptView,
  query: string,
): SearchMatch[] {
  if (!foldQuery(query)) return [];
  const matches: SearchMatch[] = [];
  lines.forEach((line, lineIndex) => {
    for (const range of findInText(lineText(line, view), query)) {
      matches.push({ lineIndex, ...range });
    }
  });
  return matches;
}

export interface Segment {
  text: string;
  match: boolean;
  /** Es la aparición elegida con "anterior/siguiente". */
  activeMatch: boolean;
  word: boolean;
}

/** Corta `text` en tramos según las apariciones de la búsqueda y la palabra que suena. */
export function segments(
  text: string,
  matches: readonly TextRange[],
  activeMatch: TextRange | undefined,
  word: TextRange | undefined,
): Segment[] {
  const cuts = new Set([0, text.length]);
  for (const r of [...matches, ...(word ? [word] : [])]) {
    cuts.add(Math.max(0, Math.min(r.start, text.length)));
    cuts.add(Math.max(0, Math.min(r.end, text.length)));
  }
  const points = [...cuts].sort((a, b) => a - b);
  const inside = (r: TextRange | undefined, at: number) => !!r && at >= r.start && at < r.end;
  const result: Segment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i] as number;
    const end = points[i + 1] as number;
    if (end <= start) continue;
    result.push({
      text: text.slice(start, end),
      match: matches.some((r) => inside(r, start)),
      activeMatch: inside(activeMatch, start),
      word: inside(word, start),
    });
  }
  return result;
}

/** 83_000 → "1:23"; 3_723_000 → "1:02:03". */
export function formatTimestamp(ms: number): string {
  const total = Math.floor(ms / 1000);
  const seconds = String(total % 60).padStart(2, '0');
  const minutes = Math.floor(total / 60) % 60;
  const hours = Math.floor(total / 3600);
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${minutes}:${seconds}`;
}
