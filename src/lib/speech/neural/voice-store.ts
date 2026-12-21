import { downloadBytes, sha256Hex } from '../../util/download';
import {
  findNeuralVoice,
  type KokoroVoiceEntry,
  NEURAL_CATALOG,
  type NeuralCatalog,
  type NeuralVoiceEntry,
  ownFiles,
  type PiperVoiceEntry,
  type RemoteFile,
  sharedFiles,
} from './catalog';

/*
 * Voces neuronales guardadas en OPFS (origen de la extensión: lo comparten popup, opciones y el
 * documento offscreen; el content script no). Un archivo solo se escribe entero y verificado;
 * al cargarlo se vuelve a verificar, así un archivo dañado nunca llega al motor.
 * Kokoro (prompt 11): su modelo se baja con la primera voz y se borra con la última.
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

export type InstalledVoice =
  | {
      engine: 'piper';
      entry: PiperVoiceEntry;
      model: ArrayBuffer;
      /** JSON de configuración de Piper, sin validar todavía. */
      config: unknown;
    }
  | {
      engine: 'kokoro';
      entry: KokoroVoiceEntry;
      /** Vectores de estilo de la voz; el modelo compartido se lee con loadKokoroModel(). */
      style: ArrayBuffer;
    };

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
    const installed = this.#catalog.voices.filter((v) => this.#filesOf(v).every(isSaved));
    return new Set(installed.map((v) => v.id));
  }

  /**
   * Descarga lo que falte de la voz: sus archivos y, la primera vez, los compartidos (datos del
   * fonemizador; en Kokoro, también el modelo).
   */
  async install(voiceId: string, options: InstallOptions = {}): Promise<void> {
    const entry = this.#entry(voiceId);
    const sizes = await this.#files.sizes();
    const missing = this.#filesOf(entry).filter(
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

  /** Borra la voz; el modelo Kokoro se va con su última voz y el fonemizador, con la última. */
  async remove(voiceId: string): Promise<void> {
    const entry = this.#entry(voiceId);
    for (const file of ownFiles(entry)) await this.#files.remove(storedName(file));
    const remaining = await this.installedIds();
    const kokoroLeft = this.#catalog.voices.some(
      (v) => v.engine === 'kokoro' && remaining.has(v.id),
    );
    if (entry.engine === 'kokoro' && !kokoroLeft) {
      await this.#files.remove(storedName(this.#catalog.kokoro.model));
    }
    if (remaining.size === 0) await this.#files.remove(storedName(this.#catalog.phonemizerData));
  }

  /** Lee y verifica la voz. Lanza MissingVoiceError o CorruptVoiceError. */
  async load(voiceId: string): Promise<InstalledVoice> {
    const entry = this.#entry(voiceId);
    if (entry.engine === 'kokoro') {
      return { engine: 'kokoro', entry, style: await this.#readVerified(entry.style, voiceId) };
    }
    const model = await this.#readVerified(entry.model, voiceId);
    const config: unknown = JSON.parse(
      new TextDecoder().decode(await this.#readVerified(entry.config, voiceId)),
    );
    return { engine: 'piper', entry, model, config };
  }

  /** Datos de eSpeak NG para el fonemizador (compartidos). */
  loadPhonemizerData(): Promise<ArrayBuffer> {
    return this.#readVerified(this.#catalog.phonemizerData, 'phonemizer');
  }

  /** Modelo Kokoro compartido (92 MB), verificado. */
  loadKokoroModel(): Promise<ArrayBuffer> {
    return this.#readVerified(this.#catalog.kokoro.model, 'kokoro');
  }

  #filesOf(entry: NeuralVoiceEntry): RemoteFile[] {
    return [...ownFiles(entry), ...sharedFiles(entry, this.#catalog)];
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
