import { browser } from 'wxt/browser';
import { createRouter, notify } from '@/lib/messaging/bus';
import { OFFSCREEN_PORT, type PortLike } from '@/lib/offscreen/jobs';
import { createJobServer } from '@/lib/offscreen/server';
import { htmlAudioOutput } from '@/lib/speech/neural/audio-output';
import { createBrowserNeuralRuntime } from '@/lib/speech/neural/onnx-runtime';
import { NeuralSpeechService } from '@/lib/speech/neural/service';
import { opfsFileStore, VoiceStore } from '@/lib/speech/neural/voice-store';
import { WorkerBergamotEngine } from '@/lib/translation/bergamot/engine';
import { ModelStore } from '@/lib/translation/bergamot/model-store';
import { BergamotProvider } from '@/lib/translation/bergamot/provider';
import { ChromeTranslatorProvider } from '@/lib/translation/chrome-translator';
import { TranslationCache, VideoReaderDB } from '@/lib/translation/db';
import { FakeTranslationProvider } from '@/lib/translation/fake';
import { TranslationService } from '@/lib/translation/service';

/*
 * Documento offscreen: contexto de la extensión (no de la página) donde corren los trabajos
 * pesados. Prompt 5: traducción (Translator API de Chrome o Bergamot WASM en un worker), con la
 * caché y los modelos en IndexedDB (Dexie). Prompt 6: voz neuronal Piper (ONNX) con las voces en
 * OPFS y el audio reproducido aquí (razón AUDIO_PLAYBACK).
 *
 * Solo tiene la API chrome.runtime: los ajustes y banderas llegan por la URL o por los trabajos.
 */

const fake = new URLSearchParams(location.search).has('fake');
const db = new VideoReaderDB();
const fakeProvider = new FakeTranslationProvider();
const providers = fake
  ? [fakeProvider]
  : [
      new ChromeTranslatorProvider(),
      new BergamotProvider({
        store: new ModelStore({ db }),
        createEngine: () =>
          new WorkerBergamotEngine(new URL('/bergamot/translator-worker.js', location.origin).href),
      }),
    ];

const service = new TranslationService({
  providers,
  cache: new TranslationCache(db),
  onProgress: (progress) => notify({ type: 'ui/translation-progress', progress }),
  logger: console,
});

const neuralSpeech = new NeuralSpeechService({
  store: new VoiceStore({ files: opfsFileStore() }),
  createRuntime: (phonemizerData) =>
    createBrowserNeuralRuntime({
      phonemizerData,
      assetUrl: (path) => new URL(path, location.origin).href,
    }),
  output: htmlAudioOutput(document),
  logger: console,
});

// Mientras haya trabajos, avisa al SW cada 20 s: es quien reenvía las respuestas por los puertos.
let keepalive: ReturnType<typeof setInterval> | undefined;
const serve = createJobServer(
  {
    translate: (payload, { signal }) => {
      switch (payload.op) {
        case 'translate':
          return service.translate(payload, signal);
        case 'prepare':
          return service.prepare(payload.from, payload.to, signal);
        case 'status':
          return (async function* () {
            yield await service.status(payload.from, payload.to);
          })();
      }
    },
    tts: (payload, { signal }) => neuralSpeech.handle(payload, signal),
  },
  {
    logger: console,
    onActiveChange: (active) => {
      if (active > 0 && !keepalive) {
        keepalive = setInterval(() => notify({ type: 'background/keepalive' }), 20_000);
      } else if (active === 0) {
        clearInterval(keepalive);
        keepalive = undefined;
      }
    },
  },
);

browser.runtime.onConnect.addListener((port) => {
  if (port.name === OFFSCREEN_PORT) serve(port as unknown as PortLike);
});

createRouter('offscreen', {
  'offscreen/ping': () => ({ pong: true, from: 'offscreen' }),
}).listen();

// Para los E2E: cuántas frases tradujo de verdad la voz simulada.
Object.defineProperty(globalThis, '__vrFakeTranslated', { get: () => fakeProvider.translated });
