import { createHash } from 'node:crypto';
import type { AudioOutput, PlayOptions } from '@/lib/speech/neural/audio-output';
import type { NeuralCatalog, RemoteFile } from '@/lib/speech/neural/catalog';
import type { NeuralRuntime, PiperSession, SynthesizedAudio } from '@/lib/speech/neural/engine';
import type { KokoroSession } from '@/lib/speech/neural/kokoro';
import type { FileStore } from '@/lib/speech/neural/voice-store';
import { abortError } from '@/lib/util/async';

/** Configuración Piper mínima válida (22 050 Hz, una sola voz). */
export const PIPER_CONFIG = {
  audio: { sample_rate: 22_050 },
  espeak: { voice: 'es' },
  inference: { noise_scale: 0.667, length_scale: 1, noise_w: 0.8 },
  num_speakers: 1,
};

const bytesOf = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;

function remoteFile(url: string, bytes: ArrayBuffer): RemoteFile {
  const sha256 = createHash('sha256').update(new Uint8Array(bytes)).digest('hex');
  return { url, sha256, sizeBytes: bytes.byteLength };
}

/** Catálogo de prueba con archivos pequeños y sus huellas reales, más el servidor que los sirve. */
export function testCatalog() {
  const files = new Map<string, ArrayBuffer>([
    ['https://voices.test/es_ES-test-medium.onnx', bytesOf('modelo es')],
    ['https://voices.test/es_ES-test-medium.onnx.json', bytesOf(JSON.stringify(PIPER_CONFIG))],
    ['https://voices.test/en_US-test-medium.onnx', bytesOf('modelo en')],
    ['https://voices.test/en_US-test-medium.onnx.json', bytesOf(JSON.stringify(PIPER_CONFIG))],
    ['https://cdn.test/piper_phonemize.data', bytesOf('datos de espeak')],
    ['https://kokoro.test/model_quantized.onnx', bytesOf('modelo kokoro')],
    ['https://kokoro.test/ef_test.bin', new Float32Array(510 * 256).fill(0.5).buffer],
    ['https://kokoro.test/em_test.bin', new Float32Array(510 * 256).fill(0.25).buffer],
  ]);
  const file = (url: string) => remoteFile(url, files.get(url) as ArrayBuffer);
  const catalog: NeuralCatalog = {
    source: 'test',
    phonemizerData: file('https://cdn.test/piper_phonemize.data'),
    kokoro: { source: 'test', model: file('https://kokoro.test/model_quantized.onnx') },
    voices: [
      {
        engine: 'piper',
        id: 'piper:es_ES-test-medium',
        name: 'Prueba',
        lang: 'es-ES',
        model: file('https://voices.test/es_ES-test-medium.onnx'),
        config: file('https://voices.test/es_ES-test-medium.onnx.json'),
      },
      {
        engine: 'piper',
        id: 'piper:en_US-test-medium',
        name: 'Test',
        lang: 'en-US',
        model: file('https://voices.test/en_US-test-medium.onnx'),
        config: file('https://voices.test/en_US-test-medium.onnx.json'),
      },
      {
        engine: 'kokoro',
        id: 'kokoro:ef_test',
        name: 'Prueba',
        lang: 'es-ES',
        espeak: 'es',
        style: file('https://kokoro.test/ef_test.bin'),
      },
      {
        engine: 'kokoro',
        id: 'kokoro:em_test',
        name: 'Otra',
        lang: 'es-ES',
        espeak: 'es',
        style: file('https://kokoro.test/em_test.bin'),
      },
    ],
  };
  const requested: string[] = [];
  /** fetch que sirve el catálogo; `corrupt` devuelve otros bytes para esa URL. */
  const serve =
    (corrupt?: string): typeof fetch =>
    async (input) => {
      const url = String(input);
      requested.push(url);
      const body = url === corrupt ? bytesOf('bytes dañados') : files.get(url);
      return body ? new Response(body) : new Response('no', { status: 404 });
    };
  return { catalog, serve, requested };
}

/** Almacén de archivos en memoria (en lugar de OPFS). */
export function memoryFileStore(): FileStore & { files: Map<string, ArrayBuffer> } {
  const files = new Map<string, ArrayBuffer>();
  return {
    files,
    read: async (name) => files.get(name),
    write: async (name, bytes) => {
      files.set(name, bytes);
    },
    remove: async (name) => {
      files.delete(name);
    },
    sizes: async () => new Map([...files].map(([name, bytes]) => [name, bytes.byteLength])),
  };
}

/**
 * Runtime falso. Piper: 10 muestras por fonema (un fonema por carácter). Kokoro: los ids de
 * Piper de "a" por cada carácter (^ … $) y 100 muestras por id a la velocidad pedida.
 */
export class FakeNeuralRuntime implements NeuralRuntime {
  readonly runs: { ids: readonly number[]; lengthScale: number }[] = [];
  readonly kokoroRuns: { tokens: readonly number[]; style: Float32Array; speed: number }[] = [];
  sessions = 0;
  kokoroSessions = 0;
  kokoroReleased = 0;
  failSession: Error | undefined;

  async phonemeIds(text: string, espeakVoice?: string): Promise<number[]> {
    // Kokoro convierte los ids de Piper a IPA: 14 = "a", 1/2 = inicio/fin, 0 = relleno.
    if (espeakVoice === 'kokoro-test') return [1, ...Array.from(text, () => [14, 0]).flat(), 2];
    return Array.from(text, (_, i) => i + 1);
  }

  async createKokoroSession(): Promise<KokoroSession> {
    this.kokoroSessions++;
    return {
      backend: 'wasm',
      run: async (tokens, style, speed) => {
        this.kokoroRuns.push({ tokens, style, speed });
        return new Float32Array(Math.round((tokens.length * 100) / speed));
      },
      release: async () => {
        this.kokoroReleased++;
      },
    };
  }

  async createSession(): Promise<PiperSession> {
    if (this.failSession) throw this.failSession;
    this.sessions++;
    return {
      backend: 'wasm',
      run: async (ids, scales) => {
        this.runs.push({ ids, lengthScale: scales[1] });
        return new Float32Array(Math.round(ids.length * 10 * scales[1]));
      },
      release: async () => undefined,
    };
  }
}

/** Salida de audio falsa: registra lo reproducido; termina con `finish()` o al abortar. */
export class FakeAudioOutput implements AudioOutput {
  readonly played: { audio: SynthesizedAudio; options: PlayOptions }[] = [];
  #finish: (() => void) | undefined;

  play(audio: SynthesizedAudio, options: PlayOptions): Promise<void> {
    this.played.push({ audio, options });
    return new Promise((resolve, reject) => {
      this.#finish = resolve;
      options.signal.addEventListener('abort', () => reject(abortError()), { once: true });
    });
  }

  finish() {
    this.#finish?.();
  }
}
