import { describe, expect, it, vi } from 'vitest';
import type { BergamotEngine, ModelBuffers, Pair } from '@/lib/translation/bergamot/engine';
import { ModelStore, type Registry } from '@/lib/translation/bergamot/model-store';
import { BergamotProvider, routeFor } from '@/lib/translation/bergamot/provider';
import {
  type ChromeAvailability,
  ChromeTranslatorProvider,
  type TranslatorStatic,
} from '@/lib/translation/chrome-translator';
import { freshDb } from './translation-fakes';

/* ---------------------------- Translator API ---------------------------- */

function fakeTranslatorApi(avail: ChromeAvailability = 'available') {
  const created: { sourceLanguage: string; targetLanguage: string }[] = [];
  const api: TranslatorStatic = {
    availability: vi.fn(async () => avail),
    create: vi.fn(async (opts) => {
      created.push({ sourceLanguage: opts.sourceLanguage, targetLanguage: opts.targetLanguage });
      opts.monitor?.({
        addEventListener: (_t: 'downloadprogress', cb: (e: { loaded: number }) => void) => {
          cb({ loaded: 0.4 });
          cb({ loaded: 1 });
        },
      });
      return { translate: async (text: string) => `ES:${text}` };
    }),
  };
  return { api, created };
}

describe('ChromeTranslatorProvider', () => {
  it.each([
    ['available', 'ready'],
    ['downloadable', 'downloadable'],
    ['downloading', 'downloadable'],
    ['unavailable', 'no'],
  ] as const)('disponibilidad %s → %s', async (chrome, ours) => {
    const { api } = fakeTranslatorApi(chrome);
    expect(await new ChromeTranslatorProvider(() => api).availability('en-US', 'es')).toBe(ours);
    expect(api.availability).toHaveBeenCalledWith({ sourceLanguage: 'en', targetLanguage: 'es' });
  });

  it('sin Translator API en este contexto: "no"', async () => {
    expect(await new ChromeTranslatorProvider(() => undefined).availability('en', 'es')).toBe('no');
  });

  it('traduce con un traductor por par (creado una vez) e informa del avance de descarga', async () => {
    const { api, created } = fakeTranslatorApi('downloadable');
    const provider = new ChromeTranslatorProvider(() => api);
    const progress: number[] = [];
    await provider.prepare('en', 'es', { onProgress: (p) => progress.push(p) });
    expect(progress).toEqual([0.4, 1]);
    expect(await provider.translate(['hi', '', 'bye'], 'en', 'es')).toEqual([
      'ES:hi',
      '',
      'ES:bye',
    ]);
    expect(created).toHaveLength(1);
  });

  it('si create falla (p. ej. sin gesto del usuario), se puede reintentar', async () => {
    const { api } = fakeTranslatorApi('downloadable');
    vi.mocked(api.create).mockRejectedValueOnce(new DOMException('gesto', 'NotAllowedError'));
    const provider = new ChromeTranslatorProvider(() => api);
    await expect(provider.translate(['hi'], 'en', 'es')).rejects.toThrow();
    expect(await provider.translate(['hi'], 'en', 'es')).toEqual(['ES:hi']);
  });
});

/* -------------------------------- Bergamot ------------------------------- */

const file = (name: string, body: string) => ({
  name: `https://models.test/${name}`,
  size: body.length,
  expectedSha256Hash: `sha-${body}`,
});
const BODIES: Record<string, string> = {
  'enes/model.bin': 'MODEL-ENES',
  'enes/lex.bin': 'LEX-ENES',
  'enes/vocab.spm': 'VOCAB-ENES',
  'fren/model.bin': 'MODEL-FREN',
  'fren/lex.bin': 'LEX-FREN',
  'fren/vocab.spm': 'VOCAB-FREN',
};
const REGISTRY: Registry = {
  enes: {
    model: file('enes/model.bin', BODIES['enes/model.bin'] ?? ''),
    lex: file('enes/lex.bin', BODIES['enes/lex.bin'] ?? ''),
    vocab: file('enes/vocab.spm', BODIES['enes/vocab.spm'] ?? ''),
  },
  fren: {
    model: file('fren/model.bin', BODIES['fren/model.bin'] ?? ''),
    lex: file('fren/lex.bin', BODIES['fren/lex.bin'] ?? ''),
    vocab: file('fren/vocab.spm', BODIES['fren/vocab.spm'] ?? ''),
  },
};

const decode = (b: ArrayBuffer) => new TextDecoder().decode(b);

