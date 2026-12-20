import type { TranslationAvailability, TranslationProvider } from '../contracts';
import { baseLang } from './langs';

/*
 * Translator API de Chrome (https://developer.chrome.com/docs/ai/translator-api). Solo tipos
 * mínimos: la API aún no está en lib.dom.
 */

export type ChromeAvailability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

export interface ChromeTranslator {
  translate(text: string, opts?: { signal?: AbortSignal }): Promise<string>;
  destroy?(): void;
}

export interface CreateMonitor {
  addEventListener(type: 'downloadprogress', cb: (e: { loaded: number }) => void): void;
}

export interface TranslatorStatic {
  availability(opts: {
    sourceLanguage: string;
    targetLanguage: string;
  }): Promise<ChromeAvailability>;
  create(opts: {
    sourceLanguage: string;
    targetLanguage: string;
    monitor?: (m: CreateMonitor) => void;
    signal?: AbortSignal;
  }): Promise<ChromeTranslator>;
}

/** El objeto global `Translator`, si este contexto lo tiene. */
export function globalTranslator(): TranslatorStatic | undefined {
  const t = (globalThis as { Translator?: TranslatorStatic }).Translator;
  return typeof t?.availability === 'function' && typeof t.create === 'function' ? t : undefined;
}

const MAP: Record<ChromeAvailability, TranslationAvailability> = {
  available: 'ready',
  downloadable: 'downloadable',
  downloading: 'downloadable',
  unavailable: 'no',
};

export interface PrepareOptions {
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
}

/**
 * Proveedor con la Translator API (modelos de Chrome, en el dispositivo). La descarga de un
 * paquete de idioma nuevo exige un gesto del usuario: si este contexto no lo tiene (el offscreen),
 * `create` falla y el servicio pasa al respaldo. Por eso el popup y las opciones descargan el
 * paquete ellos mismos al activar "Traducir a…".
 */
export class ChromeTranslatorProvider implements TranslationProvider {
  readonly id = 'chrome-translator';
  readonly #api: () => TranslatorStatic | undefined;
  readonly #instances = new Map<string, Promise<ChromeTranslator>>();

  constructor(api: () => TranslatorStatic | undefined = globalTranslator) {
    this.#api = api;
  }

  async availability(from: string, to: string): Promise<TranslationAvailability> {
    const api = this.#api();
    if (!api) return 'no';
    try {
      const a = await api.availability({
        sourceLanguage: baseLang(from),
        targetLanguage: baseLang(to),
      });
      return MAP[a] ?? 'no';
    } catch {
      return 'no';
    }
  }

  /** Crea (y descarga si hace falta) el traductor del par, informando del avance 0..1. */
  prepare(from: string, to: string, opts: PrepareOptions = {}): Promise<ChromeTranslator> {
    const api = this.#api();
    if (!api) return Promise.reject(new Error('Translator API no disponible'));
    const key = `${baseLang(from)}>${baseLang(to)}`;
    let instance = this.#instances.get(key);
    if (!instance) {
      instance = api.create({
        sourceLanguage: baseLang(from),
        targetLanguage: baseLang(to),
        monitor: (m) =>
          m.addEventListener('downloadprogress', (e) => opts.onProgress?.(Math.min(1, e.loaded))),
        ...(opts.signal ? { signal: opts.signal } : {}),
      });
      this.#instances.set(key, instance);
      instance.catch(() => this.#instances.delete(key));
    }
    return instance;
  }

  async translate(
    texts: string[],
    from: string,
    to: string,
    onProgress?: (done: number, total: number) => void,
  ): Promise<string[]> {
    const translator = await this.prepare(from, to);
    const out: string[] = [];
    for (const text of texts) {
      out.push(text.trim() ? await translator.translate(text) : text);
      onProgress?.(out.length, texts.length);
    }
    return out;
  }
}
