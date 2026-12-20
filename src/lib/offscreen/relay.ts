import { OFFSCREEN_PORT, OffscreenJobSchema, type PortLike } from './jobs';

/*
 * Relé del SW: acepta trabajos de los clientes, asegura el documento offscreen y conecta un
 * puerto hacia él. Todo lo que llega de un lado se reenvía al otro.
 */

export interface RelayDeps {
  ensureOffscreen: () => Promise<void>;
  connectOffscreen: (name: string) => PortLike;
  logger?: Pick<Console, 'warn' | 'debug'>;
}

export function relayJob(client: PortLike, deps: RelayDeps): void {
  let upstream: PortLike | undefined;
  let closed = false;

  const fail = (id: string, code: string, message: string) => {
    try {
      client.postMessage({ type: 'error', id, error: { code, message } });
    } catch {
      // el cliente ya no está
    }
  };

  const onFirst = (raw: unknown) => {
    client.onMessage.removeListener(onFirst);
    const job = OffscreenJobSchema.safeParse(raw);
    if (!job.success) {
      deps.logger?.warn('[Lee YouTube SW] trabajo inválido descartado', job.error.issues);
      const id = (raw as { id?: unknown })?.id;
      fail(typeof id === 'string' ? id : '?', 'invalid-job', 'Trabajo inválido');
      client.disconnect();
      return;
    }
    void (async () => {
      try {
        await deps.ensureOffscreen();
      } catch (error) {
        fail(job.data.id, 'offscreen-unavailable', String(error));
        client.disconnect();
        return;
      }
      if (closed) return;
      const port = deps.connectOffscreen(OFFSCREEN_PORT);
      upstream = port;
      port.onMessage.addListener((msg) => {
        try {
          client.postMessage(msg);
        } catch {
          port.disconnect();
        }
      });
      port.onDisconnect.addListener(() => {
        if (!closed) client.disconnect();
        closed = true;
      });
      port.postMessage(job.data);
    })();
  };

  client.onMessage.addListener(onFirst);
  client.onDisconnect.addListener(() => {
    closed = true;
    upstream?.disconnect(); // cancela el trabajo en el offscreen
  });
}

/** Crea el documento offscreen si no existe (con exclusión mutua frente a llamadas simultáneas). */
export function offscreenCreator(api: {
  hasDocument: () => Promise<boolean>;
  createDocument: () => Promise<void>;
}): () => Promise<void> {
  let creating: Promise<void> | undefined;
  return async () => {
    if (await api.hasDocument()) return;
    creating ??= api.createDocument().finally(() => {
      creating = undefined;
    });
    await creating;
  };
}