/** Red simulada: `online = false` hace fallar toda petición (como sin conexión). */
function fakeNet() {
  const net = {
    online: true,
    requests: [] as string[],
    fetch: vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      net.requests.push(url);
      if (!net.online) throw new TypeError('Failed to fetch');
      if (url.endsWith('index.json')) return new Response(JSON.stringify(REGISTRY));
      const key = url.replace('https://models.test/', '');
      const body = BODIES[key];
      return body === undefined ? new Response('', { status: 404 }) : new Response(body);
    }) as unknown as typeof fetch,
  };
  return net;
}

class FakeEngine implements BergamotEngine {
  loaded = new Map<string, ModelBuffers>();
  async hasModel(p: Pair) {
    return this.loaded.has(`${p.from}${p.to}`);
  }
  async loadModel(p: Pair, b: ModelBuffers) {
    this.loaded.set(`${p.from}${p.to}`, b);
  }
  async translate(models: Pair[], texts: string[]) {
    const route = models.map((m) => `${m.from}>${m.to}`).join('|');
    return texts.map((t) => `${route}:${t}`);
  }
  dispose() {}
}

function bergamot(db = freshDb(), net = fakeNet(), engine = new FakeEngine()) {
  const store = new ModelStore({
    db,
    fetch: net.fetch,
    registryUrl: 'https://models.test/index.json',
    sha256: async (data) => `sha-${decode(data)}`,
  });
  return { provider: new BergamotProvider({ store, createEngine: () => engine }), net, engine, db };
}

describe('Bergamot: rutas de modelos', () => {
  it('directa, con pivote por inglés o ninguna', () => {
    expect(routeFor(REGISTRY, 'en-US', 'es')).toEqual([{ from: 'en', to: 'es' }]);
    expect(routeFor(REGISTRY, 'fr', 'es')).toEqual([
      { from: 'fr', to: 'en' },
      { from: 'en', to: 'es' },
    ]);
    expect(routeFor(REGISTRY, 'es', 'en')).toBeNull();
    expect(routeFor(REGISTRY, 'ja', 'es')).toBeNull();
  });
});

describe('BergamotProvider', () => {
  it('disponibilidad: descargable, lista tras preparar, "no" si no hay modelo', async () => {
    const { provider } = bergamot();
    expect(await provider.availability('en', 'es')).toBe('downloadable');
    expect(await provider.availability('ja', 'es')).toBe('no');
    const progress: number[] = [];
    await provider.prepare('en', 'es', { onProgress: (p) => progress.push(p) });
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b)); // solo avanza
    expect(await provider.availability('en', 'es')).toBe('ready');
  });

  it('carga en el worker modelo, shortlist y vocabulario descargados', async () => {
    const { provider, engine } = bergamot();
    expect(await provider.translate(['hello'], 'en', 'es')).toEqual(['en>es:hello']);
    const buffers = engine.loaded.get('enes');
    expect(buffers && decode(buffers.model)).toBe('MODEL-ENES');
    expect(buffers && decode(buffers.shortlist)).toBe('LEX-ENES');
    expect(buffers?.vocabs.map(decode)).toEqual(['VOCAB-ENES']);
  });

  it('pivota por inglés (fr → es)', async () => {
    const { provider } = bergamot();
    expect(await provider.translate(['bonjour'], 'fr', 'es')).toEqual(['fr>en|en>es:bonjour']);
  });

  it('sin conexión, con el modelo ya descargado, sigue traduciendo', async () => {
    const db = freshDb();
    const net = fakeNet();
    await bergamot(db, net).provider.prepare('en', 'es');
    net.online = false;
    net.requests.length = 0;
    // Nuevo offscreen (otro arranque del navegador), sin red.
    const offline = bergamot(db, net);
    expect(await offline.provider.availability('en', 'es')).toBe('ready');
    expect(await offline.provider.translate(['hello'], 'en', 'es')).toEqual(['en>es:hello']);
    expect(net.requests.filter((u) => !u.endsWith('index.json'))).toEqual([]); // ningún modelo
  });

  it('sin conexión y sin nada descargado: "no"', async () => {
    const net = fakeNet();
    net.online = false;
    expect(await bergamot(freshDb(), net).provider.availability('en', 'es')).toBe('no');
  });

  it('rechaza un archivo cuya huella SHA-256 no coincide', async () => {
    const db = freshDb();
    const net = fakeNet();
    const store = new ModelStore({
      db,
      fetch: net.fetch,
      registryUrl: 'https://models.test/index.json',
      sha256: async () => 'otra',
    });
    const provider = new BergamotProvider({ store, createEngine: () => new FakeEngine() });
    await expect(provider.prepare('en', 'es')).rejects.toThrow(/SHA-256/);
    expect(await db.modelFiles.count()).toBe(0);
  });
});
