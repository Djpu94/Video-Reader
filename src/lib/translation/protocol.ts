import { z } from 'zod';

/*
 * Cargas y respuestas de los trabajos de traducción (OffscreenJob kind 'translate').
 * Cruzan contextos (content script → SW → offscreen), así que se validan con Zod.
 */

const Lang = z.string().min(2).max(35);

export const TranslateCueSchema = z.object({ id: z.string().min(1), text: z.string() });

export const TranslatePayloadSchema = z.discriminatedUnion('op', [
  /** Traduce frases (con caché). Responde por partes según termina cada lote. */
  z.object({
    op: z.literal('translate'),
    videoId: z.string().min(1),
    trackId: z.string().min(1),
    from: Lang,
    to: Lang,
    cues: z.array(TranslateCueSchema).max(500),
  }),
  /** Descarga el paquete/modelo del par si hace falta. Responde con el avance. */
  z.object({ op: z.literal('prepare'), from: Lang, to: Lang }),
  /** Qué proveedor traduciría el par y si está listo. */
  z.object({ op: z.literal('status'), from: Lang, to: Lang }),
]);
export type TranslatePayload = z.infer<typeof TranslatePayloadSchema>;
export type TranslateRequest = Extract<TranslatePayload, { op: 'translate' }>;

export const TranslationAvailabilitySchema = z.enum(['ready', 'downloadable', 'no']);

export const DownloadProgressSchema = z.object({
  from: Lang,
  to: Lang,
  providerId: z.string(),
  phase: z.enum(['downloading', 'ready', 'error']),
  /** 0..1 */
  progress: z.number().min(0).max(1),
  message: z.string().optional(),
});
export type DownloadProgress = z.infer<typeof DownloadProgressSchema>;

export const TranslateChunkSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('translations'),
    translations: z.array(TranslateCueSchema),
    /** Vinieron de la caché (sin traducir de nuevo). */
    cached: z.boolean(),
    providerId: z.string().optional(),
  }),
  /** Frases que no se pudieron traducir tras reintentarlas una a una. */
  z.object({ kind: z.literal('failed'), ids: z.array(z.string()), reason: z.string() }),
  /** Ningún proveedor traduce este par de idiomas. */
  z.object({ kind: z.literal('unsupported'), from: Lang, to: Lang }),
  z.object({ kind: z.literal('progress'), progress: DownloadProgressSchema }),
  z.object({
    kind: z.literal('status'),
    providerId: z.string().nullable(),
    availability: TranslationAvailabilitySchema,
    download: DownloadProgressSchema.optional(),
  }),
]);
export type TranslateChunk = z.infer<typeof TranslateChunkSchema>;
