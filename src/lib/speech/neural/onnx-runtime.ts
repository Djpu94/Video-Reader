import * as ort from 'onnxruntime-web/wasm';
import type { NeuralRuntime, PiperSession } from './engine';
import type { KokoroSession } from './kokoro';

/*
 * Runtime real de Piper y Kokoro en el documento offscreen:
 * - onnxruntime-web, solo WASM. Prompt 11: con las páginas de la extensión aisladas (COOP/COEP
 *   en el manifest) usa varios hilos; Kokoro q8 medido en Chromium: 1 hilo ≈ 1,47× el tiempo
 *   real (no llega), 4 hilos ≈ 0,65×, 8 hilos ≈ 0,58×. Su JS y .wasm van en /ort/.
 *   Medido con es_ES-davefx-medium en Chromium: el paquete con WebGPU usa un .wasm de 28,7 MB
 *   que tarda ~5 s en arrancar, más ~3 s de compilar shaders en la primera frase; el de solo
 *   WASM (14,8 MB) carga la voz en ~2,7 s y sintetiza ~8× más rápido que el tiempo real, de
 *   sobra con la síntesis adelantada. WebGPU no compensa para un VITS de este tamaño.
 *   Kokoro en WebGPU (fp16, 163 MB) tampoco mejora a la CPU con varios hilos en una GPU media.
 * - piper_phonemize (eSpeak NG en WASM): el JS y el WASM van en /piper/ (código: debe ser local
 *   en MV3); sus datos (18 MB) se descargan con la primera voz y llegan aquí ya verificados.
 */

interface PhonemizerModule {
  callMain(args: string[]): void;
}
type CreatePhonemizer = (options: {
  print: (line: string) => void;
  printErr: (line: string) => void;
  locateFile: (file: string) => string;
  getPreloadedPackage: () => ArrayBuffer;
}) => Promise<PhonemizerModule>;

const PHONEMIZER_SCRIPT = '/piper/piper_phonemize.js';

function loadScript(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`No se pudo cargar ${url}`));
    document.head.append(script);
  });
}

async function createPhonemizer(
  data: ArrayBuffer,
  assetUrl: (path: string) => string,
): Promise<(text: string, voice: string) => number[]> {
  const global = globalThis as { createPiperPhonemize?: CreatePhonemizer };
  if (!global.createPiperPhonemize) await loadScript(assetUrl(PHONEMIZER_SCRIPT));
  const create = global.createPiperPhonemize;
  if (!create) throw new Error('Fonemizador no disponible');
  let lastLine = '';
  const module = await create({
    print: (line) => {
      lastLine = line;
    },
    printErr: () => undefined, // avisos de eSpeak sin interés para la persona
    locateFile: (file) => assetUrl(`/piper/${file}`),
    getPreloadedPackage: () => data,
  });
  return (text, voice) => {
    lastLine = '';
    const input = JSON.stringify([{ text }]);
    module.callMain(['-l', voice, '--input', input, '--espeak_data', '/espeak-ng-data']);
    const parsed: unknown = JSON.parse(lastLine || '{}');
    const ids = (parsed as { phoneme_ids?: unknown }).phoneme_ids;
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'number')) {
      throw new Error('El fonemizador no devolvió fonemas');
    }
    return ids as number[];
  };
}

async function createKokoroSession(model: ArrayBuffer): Promise<KokoroSession> {
  const session = await ort.InferenceSession.create(new Uint8Array(model), {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  const [outputName] = session.outputNames;
  return {
    backend: 'wasm',
    async run(tokenIds, style, speed) {
      const ids = BigInt64Array.from(tokenIds, (id) => BigInt(id));
      const outputs = await session.run({
        input_ids: new ort.Tensor('int64', ids, [1, ids.length]),
        style: new ort.Tensor('float32', style, [1, style.length]),
        speed: new ort.Tensor('float32', Float32Array.from([speed]), [1]),
      });
      const output = outputName ? outputs[outputName] : undefined;
      if (!output) throw new Error('El modelo Kokoro no devolvió audio');
      const samples = (output.data as Float32Array).slice();
      output.dispose();
      return samples;
    },
    release: () => session.release(),
  };
}

/** Hilos de ONNX: varios solo si hay SharedArrayBuffer (página aislada); se deja CPU libre. */
export function threadCount(isolated: boolean, cores: number): number {
  if (!isolated) return 1;
  return Math.max(1, Math.min(6, cores - 2));
}

async function createSession(model: ArrayBuffer): Promise<PiperSession> {
  const session = await ort.InferenceSession.create(new Uint8Array(model), {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  const [outputName] = session.outputNames;
  return {
    backend: 'wasm',
    async run(phonemeIds, scales) {
      const ids = BigInt64Array.from(phonemeIds, (id) => BigInt(id));
      const outputs = await session.run({
        input: new ort.Tensor('int64', ids, [1, ids.length]),
        input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
        scales: new ort.Tensor('float32', Float32Array.from(scales), [3]),
      });
      const output = outputName ? outputs[outputName] : undefined;
      if (!output) throw new Error('El modelo no devolvió audio');
      const samples = output.data as Float32Array;
      output.dispose();
      return samples;
    },
    release: () => session.release(),
  };
}

export interface BrowserRuntimeOptions {
  phonemizerData: ArrayBuffer;
  /** URL de un recurso de la extensión (runtime.getURL). */
  assetUrl: (path: string) => string;
}

export async function createBrowserNeuralRuntime(
  options: BrowserRuntimeOptions,
): Promise<NeuralRuntime> {
  ort.env.wasm.numThreads = threadCount(
    globalThis.crossOriginIsolated === true,
    navigator.hardwareConcurrency || 2,
  );
  ort.env.wasm.wasmPaths = {
    mjs: options.assetUrl('/ort/ort-wasm-simd-threaded.mjs'),
    wasm: options.assetUrl('/ort/ort-wasm-simd-threaded.wasm'),
  };
  const phonemize = await createPhonemizer(options.phonemizerData, options.assetUrl);
  return {
    phonemeIds: async (text, voice) => phonemize(text, voice),
    createSession,
    createKokoroSession,
  };
}
