import { downloadBytes, sha256Hex } from '../../util/download';
import {
  findNeuralVoice,
  NEURAL_CATALOG,
  type NeuralCatalog,
  type NeuralVoiceEntry,
  type RemoteFile,
} from './catalog';

/*
 * Voces neuronales guardadas en OPFS (origen de la extensión: lo comparten popup, opciones y el
 * documento offscreen; el content script no). Un archivo solo se escribe entero y verificado;
 * al cargarlo se vuelve a verificar, así un archivo dañado nunca llega al motor.
 */

/** Almacén mínimo de archivos (OPFS en la extensión; memoria en los tests). */
export interface FileStore {
  read(name: string): Promise<ArrayBuffer | undefined>;
  write(name: string, bytes: ArrayBuffer): Promise<void>;
  remove(name: string): Promise<void>;
  /** Nombre → tamaño en bytes. */
  sizes(): Promise<Map<string, number>>;
}

/** Archivo descargado que no coincide con su huella, o voz guardada que se ha dañado. */
export class CorruptVoiceError extends Error {
  constructor(readonly fileName: string) {
    super(`El archivo ${fileName} no coincide con su huella SHA-256`);
    this.name = 'CorruptVoiceError';
  }
}

export class MissingVoiceError extends Error {
  constructor(readonly voiceId: string) {
    super(`La voz ${voiceId} no está descargada`);
    this.name = 'MissingVoiceError';
  }
}

export interface InstalledVoice {
  entry: NeuralVoiceEntry;
  model: ArrayBuffer;
  /** JSON de configuración de Piper, sin validar todavía. */
  config: unknown;
}

export interface InstallOptions {
  /** Avance 0..1 de lo que falta por descargar. */
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
}

export interface VoiceStoreDeps {
  files: FileStore;
  catalog?: NeuralCatalog;
  fetch?: typeof fetch;
}

/** Nombre del archivo guardado: el último segmento de su URL. */
export const storedName = (file: RemoteFile) => file.url.slice(file.url.lastIndexOf('/') + 1);

export class VoiceStore {
  readonly #files: FileStore;
  readonly #catalog: NeuralCatalog;
  readonly #fetch: typeof fetch | undefined;

  constructor(deps: VoiceStoreDeps) {
    this.#files = deps.files;
    this.#catalog = deps.catalog ?? NEURAL_CATALOG;
    this.#fetch = deps.fetch;
  }

  /** Voces con todos sus archivos guardados (comprobación rápida por tamaño). */
  async installedIds(): Promise<Set<string>> {
    const sizes = await this.#files.sizes();
    const isSaved = (file: RemoteFile) => sizes.get(storedName(file)) === file.sizeBytes;
    if (!isSaved(this.#catalog.phonemizerData)) return new Set();
    const installed = this.#catalog.voices.filter((v) => isSaved(v.model) && isSaved(v.config));
    return new Set(installed.map((v) => v.id));
  }

  /** Descarga lo que falte de la voz (y los datos del fonemizador la primera vez). */
  async install(voiceId: string, options: InstallOptions = {}): Promise<void> {
    const entry = this.#entry(voiceId);
    const sizes = await this.#files.sizes();
    const missing = [entry.model, entry.config, this.#catalog.phonemizerData].filter(
      (file) => sizes.get(storedName(file)) !== file.sizeBytes,
    );
    const total = missing.reduce((sum, file) => sum + file.sizeBytes, 0) || 1;
    let received = 0;
    options.onProgress?.(0);
    for (const file of missing) {
      const bytes = await downloadBytes(file.url, {
        ...(this.#fetch ? { fetch: this.#fetch } : {}),
        signal: options.signal,
        onBytes: (n) => {
          received += n;
          options.onProgress?.(Math.min(0.99, received / total));
        },
      });
      if ((await sha256Hex(bytes)) !== file.sha256) throw new CorruptVoiceError(storedName(file));
      await this.#files.write(storedName(file), bytes);
    }
    options.onProgress?.(1);
  }

  /** Borra la voz; los datos del fonemizador se van con la última. */
  async remove(voiceId: string): Promise<void> {
    const entry = this.#entry(voiceId);
    await this.#files.remove(storedName(entry.model));
    await this.#files.remove(storedName(entry.config));
    const remaining = await this.installedIds();
    if (remaining.size === 0) await this.#files.remove(storedName(this.#catalog.phonemizerData));
  }

  /** Lee y verifica la voz. Lanza MissingVoiceError o CorruptVoiceError. */
  async load(voiceId: string): Promise<InstalledVoice> {
    const entry = this.#entry(voiceId);
    const model = await this.#readVerified(entry.model, voiceId);
    const config: unknown = JSON.parse(
      new TextDecoder().decode(await this.#readVerified(entry.config, voiceId)),
    );
    return { entry, model, config };
  }

  /** Datos de eSpeak NG para el fonemizador (compartidos). */
  loadPhonemizerData(): Promise<ArrayBuffer> {
    return this.#readVerified(this.#catalog.phonemizerData, 'phonemizer');
  }

  #entry(voiceId: string): NeuralVoiceEntry {
    const entry = findNeuralVoice(voiceId, this.#catalog);
    if (!entry) throw new MissingVoiceError(voiceId);
    return entry;
  }

  async #readVerified(file: RemoteFile, voiceId: string): Promise<ArrayBuffer> {
    const bytes = await this.#files.read(storedName(file));
    if (!bytes) throw new MissingVoiceError(voiceId);
    if ((await sha256Hex(bytes)) !== file.sha256) throw new CorruptVoiceError(storedName(file));
    return bytes;
  }
}

/** Carpeta `voices/` de OPFS (origen privado de la extensión). */
export function opfsFileStore(folder = 'voices'): FileStore {
  const directory = async () =>
    (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
  return {
    async read(name) {
      try {
        const handle = await (await directory()).getFileHandle(name);
        return await (await handle.getFile()).arrayBuffer();
      } catch {
        return undefined; // no existe
      }
    },
    async write(name, bytes) {
      const handle = await (await directory()).getFileHandle(name, { create: true });
      const writable = await handle.createWritable();
      await writable.write(bytes);
      await writable.close();
    },
    async remove(name) {
      await (await directory()).removeEntry(name).catch(() => undefined); // ya no estaba
    },
    async sizes() {
      const sizes = new Map<string, number>();
      for await (const [name, handle] of (await directory()).entries()) {
        if (handle.kind === 'file')
          sizes.set(name, (await (handle as FileSystemFileHandle).getFile()).size);
      }
      return sizes;
    },
  };
}
