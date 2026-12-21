import { z } from 'zod';

/*
 * Trabajos `tts` del documento offscreen (contrato OffscreenJob del prompt 5):
 * - synthesize: síntesis adelantada (carga la voz si hace falta); responde con la duración real.
 * - speak: sintetiza si hace falta y reproduce; el trabajo termina cuando acaba el audio.
 *   Cerrar el puerto (abortar) corta la voz al momento.
 */

const VoiceTextSchema = z.object({
  voiceId: z.string().min(1),
  text: z.string().min(1).max(2_000),
  /** Velocidad pedida (1 = natural). */
  rate: z.number().positive().max(8),
});

export const TtsPayloadSchema = z.discriminatedUnion('op', [
  VoiceTextSchema.extend({ op: z.literal('synthesize') }),
  VoiceTextSchema.extend({ op: z.literal('speak'), volume: z.number().min(0).max(1) }),
]);
export type TtsPayload = z.infer<typeof TtsPayloadSchema>;

export const TtsChunkSchema = z.discriminatedUnion('kind', [
  /** Audio listo: dura `durationMs` reproducido a `synthRate`. */
  z.object({
    kind: z.literal('synthesized'),
    durationMs: z.number().nonnegative(),
    synthRate: z.number().positive(),
  }),
  z.object({ kind: z.literal('started'), durationMs: z.number().nonnegative() }),
]);
export type TtsChunk = z.infer<typeof TtsChunkSchema>;

/** Códigos de error de un trabajo `tts` (JobError.code). */
export const TTS_ERRORS = {
  missing: 'voice-missing',
  corrupt: 'voice-corrupt',
  failed: 'voice-failed',
} as const;
