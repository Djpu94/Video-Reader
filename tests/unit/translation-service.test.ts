import { describe, expect, it } from 'vitest';
import { TranslationCache } from '@/lib/translation/db';
import type { TranslateChunk, TranslateRequest } from '@/lib/translation/protocol';
import { TranslationService } from '@/lib/translation/service';
import { freshDb, StubProvider } from './translation-fakes';

const req = (n = 3, over: Partial<TranslateRequest> = {}): TranslateRequest => ({
  op: 'translate',
  videoId: 'dQw4w9WgXcQ',
  trackId: '.en',
  from: 'en',
  to: 'es',
  cues: Array.from({ length: n }, (_, i) => ({ id: `c${i}`, text: `hello ${i}` })),
  ...over,
});

async function collect(gen: AsyncIterable<TranslateChunk>) {
  const out: TranslateChunk[] = [];
  for await (const c of gen) out.push(c);
  return out;
}

const texts = (chunks: TranslateChunk[]) =>
  chunks.flatMap((c) => (c.kind === 'translations' ? c.translations.map((t) => t.text) : []));

function setup(providers: StubProvider[], batchSize = 16) {
  const cache = new TranslationCache(freshDb());
  return new TranslationService({ providers, cache, batchSize });
}

describe('TranslationService', () => {
  it('usa el respaldo cuando el primero dice "no"', async () => {
    const chrome = new StubProvider('chrome-translator', 'no');
    const bergamot = new StubProvider('bergamot', 'ready');
    const service = setup([chrome, bergamot]);
    const chunks = await collect(service.translate(req()));
    expect(texts(chunks)).toEqual(['[es] hello 0', '[es] hello 1', '[es] hello 2']);
    expect(chrome.calls).toEqual([]);
    expect(chunks.at(-1)).toMatchObject({ kind: 'translations', providerId: 'bergamot' });
    expect(await service.status('en', 'es')).toEqual({
      kind: 'status',
      providerId: 'bergamot',
      availability: 'ready',
    });
  });

  it('prefiere uno listo a uno que hay que descargar, aunque tenga menos prioridad', async () => {
    const chrome = new StubProvider('chrome-translator', 'downloadable');
    const bergamot = new StubProvider('bergamot', 'ready');
    const service = setup([chrome, bergamot]);
    await collect(service.translate(req(1)));
    expect(bergamot.calls).toHaveLength(1);
    expect(chrome.prepared).toBe(0);
  });

  it('volver a ver el mismo vídeo usa la caché, sin traducir de nuevo', async () => {
    const provider = new StubProvider('bergamot');
    const db = freshDb();
    const first = new TranslationService({
      providers: [provider],
      cache: new TranslationCache(db),
    });
    await collect(first.translate(req(3)));
    expect(provider.calls.flat()).toHaveLength(3);

    // Otra sesión (otro offscreen) sobre la misma base de datos.
    const again = new TranslationService({
      providers: [provider],
      cache: new TranslationCache(db),
    });
    const chunks = await collect(again.translate(req(3)));
    expect(provider.calls.flat()).toHaveLength(3); // ninguna llamada nueva
    expect(chunks).toEqual([
      {
        kind: 'translations',
        cached: true,
        translations: [
          { id: 'c0', text: '[es] hello 0' },
          { id: 'c1', text: '[es] hello 1' },
          { id: 'c2', text: '[es] hello 2' },
        ],
      },
    ]);
  });

  it('la caché distingue vídeo, pista, idioma destino y texto original', async () => {
    const provider = new StubProvider('bergamot');
    const db = freshDb();
    const service = new TranslationService({
      providers: [provider],
      cache: new TranslationCache(db),
    });
    await collect(service.translate(req(1)));
    await collect(service.translate(req(1, { trackId: 'a.en' })));
    await collect(service.translate(req(1, { to: 'fr' })));
    await collect(service.translate(req(1, { cues: [{ id: 'c0', text: 'otro texto' }] })));
    expect(provider.calls).toHaveLength(4);
  });

  it('traduce por lotes y reintenta frase a frase si un lote falla', async () => {
    const provider = new StubProvider('bergamot');
    provider.failWhen = (t) => t === 'hello 1';
    const service = setup([provider], 2);
    const chunks = await collect(service.translate(req(4)));
    expect(provider.calls[0]).toEqual(['hello 0', 'hello 1']); // lote fallido
    expect(texts(chunks)).toEqual(['[es] hello 0', '[es] hello 2', '[es] hello 3']);
    expect(chunks).toContainEqual(expect.objectContaining({ kind: 'failed', ids: ['c1'] }));
  });

  it('si un proveedor falla en todo, pasa al siguiente con lo que falta', async () => {
    const broken = new StubProvider('chrome-translator');
    broken.failWhen = () => true;
    const backup = new StubProvider('bergamot');
    const service = setup([broken, backup]);
    const chunks = await collect(service.translate(req(2)));
    expect(texts(chunks)).toEqual(['[es] hello 0', '[es] hello 1']);
    expect(chunks.at(-1)).toMatchObject({ providerId: 'bergamot' });
  });

  it('sin proveedor para el par: unsupported', async () => {
    const service = setup([new StubProvider('a', 'no'), new StubProvider('b', 'no')]);
    expect(await collect(service.translate(req(1)))).toEqual([
      { kind: 'unsupported', from: 'en', to: 'es' },
    ]);
  });

  it('descarga lo necesario antes de traducir y transmite el avance', async () => {
    const provider = new StubProvider('bergamot', 'downloadable');
    const seen: number[] = [];
    const service = new TranslationService({
      providers: [provider],
      cache: new TranslationCache(freshDb()),
      onProgress: (p) => seen.push(p.progress),
    });
    const chunks = await collect(service.prepare('en-US', 'es'));
    expect(provider.prepared).toBe(1);
    expect(
      chunks
        .filter((c) => c.kind === 'progress')
        .map((c) => c.kind === 'progress' && c.progress.progress),
    ).toEqual([0, 0.5, 1, 1]);
    expect(chunks.at(-1)).toEqual({
      kind: 'status',
      providerId: 'bergamot',
      availability: 'ready',
    });
    expect(seen.at(-1)).toBe(1);
  });
});
