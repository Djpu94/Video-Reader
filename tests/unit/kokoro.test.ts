import { describe, expect, it } from 'vitest';
import {
  isKokoroVoiceId,
  isNeuralVoiceId,
  kokoroVoicesFor,
  NEURAL_CATALOG,
  toNeuralVoice,
} from '@/lib/speech/neural/catalog';
import {
  KOKORO_SAMPLE_RATE,
  KokoroVoice,
  kokoroTokenChunks,
  parseKokoroStyles,
  piperIdsToSentences,
  styleFor,
  toKokoroPhonemes,
} from '@/lib/speech/neural/kokoro';
import { NeuralSpeechService } from '@/lib/speech/neural/service';
import { VoiceStore } from '@/lib/speech/neural/voice-store';
import { FakeAudioOutput, FakeNeuralRuntime, memoryFileStore, testCatalog } from './neural-fakes';

const STYLES = () => new Float32Array(510 * 256).map((_, i) => Math.floor(i / 256)).buffer;

describe('Kokoro: de los fonemas de eSpeak a los de Kokoro', () => {
  it('los ids de Piper (^ … $ con relleno) se convierten en una cadena IPA por frase', () => {
    // ^ _ o _ l _ a _ $ ^ _ s _ í _ $   (o=27, l=24, a=14, s=31, i=21)
    expect(piperIdsToSentences([1, 0, 27, 0, 24, 0, 14, 0, 2, 1, 0, 31, 0, 21, 0, 2])).toEqual([
      'ola',
      'si',
    ]);
  });

  it('une lo que Kokoro aprendió en un símbolo (tʃ → ʧ, eɪ → A) y descarta lo desconocido', () => {
    expect(toKokoroPhonemes('tʃˌokolˈate', 'es')).toBe('ʧˌokolˈate');
    expect(toKokoroPhonemes('sˈeɪ', 'pt-BR')).toBe('sˈA');
    expect(toKokoroPhonemes("a'b#c", 'es')).toBe('abc');
  });

  it('en inglés aplica los ajustes de kokoro-js (r → ɹ)', () => {
    expect(toKokoroPhonemes('ɡˈreɪt', 'en-US')).toBe('ɡˈɹAt');
    expect(toKokoroPhonemes('ˈpero', 'es')).toBe('ˈpero');
  });

  it('trocea por espacios lo que no cabe en el contexto del modelo (510 ids)', () => {
    const long = Array.from({ length: 300 }, () => 'ab').join(' ');
    const chunks = kokoroTokenChunks(long);
    expect(chunks.length).toBe(2);
    expect(chunks.every((c) => c.length <= 510)).toBe(true);
    expect(chunks.flat().length).toBe(long.length - 1); // el espacio del corte sobra
  });

  it('el vector de estilo depende de la longitud de la frase (y no pasa de la última fila)', () => {
    const styles = parseKokoroStyles(STYLES());
    expect(styleFor(styles, 3)[0]).toBe(3);
    expect(styleFor(styles, 9_999)[0]).toBe(509);
    expect(styleFor(styles, 3).length).toBe(256);
    expect(() => parseKokoroStyles(new ArrayBuffer(16))).toThrow(/tamaño/);
  });
});

describe('KokoroVoice', () => {
  it('sintetiza a 24 kHz con relleno 0 en los extremos y la velocidad acotada', async () => {
    const runtime = new FakeNeuralRuntime();
    const session = await runtime.createKokoroSession();
    const voice = new KokoroVoice(
      { lang: 'es', espeak: 'kokoro-test' },
      STYLES(),
      runtime,
      session,
    );
    const audio = await voice.synthesize('hola', 5);
    const [run] = runtime.kokoroRuns;
    expect(audio.sampleRate).toBe(KOKORO_SAMPLE_RATE);
    expect(run?.tokens[0]).toBe(0);
    expect(run?.tokens.at(-1)).toBe(0);
    expect(run?.tokens.length).toBe(4 + 2);
    expect(run?.style[0]).toBe(4); // fila = número de fonemas
    expect(run?.speed).toBe(2);
  });
});

