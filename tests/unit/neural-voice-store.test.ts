import { describe, expect, it } from 'vitest';
import { NEURAL_CATALOG, toNeuralVoice } from '@/lib/speech/neural/catalog';
import {
  CorruptVoiceError,
  MissingVoiceError,
  storedName,
  VoiceStore,
} from '@/lib/speech/neural/voice-store';
import { isAbortError } from '@/lib/util/async';
import { memoryFileStore, PIPER_CONFIG, testCatalog } from './neural-fakes';

const ES = 'piper:es_ES-test-medium';
const EN = 'piper:en_US-test-medium';

function setup(corruptUrl?: string) {
  const { catalog, serve, requested } = testCatalog();
  const files = memoryFileStore();
  const store = new VoiceStore({ files, catalog, fetch: serve(corruptUrl) });
  return { catalog, files, store, requested };
}

describe('Catálogo de voces neuronales incluido', () => {
  it('valida y ofrece voces Natural de varios idiomas con tamaño', () => {
    const langs = new Set(NEURAL_CATALOG.voices.map((v) => v.lang.slice(0, 2)));
    expect([...langs]).toEqual(expect.arrayContaining(['es', 'en', 'pt', 'fr', 'de', 'it']));
    const [first] = NEURAL_CATALOG.voices;
    expect(first && toNeuralVoice(first, false)).toMatchObject({
      quality: 'neural',
      installed: false,
      providerId: 'piper',
      sizeBytes: expect.any(Number),
    });
  });
});

describe('VoiceStore (OPFS)', () => {
  it('descarga modelo, configuración y datos del fonemizador con avance; queda instalada', async () => {
    const { store, files } = setup();
    const progress: number[] = [];

    await store.install(ES, { onProgress: (p) => progress.push(p) });

    expect(files.files.size).toBe(3);
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(await store.installedIds()).toEqual(new Set([ES]));
  });

  it('la segunda voz no vuelve a descargar los datos compartidos del fonemizador', async () => {
    const { store, requested } = setup();
    await store.install(ES);
    requested.length = 0;

    await store.install(EN);

    expect(requested.some((url) => url.endsWith('piper_phonemize.data'))).toBe(false);
    expect(await store.installedIds()).toEqual(new Set([ES, EN]));
  });

  it('una descarga dañada (otra huella) lanza CorruptVoiceError y no guarda nada de ese archivo', async () => {
    const { store, files, catalog } = setup('https://voices.test/es_ES-test-medium.onnx');

    await expect(store.install(ES)).rejects.toBeInstanceOf(CorruptVoiceError);

    const entry = catalog.voices[0];
    expect(entry?.engine === 'piper' && files.files.has(storedName(entry.model))).toBe(false);
    expect(await store.installedIds()).toEqual(new Set());
  });

  it('cancelar la descarga la corta con AbortError', async () => {
    const { store } = setup();
    const controller = new AbortController();
    controller.abort();

    const error = await store.install(ES, { signal: controller.signal }).catch((e: unknown) => e);

    expect(isAbortError(error)).toBe(true);
  });

  it('al cargar, un modelo dañado en disco se detecta antes de llegar al motor', async () => {
    const { store, files, catalog } = setup();
    await store.install(ES);
    const entry = catalog.voices[0];
    if (entry?.engine !== 'piper') throw new Error('catálogo sin voz Piper');
    files.files.set(storedName(entry.model), new TextEncoder().encode('modelo roto').buffer);

    await expect(store.load(ES)).rejects.toBeInstanceOf(CorruptVoiceError);
  });

  it('carga la voz instalada con su configuración; sin descargar lanza MissingVoiceError', async () => {
    const { store } = setup();
    await expect(store.load(ES)).rejects.toBeInstanceOf(MissingVoiceError);

    await store.install(ES);
    const loaded = await store.load(ES);
    if (loaded.engine !== 'piper') throw new Error('se esperaba una voz Piper');

    expect(loaded.config).toEqual(PIPER_CONFIG);
    expect(loaded.model.byteLength).toBeGreaterThan(0);
  });

  it('borrar la última voz borra también los datos del fonemizador', async () => {
    const { store, files } = setup();
    await store.install(ES);
    await store.install(EN);

    await store.remove(ES);
    expect(files.files.size).toBe(3);
    await store.remove(EN);

    expect(files.files.size).toBe(0);
  });
});
