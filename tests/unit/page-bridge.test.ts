import { describe, expect, it, vi } from 'vitest';
import {
  BRIDGE_NS,
  type BridgeWindow,
  createIsolatedBridge,
  createMainBridge,
} from '@/lib/messaging/page-bridge';

/** Ventana falsa con postMessage síncrono, compartida por ambos "mundos". */
function fakeWindow() {
  const listeners = new Set<(e: MessageEvent) => void>();
  const win: BridgeWindow & { inject(data: unknown, origin?: string): void } = {
    location: { origin: 'https://www.youtube.com' },
    postMessage(data, origin) {
      win.inject(data, origin);
    },
    inject(data, origin = 'https://www.youtube.com') {
      const event = { data, origin, source: win } as unknown as MessageEvent;
      for (const l of [...listeners]) l(event);
    },
    addEventListener: (_t, l) => listeners.add(l),
    removeEventListener: (_t, l) => listeners.delete(l),
  };
  return win;
}

const quiet = { warn: vi.fn(), debug: vi.fn() };
const NONCE = 'nonce-0123456789abcdef';

describe('puente MAIN ↔ isolated', () => {
  it.each(['main-primero', 'isolated-primero'])('hace el handshake (%s)', (order) => {
    const win = fakeWindow();
    const onIsolated = vi.fn();
    const onReady = vi.fn((b) => b.send({ type: 'main/ready' }));
    const onMain = vi.fn((_m, b) => b.send({ type: 'main/player-video', videoId: null }));

    let iso: ReturnType<typeof createIsolatedBridge>;
    if (order === 'main-primero') {
      createMainBridge(win, onMain, onReady, quiet);
      iso = createIsolatedBridge(win, NONCE, onIsolated, quiet);
    } else {
      iso = createIsolatedBridge(win, NONCE, onIsolated, quiet);
      createMainBridge(win, onMain, onReady, quiet);
    }
    expect(onReady).toHaveBeenCalledOnce();
    expect(onIsolated).toHaveBeenCalledWith({ type: 'main/ready' });

    iso.send({ type: 'isolated/get-player-video' });
    expect(onMain).toHaveBeenCalledOnce();
    expect(onIsolated).toHaveBeenLastCalledWith({ type: 'main/player-video', videoId: null });
  });

  it('descarta mensajes con nonce incorrecto, otro origen o forma inválida', () => {
    const win = fakeWindow();
    const onIsolated = vi.fn();
    createIsolatedBridge(win, NONCE, onIsolated, quiet);
    const env = (nonce: string, msg: unknown) => ({
      ns: BRIDGE_NS,
      dir: 'to-isolated',
      kind: 'msg',
      nonce,
      msg,
    });

    win.inject(env('otro-nonce-aaaaaaaaaaaa', { type: 'main/ready' }));
    win.inject(env(NONCE, { type: 'main/ready' }), 'https://evil.example');
    win.inject(env(NONCE, { type: 'main/inventado' }));
    expect(onIsolated).not.toHaveBeenCalled();

    win.inject(env(NONCE, { type: 'main/ready' }));
    expect(onIsolated).toHaveBeenCalledOnce();
  });

  it('el MAIN world ignora handshakes posteriores (no se puede secuestrar el nonce)', () => {
    const win = fakeWindow();
    const onMain = vi.fn();
    createMainBridge(win, onMain, () => {}, quiet);
    const iso = createIsolatedBridge(win, NONCE, () => {}, quiet);
    win.inject({
      ns: BRIDGE_NS,
      dir: 'to-main',
      kind: 'handshake',
      nonce: 'atacante-0000000000000',
    });
    win.inject({
      ns: BRIDGE_NS,
      dir: 'to-main',
      kind: 'msg',
      nonce: 'atacante-0000000000000',
      msg: { type: 'isolated/get-player-video' },
    });
    expect(onMain).not.toHaveBeenCalled();
    iso.send({ type: 'isolated/get-player-video' });
    expect(onMain).toHaveBeenCalledOnce();
  });
});
