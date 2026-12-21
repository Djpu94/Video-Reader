import { z } from 'zod';

/** Origen de un cue: pista manual, autogenerada, traducción automática o archivo del usuario. */
export const CueSourceKindSchema = z.enum(['manual', 'auto', 'translated', 'file']);
export type CueSourceKind = z.infer<typeof CueSourceKindSchema>;

/** Palabra con su desfase relativo al inicio del cue (subtítulos auto de YouTube). */
export const CueWordSchema = z.object({
  offsetMs: z.number().int().nonnegative(),
  text: z.string(),
});
export type CueWord = z.infer<typeof CueWordSchema>;

/** Un fragmento de subtítulo con tiempo absoluto en el vídeo. */
export const CueSchema = z
  .object({
    id: z.string().min(1),
    startMs: z.number().int().nonnegative(),
    endMs: z.number().int().nonnegative(),
    text: z.string(),
    words: z.array(CueWordSchema).optional(),
    /** Código BCP 47, p. ej. "es", "en-US". */
    lang: z.string().min(1),
    source: CueSourceKindSchema,
  })
  .refine((c) => c.endMs >= c.startMs, { message: 'endMs debe ser >= startMs', path: ['endMs'] });
export type Cue = z.infer<typeof CueSchema>;

export const TrackKindSchema = z.enum(['manual', 'auto']);
export type TrackKind = z.infer<typeof TrackKindSchema>;

/** Pista de subtítulos disponible para un vídeo. */
export const TrackSchema = z.object({
  id: z.string().min(1),
  lang: z.string().min(1),
  label: z.string(),
  kind: TrackKindSchema,
  isTranslatable: z.boolean(),
  /**
   * Traducción automática de YouTube (prompt 11): `lang` es el idioma al que traduce y este, el
   * de la pista original.
   */
  translatedFrom: z.string().min(1).optional(),
});
export type Track = z.infer<typeof TrackSchema>;

export const VoiceQualitySchema = z.enum(['system', 'neural']);
export type VoiceQuality = z.infer<typeof VoiceQualitySchema>;

/** Voz ofrecida por un SpeechProvider. */
export const VoiceSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  lang: z.string().min(1),
  providerId: z.string().min(1),
  quality: VoiceQualitySchema,
  installed: z.boolean(),
  sizeBytes: z.number().int().nonnegative().optional(),
});
export type Voice = z.infer<typeof VoiceSchema>;
