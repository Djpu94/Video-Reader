import { describe, expect, it, vi } from 'vitest';
import { jobId, runOffscreenJob } from '@/lib/offscreen/client';
import type { OffscreenJob, PortLike } from '@/lib/offscreen/jobs';
import { offscreenCreator, relayJob } from '@/lib/offscreen/relay';
import { createJobServer, type JobHandler } from '@/lib/offscreen/server';
import { portPair } from './translation-fakes';

const JOB: OffscreenJob = {
  kind: 'translate',
  id: 'j1',
  payload: { op: 'status', from: 'en', to: 'es' },
};

/** Cliente ⇄ SW (relé) ⇄ offscreen (servidor), todo en memoria. */
function wire(handler: JobHandler<'translate'>) {
  const serve = createJobServer({ translate: handler });
  const ensureOffscreen = vi.fn(async () => {});
  let offscreenSide: PortLike | undefined;
  const connect = (name: string) => {
    const [client, sw] = portPair(name);
    relayJob(sw, {
      ensureOffscreen,
      connectOffscreen: (n) => {
        const [up, down] = portPair(n);
        offscreenSide = down;
        serve(down);
        return up;
      },
    });
    return client;
  };
  return { connect, ensureOffscreen, offscreen: () => offscreenSide };
}

describe('OffscreenJob: cliente → SW → offscreen, con respuestas por partes', () => {
  it('transmite cada parte y termina con done', async () => {
    const { connect, ensureOffscreen } = wire(async function* () {
      yield { n: 1 };
      yield { n: 2 };
    });
    const chunks: unknown[] = [];
    await runOffscreenJob(JOB, { connect, onChunk: (c) => chunks.push(c) });
    expect(chunks).toEqual([{ n: 1 }, { n: 2 }]);
    expect(ensureOffscreen).toHaveBeenCalledOnce();
  });

  it('un error del trabajo llega como JobError', async () => {
    const { connect } = wire(async function* () {
      yield { n: 1 };
      throw new Error('boom');
    });
    await expect(runOffscreenJob(JOB, { connect, onChunk: () => {} })).rejects.toMatchObject({
      name: 'JobError',
      code: 'handler-error',
    });
  });

  it('cancelar desde el cliente aborta el trabajo en el offscreen', async () => {
    let aborted = false;
    const { connect } = wire(async function* (_p, { signal }) {
      yield { n: 1 };
      await new Promise<void>((r) => signal.addEventListener('abort', () => r()));
      aborted = true;
    });
    const controller = new AbortController();
    const run = runOffscreenJob(JOB, {
      connect,
      signal: controller.signal,
      onChunk: () => controller.abort(),
    });
    await expect(run).rejects.toMatchObject({ code: 'aborted' });
    await vi.waitFor(() => expect(aborted).toBe(true));
  });

  it('el SW rechaza trabajos inválidos', async () => {
    const { connect } = wire(async function* () {});
    const bad = { kind: 'translate', id: 'x', payload: { op: 'nope' } } as unknown as OffscreenJob;
    await expect(runOffscreenJob(bad, { connect, onChunk: () => {} })).rejects.toMatchObject({
      code: 'invalid-job',
    });
  });

  it('si no se puede crear el offscreen, el cliente lo sabe', async () => {
    const [client, sw] = portPair('job');
    relayJob(sw, {
      ensureOffscreen: async () => {
        throw new Error('sin offscreen');
      },
      connectOffscreen: () => {
        throw new Error('no debería');
      },
    });
    await expect(
      runOffscreenJob(JOB, { connect: () => client, onChunk: () => {} }),
    ).rejects.toMatchObject({ code: 'offscreen-unavailable' });
  });

  it('ids únicos', () => {
    expect(jobId('tr')).not.toBe(jobId('tr'));
  });
});

describe('offscreenCreator', () => {
  it('crea el documento bajo demanda y una sola vez aunque se pida a la vez', async () => {
    let exists = false;
    const createDocument = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 5));
      exists = true;
    });
    const ensure = offscreenCreator({ hasDocument: async () => exists, createDocument });
    await Promise.all([ensure(), ensure(), ensure()]);
    await ensure();
    expect(createDocument).toHaveBeenCalledOnce();
    exists = false; // Chrome lo cerró: se vuelve a crear
    await ensure();
    expect(createDocument).toHaveBeenCalledTimes(2);
  });
});
