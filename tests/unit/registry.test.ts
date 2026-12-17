import { describe, expect, it } from 'vitest';
import type { SubtitleProvider } from '@/lib/contracts';
import { ProviderRegistry, SubtitleProviderRegistry } from '@/lib/providers/registry';

function sub(id: string, priority: number, available: boolean | Error): SubtitleProvider {
  return {
    id,
    priority,
    isAvailable: async () => {
      if (available instanceof Error) throw available;
      return available;
    },
    listTracks: async () => [],
    load: async () => ({ mode: 'complete', cues: [] }),
  };
}

describe('ProviderRegistry', () => {
  it('ordena por prioridad y, en empate, por orden de registro', () => {
    const r = new ProviderRegistry<{ id: string }>();
    r.register({ id: 'a' }, 1);
    r.register({ id: 'b' }, 5);
    r.register({ id: 'c' }, 1);
    expect(r.list().map((p) => p.id)).toEqual(['b', 'a', 'c']);
  });

  it('reemplaza por id y permite quitar', () => {
    const r = new ProviderRegistry<{ id: string }>();
    const off = r.register({ id: 'a' });
    r.register({ id: 'a' }, 3);
    off(); // el desregistro antiguo no borra al nuevo
    expect(r.size).toBe(1);
    expect(r.get('a')).toBeDefined();
  });
});

describe('SubtitleProviderRegistry.firstAvailable', () => {
  it('devuelve el de mayor prioridad disponible, saltando errores', async () => {
    const r = new SubtitleProviderRegistry();
    r.register(sub('dom', 10, false));
    r.register(sub('roto', 20, new Error('x')));
    r.register(sub('timedtext', 5, true));
    r.register(sub('archivo', 1, true));
    expect((await r.firstAvailable({ videoId: 'abc' }))?.id).toBe('timedtext');
  });
});