describe('Catálogo Kokoro', () => {
  it('ofrece voces Kokoro de los idiomas que fonemiza eSpeak, con el modelo en el tamaño', () => {
    const langs = new Set(kokoroVoicesFor('es').map((v) => v.lang));
    expect(langs).toEqual(new Set(['es-ES']));
    for (const lang of ['en', 'es', 'fr', 'hi', 'it', 'pt']) {
      expect(kokoroVoicesFor(lang).length).toBeGreaterThan(0);
    }
    expect(kokoroVoicesFor('ja')).toEqual([]);
    const [dora] = kokoroVoicesFor('es');
    expect(dora && toNeuralVoice(dora, false)).toMatchObject({
      name: 'Dora · Kokoro',
      providerId: 'kokoro',
      quality: 'neural',
    });
    expect(
      dora && (toNeuralVoice(dora, false).sizeBytes ?? 0) > NEURAL_CATALOG.kokoro.model.sizeBytes,
    ).toBe(true);
    expect(isNeuralVoiceId('kokoro:ef_dora')).toBe(true);
    expect(isKokoroVoiceId('piper:es_ES-davefx-medium')).toBe(false);
  });
});

describe('Almacén con Kokoro', () => {
  const setup = () => {
    const { catalog, serve, requested } = testCatalog();
    const files = memoryFileStore();
    return { files, requested, store: new VoiceStore({ files, catalog, fetch: serve() }) };
  };

  it('el modelo se descarga con la primera voz Kokoro y no con la segunda', async () => {
    const { store, requested } = setup();
    await store.install('kokoro:ef_test');
    await store.install('kokoro:em_test');
    expect(requested.filter((url) => url.endsWith('model_quantized.onnx'))).toHaveLength(1);
    expect(await store.installedIds()).toEqual(new Set(['kokoro:ef_test', 'kokoro:em_test']));
    const loaded = await store.load('kokoro:ef_test');
    expect(loaded.engine).toBe('kokoro');
    expect((await store.loadKokoroModel()).byteLength).toBeGreaterThan(0);
  });

  it('el modelo se borra con la última voz Kokoro; el fonemizador, si no queda ninguna', async () => {
    const { store, files } = setup();
    await store.install('kokoro:ef_test');
    await store.install('kokoro:em_test');
    await store.install('piper:es_ES-test-medium');
    await store.remove('kokoro:ef_test');
    expect(files.files.has('model_quantized.onnx')).toBe(true);
    await store.remove('kokoro:em_test');
    expect(files.files.has('model_quantized.onnx')).toBe(false);
    expect(files.files.has('piper_phonemize.data')).toBe(true);
  });
});

describe('NeuralSpeechService con Kokoro', () => {
  it('las voces Kokoro comparten el modelo; pasar a Piper lo suelta', async () => {
    const { catalog, serve } = testCatalog();
    const store = new VoiceStore({ files: memoryFileStore(), catalog, fetch: serve() });
    for (const id of ['kokoro:ef_test', 'kokoro:em_test', 'piper:es_ES-test-medium']) {
      await store.install(id);
    }
    const runtime = new FakeNeuralRuntime();
    const svc = new NeuralSpeechService({
      store,
      createRuntime: async () => runtime,
      output: new FakeAudioOutput(),
    });
    const synth = async (voiceId: string) => {
      for await (const _ of svc.handle(
        { op: 'synthesize', voiceId, text: 'hola', rate: 1 },
        new AbortController().signal,
      )) {
        // solo se consume
      }
    };
    await synth('kokoro:ef_test');
    await synth('kokoro:em_test');
    expect(runtime.kokoroSessions).toBe(1);
    await synth('piper:es_ES-test-medium');
    await Promise.resolve();
    expect(runtime.kokoroReleased).toBe(1);
  });
});
