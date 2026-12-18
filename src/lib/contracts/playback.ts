import { z } from 'zod';

export const PlaybackStatusSchema = z.enum(['reading', 'paused', 'ad', 'idle']);
export type PlaybackStatus = z.infer<typeof PlaybackStatusSchema>;

/**
 * Evento `playback:state`. Lo usan la UI y la transcripción.
 * - reading: el vídeo avanza y la lectura está activa (`currentCueId` = frase que suena, o null
 *   entre frases);
 * - paused: vídeo en pausa; ad: anuncio en curso; idle: lectura apagada o sin frases.
 * En el bus viaja como `background/playback-state` → `ui/playback-state`.
 */
export const PlaybackStateSchema = z.object({
  status: PlaybackStatusSchema,
  currentCueId: z.string().nullable(),
  videoId: z.string().optional(),
  /** Texto de la frase que suena (para "Ahora suena" en la UI). Opcional: añadido en el prompt 4. */
  currentText: z.string().optional(),
});
export type PlaybackState = z.infer<typeof PlaybackStateSchema>;
