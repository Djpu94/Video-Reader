import { z } from 'zod';
import type { KokoroSession } from './kokoro';

/*
 * Síntesis Piper (VITS): texto → IDs de fonemas (eSpeak NG) → modelo ONNX → muestras PCM.
 * Aquí solo vive la lógica; el runtime real (onnxruntime-web + fonemizador WASM) se inyecta, así
 * los tests usan uno falso. Kokoro (prompt 11, kokoro.ts) comparte el runtime y la cola.
 */

/** Lo que se usa del `.onnx.json` de cada voz. */
export const PiperConfigSchema = z.object({
  audio: z.object({ sample_rate: z.number().int().positive() }),
  espeak: z.object({ voice: z.string().min(1) }),
  inference: z.object({
    noise_scale: z.number(),
    length_scale: z.number().positive(),
    noise_w: z.number(),
  }),
  num_speakers: z.number().int().positive().default(1),
});
export type PiperConfig = z.infer<typeof PiperConfigSchema>;

export type Backend = 'wasm';

export interface SynthesizedAudio {
  samples: Float32Array;
  sampleRate: number;
}

export const durationMsOf = (audio: SynthesizedAudio) =>
  (audio.samples.length / audio.sampleRate) * 1000;

/** Sesión ONNX de un modelo cargado. */
export interface PiperSession {
  readonly backend: Backend;
  run(
    phonemeIds: readonly number[],
    scales: readonly [number, number, number],
  ): Promise<Float32Array>;
  release(): Promise<void>;
}

/** Lo que los motores necesitan del entorno (navegador real o dobles). */
export interface NeuralRuntime {
  phonemeIds(text: string, espeakVoice: string): Promise<number[]>;
  createSession(model: ArrayBuffer): Promise<PiperSession>;
  createKokoroSession(model: ArrayBuffer): Promise<KokoroSession>;
}

/** Una voz natural cargada (Piper o Kokoro). */
export interface NeuralVoice {
  readonly backend: Backend;
  synthesize(text: string, rate: number, priority?: SynthesisPriority): Promise<SynthesizedAudio>;
  release(): Promise<void>;
}

/** Más velocidad = fonemas más cortos. Fuera de este rango la voz se degrada; el resto lo hace el reproductor. */
const MIN_RATE = 0.5;
const MAX_RATE = 2;

/** `now`: debe sonar ya (pasa delante); `ahead`: síntesis adelantada. */
export type SynthesisPriority = 'now' | 'ahead';

interface SynthesisTask {
  run: () => Promise<SynthesizedAudio>;
  resolve: (audio: SynthesizedAudio) => void;
  reject: (error: unknown) => void;
}

/** Síntesis de una en una (ONNX no admite paralelas); lo que debe sonar ya pasa delante. */
export class SynthesisQueue {
  readonly #tasks: SynthesisTask[] = [];
  #isRunning = false;

  add(
    run: () => Promise<SynthesizedAudio>,
    priority: SynthesisPriority,
  ): Promise<SynthesizedAudio> {
    return new Promise((resolve, reject) => {
      const task = { run, resolve, reject };
      if (priority === 'now') this.#tasks.unshift(task);
      else this.#tasks.push(task);
      void this.#drain();
    });
  }

  async #drain(): Promise<void> {
    if (this.#isRunning) return;
    this.#isRunning = true;
    for (let task = this.#tasks.shift(); task; task = this.#tasks.shift()) {
      try {
        task.resolve(await task.run());
      } catch (error) {
        task.reject(error);
      }
    }
    this.#isRunning = false;
  }
}

/** Una voz Piper lista para sintetizar. */
export class PiperVoice implements NeuralVoice {
  readonly #config: PiperConfig;
  readonly #runtime: NeuralRuntime;
  readonly #session: PiperSession;
  readonly #queue = new SynthesisQueue();

  private constructor(config: PiperConfig, runtime: NeuralRuntime, session: PiperSession) {
    this.#config = config;
    this.#runtime = runtime;
    this.#session = session;
  }

  /** Valida la configuración y crea la sesión ONNX (la parte lenta: ~2 s con 60 MB). */
  static async load(
    model: ArrayBuffer,
    config: unknown,
    runtime: NeuralRuntime,
  ): Promise<PiperVoice> {
    const parsed = PiperConfigSchema.safeParse(config);
    if (!parsed.success) throw new Error('La configuración de la voz no es válida');
    if (parsed.data.num_speakers > 1) throw new Error('Voces con varios hablantes no soportadas');
    return new PiperVoice(parsed.data, runtime, await runtime.createSession(model));
  }

  get backend(): Backend {
    return this.#session.backend;
  }

  /** Sintetiza `text` a la velocidad `rate` (1 = la natural de la voz). */
  synthesize(
    text: string,
    rate: number,
    priority: SynthesisPriority = 'ahead',
  ): Promise<SynthesizedAudio> {
    return this.#queue.add(() => this.#synthesizeNow(text, rate), priority);
  }

  release(): Promise<void> {
    return this.#session.release();
  }

  async #synthesizeNow(text: string, rate: number): Promise<SynthesizedAudio> {
    const { espeak, inference, audio } = this.#config;
    const ids = await this.#runtime.phonemeIds(text, espeak.voice);
    const clamped = Math.min(MAX_RATE, Math.max(MIN_RATE, rate));
    const scales = [
      inference.noise_scale,
      inference.length_scale / clamped,
      inference.noise_w,
    ] as const;
    const samples = await this.#session.run(ids, scales);
    return { samples, sampleRate: audio.sample_rate };
  }
}
