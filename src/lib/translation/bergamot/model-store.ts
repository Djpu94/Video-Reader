import { downloadBytes, sha256Hex } from '../../util/download';
import type { VideoReaderDB } from '../db';

/*
 * Modelos de Bergamot (Firefox Translations): registro y archivos, guardados en Dexie para
 * traducir sin conexión una vez descargados. Cada archivo se verifica con su SHA-256.
 */

export const REGISTRY_URL = 'https://bergamot.s3.amazonaws.com/models/index.json';
const REGISTRY_KEY = 'bergamot-registry';
/** Con registro guardado más reciente que esto, ni se consulta la red. */
const REGISTRY_FRESH_MS = 7 * 24 * 3600 * 1000;

export interface ModelFile {
  name: string;
  size: number;
  expectedSha256Hash: string;
}
/** Partes de un modelo: model, lex, vocab (o srcvocab + trgvocab), qualityModel... */
export type ModelEntry = Record<string, ModelFile | undefined>;
/** Clave "enes" (inglés → español). */
export type Registry = Record<string, ModelEntry>;

export interface ModelStoreDeps {
  db: VideoReaderDB;
  fetch?: typeof fetch;
  registryUrl?: string;
  now?: () => number;
  sha256?: (bytes: ArrayBuffer) => Promise<string>;
}

export interface DownloadOptions {
  /** Avance 0..1 de lo que falta por descargar. */
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
}

export class ModelStore {
  readonly #db: VideoReaderDB;
  readonly #fetch: typeof fetch;
  readonly #url: string;
  readonly #now: () => number;
  readonly #sha256: (bytes: ArrayBuffer) => Promise<string>;
  #registry: Promise<Registry> | undefined;

  constructor(deps: ModelStoreDeps) {
    this.#db = deps.db;
    this.#fetch = deps.fetch ?? ((...args) => fetch(...args));
    this.#url = deps.registryUrl ?? REGISTRY_URL;
    this.#now = deps.now ?? Date.now;
    this.#sha256 = deps.sha256 ?? sha256Hex;
  }

  /** Registro de modelos: el guardado si es reciente; si no, la red; sin red, el guardado. */
  registry(): Promise<Registry> {
    this.#registry ??= this.#loadRegistry().catch((error: unknown) => {
      this.#registry = undefined;
      throw error;
    });
    return this.#registry;
  }

  async #loadRegistry(): Promise<Registry> {
    const saved = await this.#db.kv.get(REGISTRY_KEY);
    if (saved && this.#now() - saved.savedAt < REGISTRY_FRESH_MS) return saved.value as Registry;
    try {
      const response = await this.#fetch(this.#url, { credentials: 'omit' });
      if (!response.ok) throw new Error(`registro de modelos: HTTP ${response.status}`);
      const value = (await response.json()) as Registry;
      await this.#db.kv.put({ key: REGISTRY_KEY, value, savedAt: this.#now() });
      return value;
    } catch (error) {
      if (saved) return saved.value as Registry; // sin conexión: vale el guardado aunque sea viejo
      throw error;
    }
  }

  async hasFiles(files: readonly ModelFile[]): Promise<boolean> {
    const rows = await this.#db.modelFiles.bulkGet(files.map((f) => f.name));
    return rows.every((row, i) => row && row.sha256 === files[i]?.expectedSha256Hash);
  }

  /** Devuelve los archivos (url → datos), descargando y guardando los que falten. */
  async getFiles(
    files: readonly ModelFile[],
    opts: DownloadOptions = {},
  ): Promise<Map<string, ArrayBuffer>> {
    const out = new Map<string, ArrayBuffer>();
    const rows = await this.#db.modelFiles.bulkGet(files.map((f) => f.name));
    const missing: ModelFile[] = [];
    files.forEach((f, i) => {
      const row = rows[i];
      if (row && row.sha256 === f.expectedSha256Hash) out.set(f.name, row.data);
      else missing.push(f);
    });
    if (!missing.length) return out;

    const total = missing.reduce((n, f) => n + f.size, 0) || 1;
    let loaded = 0;
    opts.onProgress?.(0);
    for (const file of missing) {
      const bytes = await downloadBytes(file.name, {
        fetch: this.#fetch,
        signal: opts.signal,
        onBytes: (n) => {
          loaded += n;
          opts.onProgress?.(Math.min(0.99, loaded / total));
        },
      });
      const hash = await this.#sha256(bytes);
      if (hash !== file.expectedSha256Hash) {
        throw new Error(`El archivo ${file.name} no coincide con su huella SHA-256`);
      }
      await this.#db.modelFiles.put({
        url: file.name,
        sha256: hash,
        size: bytes.byteLength,
        data: bytes,
        savedAt: this.#now(),
      });
      out.set(file.name, bytes);
    }
    opts.onProgress?.(1);
    return out;
  }
}
