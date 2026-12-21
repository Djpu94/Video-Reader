import { z } from 'zod';
import { TrackSchema } from './media';

/** Fuente que entregó los cues: captura de red, panel de transcripción o DOM del reproductor. */
export const SubtitleSourceIdSchema = z.enum(['file', 'capture', 'transcript', 'dom']);
export type SubtitleSourceId = z.infer<typeof SubtitleSourceIdSchema>;

/** `off`: la lectura está apagada y no se buscan subtítulos (prompt 11). */
export const SubtitlesStatusSchema = z.enum([
  'off',
  'loading',
  'ready',
  'no-subtitles',
  'capture-failed',
]);
export type SubtitlesStatus = z.infer<typeof SubtitlesStatusSchema>;

/**
 * Evento `subtitles:state`. La UI de los prompts siguientes se basa en él.
 * En el bus viaja como `background/subtitles-state` (content → SW) y `ui/subtitles-state`
 * (SW → popup/opciones); en el puente de página como `main/subtitles-state`.
 */
export const SubtitlesStateSchema = z.object({
  status: SubtitlesStatusSchema,
  /** Vídeo al que se refiere el estado; ausente fuera de una página de vídeo. */
  videoId: z.string().optional(),
  track: TrackSchema.optional(),
  source: SubtitleSourceIdSchema.optional(),
  cueCount: z.number().int().nonnegative().optional(),
  /** `live`: los cues llegan mientras se reproduce (proveedor DOM). */
  mode: z.enum(['complete', 'live']).optional(),
  /** Pistas disponibles (listTracks del proveedor usado). */
  tracks: z.array(TrackSchema).optional(),
});
export type SubtitlesState = z.infer<typeof SubtitlesStateSchema>;
