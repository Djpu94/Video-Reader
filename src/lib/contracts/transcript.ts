import { z } from 'zod';

/*
 * Transcripción navegable (prompt 7). El panel lateral solo la lee por el bus:
 * `content/get-transcript` (por revisiones) + `ui/transcript-changed` y `ui/speech-word`.
 */

/** Una frase de la transcripción: el texto original y, si se traduce, su traducción. */
export const TranscriptLineSchema = z.object({
  id: z.string().min(1),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  text: z.string(),
  /** Traducción ya recibida (ausente si no se traduce o aún está en camino). */
  translation: z.string().optional(),
});
export type TranscriptLine = z.infer<typeof TranscriptLineSchema>;

/**
 * Respuesta de `content/get-transcript`. Con `reset` las `lines` son la lista completa, en
 * orden; sin él, solo las frases que cambiaron (o llegaron) después de `sinceRevision`.
 */
export const TranscriptSchema = z.object({
  videoId: z.string().nullable(),
  revision: z.number().int().nonnegative(),
  reset: z.boolean(),
  lines: z.array(TranscriptLineSchema),
  /** Idioma de las frases originales y de la traducción (si se está traduciendo). */
  lang: z.string().optional(),
  translationLang: z.string().optional(),
});
export type Transcript = z.infer<typeof TranscriptSchema>;

/** Rango de una palabra dentro del texto que se está leyendo. */
export const WordRangeSchema = z.object({
  charIndex: z.number().int().nonnegative(),
  charLength: z.number().int().positive(),
});
export type WordRange = z.infer<typeof WordRangeSchema>;

/** La palabra que suena ahora: `translated` indica si se lee la traducción o el original. */
export const SpeechWordSchema = WordRangeSchema.extend({
  cueId: z.string().min(1),
  translated: z.boolean(),
});
export type SpeechWord = z.infer<typeof SpeechWordSchema>;
