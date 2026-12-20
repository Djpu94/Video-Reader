/*
 * Motor Bergamot: el worker WASM de @browsermt/bergamot-translator (copiado a /bergamot/ en la
 * build). Protocolo del worker: { id, name, args } → { id, result } | { id, error }.
 */

export interface Pair {
  from: string;
  to: string;
}

/** Lo que el worker necesita para cargar un modelo (formato de bergamot-translator). */
export interface ModelBuffers {
  model: ArrayBuffer;
  shortlist: ArrayBuffer;
  vocabs: ArrayBuffer[];
  qualityModel: ArrayBuffer | null;
  config: Record<string, string>;
}

export interface BergamotEngine {
  hasModel(pair: Pair): Promise<boolean>;
  loadModel(pair: Pair, buffers: ModelBuffers): Promise<void>;
  /** `models`: un par directo o dos con pivote (de → en → a). */
  translate(models: Pair[], texts: string[]): Promise<string[]>;
  dispose(): void;
}

interface WorkerLike {
  postMessage(msg: unknown): void;
  addEventListener(type: 'message' | 'error', cb: (e: MessageEvent | ErrorEvent) => void): void;
  terminate(): void;
}

export class WorkerBergamotEngine implements BergamotEngine {
  readonly #worker: WorkerLike;
  readonly #pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  readonly #ready: Promise<unknown>;
  #serial = 0;

  constructor(workerUrl: string, createWorker = (url: string) => new Worker(url) as WorkerLike) {
    this.#worker = createWorker(workerUrl);
    this.#worker.addEventListener('message', (e) => {
      const { id, result, error } = (e as MessageEvent).data as {
        id: number;
        result?: unknown;
        error?: { message?: string };
      };
      const p = this.#pending.get(id);
      if (!p) return;
      this.#pending.delete(id);
      if (error !== undefined) p.reject(new Error(error.message ?? 'Error del worker Bergamot'));
      else p.resolve(result);
    });
    this.#worker.addEventListener('error', (e) => {
      const err = new Error(`Worker Bergamot: ${(e as ErrorEvent).message ?? 'error'}`);
      for (const p of this.#pending.values()) p.reject(err);
      this.#pending.clear();
    });
    this.#ready = this.#call('initialize', { cacheSize: 0, useNativeIntGemm: false });
  }

  #call(name: string, ...args: unknown[]): Promise<unknown> {
    const id = ++this.#serial;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#worker.postMessage({ id, name, args });
    });
  }

  async hasModel(pair: Pair): Promise<boolean> {
    await this.#ready;
    return (await this.#call('hasTranslationModel', pair)) === true;
  }

  async loadModel(pair: Pair, buffers: ModelBuffers): Promise<void> {
    await this.#ready;
    await this.#call('loadTranslationModel', pair, buffers);
  }

  async translate(models: Pair[], texts: string[]): Promise<string[]> {
    await this.#ready;
    const out = (await this.#call('translate', {
      models,
      texts: texts.map((text) => ({ text, html: false })),
    })) as { target: { text: string } }[];
    return out.map((r) => r.target.text);
  }

  dispose(): void {
    this.#worker.terminate();
  }
}
