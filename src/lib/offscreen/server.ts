import {
  JobError,
  type JobKind,
  type OffscreenJob,
  OffscreenJobSchema,
  type PortLike,
} from './jobs';

/*
 * Lado offscreen: atiende los trabajos que llegan por el puerto "offscreen-job". Cada tipo de
 * trabajo es un generador asíncrono: cada `yield` viaja como un `chunk`.
 */

export type JobHandler<K extends JobKind> = (
  payload: Extract<OffscreenJob, { kind: K }>['payload'],
  ctx: { signal: AbortSignal; id: string },
) => AsyncIterable<unknown>;

export type JobHandlers = { [K in JobKind]?: JobHandler<K> };

export interface ServeOptions {
  /** Trabajos en curso (para mantener vivo el SW mientras haya alguno). */
  onActiveChange?: (active: number) => void;
  logger?: Pick<Console, 'warn' | 'debug'>;
}

export function createJobServer(handlers: JobHandlers, opts: ServeOptions = {}) {
  let active = 0;
  const setActive = (delta: number) => {
    active += delta;
    opts.onActiveChange?.(active);
  };

  return function serve(port: PortLike): void {
    const controller = new AbortController();
    let open = true;
    const post = (msg: unknown) => {
      if (open) port.postMessage(msg);
    };
    port.onDisconnect.addListener(() => {
      open = false;
      controller.abort();
    });
    const onFirst = (raw: unknown) => {
      port.onMessage.removeListener(onFirst);
      const parsed = OffscreenJobSchema.safeParse(raw);
      if (!parsed.success) {
        opts.logger?.warn('[Lee YouTube offscreen] trabajo inválido', parsed.error.issues);
        port.disconnect();
        return;
      }
      const job = parsed.data;
      const handler = handlers[job.kind] as JobHandler<typeof job.kind> | undefined;
      if (!handler) {
        post({
          type: 'error',
          id: job.id,
          error: { code: 'unknown-kind', message: `Sin manejador para ${job.kind}` },
        });
        return;
      }
      setActive(1);
      void (async () => {
        try {
          for await (const chunk of handler(job.payload as never, {
            signal: controller.signal,
            id: job.id,
          })) {
            post({ type: 'chunk', id: job.id, data: chunk });
          }
          post({ type: 'done', id: job.id });
        } catch (error) {
          if (!controller.signal.aborted) {
            const code = error instanceof JobError ? error.code : 'handler-error';
            post({ type: 'error', id: job.id, error: { code, message: String(error) } });
          }
        } finally {
          setActive(-1);
        }
      })();
    };
    port.onMessage.addListener(onFirst);
  };
}
