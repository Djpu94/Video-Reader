import { createHash } from 'node:crypto';
import type { AudioOutput, PlayOptions } from '@/lib/speech/neural/audio-output';
import type { NeuralCatalog, RemoteFile } from '@/lib/speech/neural/catalog';
import type { PiperRuntime, PiperSession, SynthesizedAudio } from '@/lib/speech/neural/engine';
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
  ]);
  const file = (url: string) => remoteFile(url, files.get(url) as ArrayBuffer);
  const catalog: NeuralCatalog = {
    source: 'test',
    phonemizerData: file('https://cdn.test/piper_phonemize.data'),
    voices: [
      {
        id: 'piper:es_ES-test-medium',
        name: 'Prueba',
        lang: 'es-ES',
        model: file('https://voices.test/es_ES-test-medium.onnx'),
        config: file('https://voices.test/es_ES-test-medium.onnx.json'),
      },
      {
        id: 'piper:en_US-test-medium',
        name: 'Test',
        lang: 'en-US',
        model: file('https://voices.test/en_US-test-medium.onnx'),
        config: file('https://voices.test/en_US-test-medium.onnx.json'),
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

/** Runtime Piper falso: 10 muestras por fonema (un fonema por carácter) a 1000 Hz. */
export class FakePiperRuntime implements PiperRuntime {
  readonly runs: { ids: readonly number[]; lengthScale: number }[] = [];
  sessions = 0;
  failSession: Error | undefined;

  async phonemeIds(text: string): Promise<number[]> {
    return Array.from(text, (_, i) => i + 1);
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
