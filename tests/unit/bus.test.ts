import { describe, expect, it, vi } from 'vitest';
import { BusError, createRouter, unwrapResponse } from '@/lib/messaging/bus';
import { MessageSchema } from '@/lib/messaging/protocol';

const VIDEO = 'dQw4w9WgXcQ';
const sender = { tab: { id: 7 } };

function makeRouter() {
  const logger = { warn: vi.fn(), error: vi.fn() };
  const router = createRouter(
    'background',
    {
      'background/content-ready': (_p, s) => ({ tabId: s.tab?.id ?? null }),
      'background/video-changed': () => null,
      'background/channel-changed': () => null,
      'background/subtitles-state': () => null,
      'background/playback-state': () => null,
      'background/keepalive': () => null,
      'background/transcript-changed': () => null,
      'background/speech-word': () => null,
      'background/ping': () => ({ pong: true, from: 'background' }),
      'background/get-tab-state': () => {
        throw new Error('boom');
      },
    },
    logger,
  );
  return { router, logger };
}

describe('MessageSchema', () => {
  it('acepta mensajes válidos y rechaza campos de más o videoId malformado', () => {
    expect(MessageSchema.safeParse({ type: 'background/ping' }).success).toBe(true);
    expect(MessageSchema.safeParse({ type: 'background/ping', extra: 1 }).success).toBe(false);
    expect(
      MessageSchema.safeParse({ type: 'background/video-changed', videoId: 'x', url: '' }).success,
    ).toBe(false);
  });
});

describe('createRouter', () => {
  it('rechaza y registra un mensaje inválido sin romper el bus', async () => {
    const { router, logger } = makeRouter();

    const bad = await router.handle(
      { type: 'background/content-ready', videoId: 42, url: 'https://youtube.com' },
      sender,
    );
    expect(bad).toMatchObject({ ok: false, error: { code: 'invalid-message' } });
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(String(logger.warn.mock.calls[0]?.[1])).toContain('inválido');

    // El bus sigue funcionando después.
    const good = await router.handle(
      { type: 'background/content-ready', videoId: VIDEO, url: 'https://youtube.com' },
      sender,
    );
    expect(good).toEqual({ ok: true, data: { tabId: 7 } });
  });

  it('rechaza basura sin type y tipos desconocidos de su prefijo', async () => {
    const { router, logger } = makeRouter();
    expect(await router.handle('hola', sender)).toMatchObject({ ok: false });
    expect(await router.handle(null, sender)).toMatchObject({ ok: false });
    expect(await router.handle({ type: 'background/nope' }, sender)).toMatchObject({
      ok: false,
      error: { code: 'unknown-type' },
    });
    expect(logger.warn).toHaveBeenCalledTimes(3);
  });

  it('ignora en silencio los mensajes dirigidos a otro contexto', () => {
    const { router, logger } = makeRouter();
    expect(router.handle({ type: 'offscreen/ping' }, sender)).toBeUndefined();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('convierte la excepción de un handler en un error de respuesta', async () => {
    const { router, logger } = makeRouter();
    const res = await router.handle({ type: 'background/get-tab-state', tabId: 1 }, sender);
    expect(res).toEqual({ ok: false, error: { code: 'handler-error', message: 'boom' } });
    expect(logger.error).toHaveBeenCalledOnce();
  });

  it('un router que no es el SW no registra mensajes sin type (evita logs duplicados)', () => {
    const logger = { warn: vi.fn(), error: vi.fn() };
    const router = createRouter(
      'offscreen',
      { 'offscreen/ping': () => ({ pong: true, from: 'offscreen' }) },
      logger,
    );
    expect(router.handle({ foo: 1 }, sender)).toBeUndefined();
    expect(logger.warn).not.toHaveBeenCalled();
  });
});

describe('unwrapResponse', () => {
  it('valida el sobre y el esquema de respuesta', () => {
    expect(
      unwrapResponse('background/ping', { ok: true, data: { pong: true, from: 'background' } }),
    ).toEqual({
      pong: true,
      from: 'background',
    });
    expect(() => unwrapResponse('background/ping', { ok: true, data: { pong: false } })).toThrow(
      BusError,
    );
    expect(() => unwrapResponse('background/ping', undefined)).toThrow(/Nadie respondió/);
    expect(() =>
      unwrapResponse('background/ping', {
        ok: false,
        error: { code: 'handler-error', message: 'x' },
      }),
    ).toThrow('x');
  });
});
