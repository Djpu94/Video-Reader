import { browser } from 'wxt/browser';
import { CLIENT_PORT, JobError, JobMessageSchema, type OffscreenJob, type PortLike } from './jobs';

export interface RunJobOptions {
  onChunk: (data: unknown) => void;
  signal?: AbortSignal;
  /** Para tests: cómo abrir el puerto hacia el SW. */
  connect?: (name: string) => PortLike;
}

const defaultConnect = (name: string) => browser.runtime.connect({ name }) as unknown as PortLike;

/**
 * Lanza un trabajo en el documento offscreen (a través del SW) y recibe sus respuestas por partes.
 * Resuelve con `done`; rechaza con JobError si el trabajo falla o se corta la conexión.
 */
export function runOffscreenJob(job: OffscreenJob, opts: RunJobOptions): Promise<void> {
  const port = (opts.connect ?? defaultConnect)(CLIENT_PORT);
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      port.onMessage.removeListener(onMessage);
      port.onDisconnect.removeListener(onDisconnect);
      opts.signal?.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve();
    };
    const onMessage = (raw: unknown) => {
      const msg = JobMessageSchema.safeParse(raw);
      if (!msg.success || msg.data.id !== job.id) return;
      switch (msg.data.type) {
        case 'chunk':
          opts.onChunk(msg.data.data);
          break;
        case 'done':
          finish();
          port.disconnect();
          break;
        case 'error':
          finish(new JobError(msg.data.error.code, msg.data.error.message));
          port.disconnect();
          break;
      }
    };
    const onDisconnect = () => finish(new JobError('disconnected', 'Conexión cortada'));
    const onAbort = () => {
      finish(new JobError('aborted', 'Cancelado'));
      port.disconnect();
    };
    port.onMessage.addListener(onMessage);
    port.onDisconnect.addListener(onDisconnect);
    if (opts.signal?.aborted) return onAbort();
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    port.postMessage(job);
  });
}

let serial = 0;
export function jobId(prefix: string): string {
  serial += 1;
  return `${prefix}-${Date.now().toString(36)}-${serial}`;
}
