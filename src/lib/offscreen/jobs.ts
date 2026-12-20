import { z } from 'zod';
import { TtsPayloadSchema } from '../speech/neural/protocol';
import { TranslatePayloadSchema } from '../translation/protocol';

/*
 * Contrato OffscreenJob = { kind: 'translate' | 'tts', id, payload }, con respuestas transmitidas
 * por partes (streaming) sobre un puerto runtime:
 *
 *   cliente (content script, popup, opciones) ──port "job"──▶ SW ──port "offscreen-job"──▶ offscreen
 *
 * El SW crea el documento offscreen bajo demanda y reenvía los mensajes en ambos sentidos.
 * El primer mensaje del cliente es el trabajo; después llegan `chunk`* y un `done` o un `error`.
 * Cerrar el puerto cancela el trabajo (salvo los que deban seguir solos, p. ej. una descarga).
 * 'tts' (prompt 6): voz neuronal Piper, ver src/lib/speech/neural/protocol.ts.
 */

export const CLIENT_PORT = 'job';
export const OFFSCREEN_PORT = 'offscreen-job';

export const OffscreenJobSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('translate'),
    id: z.string().min(1),
    payload: TranslatePayloadSchema,
  }),
  z.object({ kind: z.literal('tts'), id: z.string().min(1), payload: TtsPayloadSchema }),
]);
export type OffscreenJob = z.infer<typeof OffscreenJobSchema>;
export type JobKind = OffscreenJob['kind'];

export const JobMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('chunk'), id: z.string(), data: z.unknown() }),
  z.object({ type: z.literal('done'), id: z.string() }),
  z.object({
    type: z.literal('error'),
    id: z.string(),
    error: z.object({ code: z.string(), message: z.string() }),
  }),
]);
export type JobMessage = z.infer<typeof JobMessageSchema>;

export class JobError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'JobError';
  }
}

/** Puerto mínimo (subconjunto de chrome.runtime.Port; testeable sin navegador). */
export interface PortLike {
  readonly name: string;
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: {
    addListener(cb: (message: unknown) => void): void;
    removeListener(cb: (message: unknown) => void): void;
  };
  onDisconnect: {
    addListener(cb: () => void): void;
    removeListener(cb: () => void): void;
  };
}
