import { z } from 'zod';
import type { Cue, CueWord, TrackKind } from '../contracts';

/*
 * Formato json3 de timedtext (el que pide el reproductor web con `fmt=json3`):
 *   { wireMagic: 'pb3', pens, wsWinStyles, wpWinPositions, events: [...] }
 * Cada evento con `segs` es un fragmento en pantalla. En las pistas automáticas (ASR) cada seg es
 * una palabra con `tOffsetMs` relativo a `tStartMs`, y hay eventos `aAppend` que solo añaden "\n".
 * Se valida en modo laxo: YouTube agrega campos sin avisar.
 */
const SegSchema = z.looseObject({
  utf8: z.string().optional(),
  tOffsetMs: z.number().optional(),
});
const EventSchema = z.looseObject({
  tStartMs: z.number().optional(),
  dDurationMs: z.number().optional(),
  aAppend: z.number().optional(),
  segs: z.array(SegSchema).optional(),
});
export const Json3Schema = z.looseObject({ events: z.array(EventSchema).default([]) });
export type Json3 = z.infer<typeof Json3Schema>;

export interface Json3ParseOptions {
  lang: string;
  kind: TrackKind;
  /** Prefijo de los ids (por defecto "c"). */
  idPrefix?: string;
}

const ms = (n: number | undefined) => Math.max(0, Math.round(n ?? 0));
export const normalizeText = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * json3 → Cue[] (uno por evento con texto). En pistas automáticas conserva las palabras con su
 * desfase (`words`), que luego usa el segmentador para formar frases.
 * Lanza si el cuerpo no es JSON o no tiene forma de json3.
 */
export function parseJson3(input: unknown, opts: Json3ParseOptions): Cue[] {
  const raw = typeof input === 'string' ? (JSON.parse(input) as unknown) : input;
  const { events } = Json3Schema.parse(raw);
  const prefix = opts.idPrefix ?? 'c';
  const source = opts.kind === 'auto' ? 'auto' : 'manual';
  const cues: Cue[] = [];

  const sorted = events
    .filter((e) => e.segs?.length)
    .sort((a, b) => ms(a.tStartMs) - ms(b.tStartMs));

  for (const event of sorted) {
    const segs = event.segs ?? [];
    const text = normalizeText(segs.map((s) => s.utf8 ?? '').join(''));
    if (!text) continue; // "\n" de los aAppend, eventos vacíos
    const startMs = ms(event.tStartMs);
    const endMs = startMs + ms(event.dDurationMs);
    const cue: Cue = {
      id: `${prefix}${cues.length}`,
      startMs,
      endMs,
      text,
      lang: opts.lang,
      source,
    };

    if (opts.kind === 'auto' || segs.some((s) => s.tOffsetMs !== undefined)) {
      const words: CueWord[] = [];
      for (const seg of segs) {
        const word = normalizeText(seg.utf8 ?? '');
        if (word) words.push({ offsetMs: ms(seg.tOffsetMs), text: word });
      }
      if (words.length) cue.words = words;
    }
    cues.push(cue);
  }
  return cues;
}
