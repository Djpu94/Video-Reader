import type { TranslationAvailability, TranslationProvider } from '../contracts';
import { channel } from '../util/channel';
import type { TranslationCache } from './db';
import { baseLang } from './langs';
import type { DownloadProgress, TranslateChunk, TranslateRequest } from './protocol';

/** Proveedor que además sabe descargar su modelo/paquete informando del avance. */
export interface PreparableProvider extends TranslationProvider {
  prepare?(
    from: string,
    to: string,
    opts: { onProgress?: (progress: number) => void; signal?: AbortSignal },
  ): Promise<unknown>;
}

export interface TranslationServiceDeps {
  /** En orden de preferencia: Translator API de Chrome, luego Bergamot. */
  providers: PreparableProvider[];
  cache: TranslationCache;
  /** Frases por lote (equilibrio entre latencia y rendimiento). */
  batchSize?: number;
  /** Avance de descargas (el offscreen lo difunde a popup y opciones). */
  onProgress?: (progress: DownloadProgress) => void;
  logger?: Pick<Console, 'warn' | 'debug'>;
}

interface Candidate {
  provider: PreparableProvider;
  availability: Exclude<TranslationAvailability, 'no'>;
}

const pairKey = (from: string, to: string) => `${baseLang(from)}>${baseLang(to)}`;
const PREFIX = '[Lee YouTube traducción]';

/**
 * Traducción en el documento offscreen: caché persistente, elección de proveedor con respaldo,
 * lotes y reintento parcial (frase a frase) si un lote falla.
 */
export class TranslationService {
  readonly #deps: TranslationServiceDeps;
  readonly #downloads = new Map<string, DownloadProgress>();
  readonly #listeners = new Set<(p: DownloadProgress) => void>();

  constructor(deps: TranslationServiceDeps) {
    this.#deps = deps;
  }

  /** Proveedores que pueden traducir el par: primero los listos, luego los descargables. */
  async candidates(from: string, to: string): Promise<Candidate[]> {
    const checked = await Promise.all(
      this.#deps.providers.map(async (provider) => ({
        provider,
        availability: await provider.availability(from, to).catch(() => 'no' as const),
      })),
    );
    const usable = checked.filter((c): c is Candidate => c.availability !== 'no');
    return [
      ...usable.filter((c) => c.availability === 'ready'),
      ...usable.filter((c) => c.availability === 'downloadable'),
    ];
  }

  async status(from: string, to: string): Promise<TranslateChunk> {
    const [first] = await this.candidates(from, to);
    const download = this.#downloads.get(pairKey(from, to));
    return {
      kind: 'status',
      providerId: first?.provider.id ?? null,
      availability: first?.availability ?? 'no',
      ...(download?.phase === 'downloading' ? { download } : {}),
    };
  }

  #report(progress: DownloadProgress) {
    this.#downloads.set(pairKey(progress.from, progress.to), progress);
    this.#deps.onProgress?.(progress);
    for (const listener of this.#listeners) listener(progress);
  }

  /** Descarga lo necesario con el primer proveedor que lo consiga. */
  async #prepareWith(c: Candidate, from: string, to: string, signal?: AbortSignal) {
    if (c.availability === 'ready' || !c.provider.prepare) return;
    const base = { from: baseLang(from), to: baseLang(to), providerId: c.provider.id };
    this.#report({ ...base, phase: 'downloading', progress: 0 });
    try {
      await c.provider.prepare(from, to, {
        onProgress: (progress) => this.#report({ ...base, phase: 'downloading', progress }),
        ...(signal ? { signal } : {}),
      });
      this.#report({ ...base, phase: 'ready', progress: 1 });
    } catch (error) {
      this.#report({ ...base, phase: 'error', progress: 0, message: String(error) });
      throw error;
    }
  }

  /** Trabajo 'prepare': transmite el avance de la descarga. */
  async *prepare(from: string, to: string, signal?: AbortSignal): AsyncGenerator<TranslateChunk> {
    const candidates = await this.candidates(from, to);
    if (!candidates.length) {
      yield { kind: 'unsupported', from, to };
      return;
    }
    const out = channel<TranslateChunk>();
    const key = pairKey(from, to);
    const forward = (p: DownloadProgress) => {
      if (pairKey(p.from, p.to) === key) out.push({ kind: 'progress', progress: p });
    };
    this.#listeners.add(forward);
    void (async () => {
      for (const c of candidates) {
        try {
          // La descarga no se cancela si el popup se cierra: sigue en segundo plano.
          await this.#prepareWith(c, from, to);
          out.push({ kind: 'status', providerId: c.provider.id, availability: 'ready' });
          return out.close();
        } catch (error) {
          this.#deps.logger?.warn(PREFIX, `${c.provider.id} no pudo preparar ${key}`, error);
        }
      }
      out.push({ kind: 'unsupported', from, to });
      out.close();
    })();
    try {
      for await (const chunk of out) {
        if (signal?.aborted) return;
        yield chunk;
      }
    } finally {
      this.#listeners.delete(forward);
    }
  }

  /** Trabajo 'translate': primero lo que hay en caché, luego lote a lote. */
  async *translate(req: TranslateRequest, signal?: AbortSignal): AsyncGenerator<TranslateChunk> {
    const key = { videoId: req.videoId, trackId: req.trackId, targetLang: baseLang(req.to) };
    const cached = await this.#deps.cache.getMany(key, req.cues);
    if (cached.size) {
      yield {
        kind: 'translations',
        cached: true,
        translations: [...cached].map(([id, text]) => ({ id, text })),
      };
    }
    const blank = req.cues.filter((c) => !cached.has(c.id) && !c.text.trim());
    if (blank.length) {
      yield { kind: 'translations', cached: false, translations: blank.map((c) => ({ ...c })) };
    }
    let rest = req.cues.filter((c) => !cached.has(c.id) && c.text.trim());
    if (!rest.length || signal?.aborted) return;

    const candidates = await this.candidates(req.from, req.to);
    if (!candidates.length) {
      yield { kind: 'unsupported', from: req.from, to: req.to };
      return;
    }

    const size = this.#deps.batchSize ?? 16;
    let ci = 0;
    let prepared = -1;
    while (rest.length) {
      if (signal?.aborted) return;
      const batch = rest.slice(0, size);
      rest = rest.slice(size);
      for (;;) {
        const c = candidates[ci];
        if (!c) {
          yield { kind: 'failed', ids: batch.map((b) => b.id), reason: 'ningún proveedor tradujo' };
          break;
        }
        try {
          if (prepared !== ci) {
            await this.#prepareWith(c, req.from, req.to, signal);
            prepared = ci;
          }
          const texts = await c.provider.translate(
            batch.map((b) => b.text),
            req.from,
            req.to,
          );
          if (texts.length !== batch.length) throw new Error('respuesta incompleta');
          const items = batch.map((b, i) => ({
            id: b.id,
            sourceText: b.text,
            text: texts[i] ?? '',
          }));
          await this.#deps.cache.putMany(key, c.provider.id, items);
          yield {
            kind: 'translations',
            cached: false,
            providerId: c.provider.id,
            translations: items.map(({ id, text }) => ({ id, text })),
          };
          break;
        } catch (error) {
          if (signal?.aborted) return;
          this.#deps.logger?.warn(PREFIX, `lote fallido con ${c.provider.id}`, error);
          // Reintento parcial: frase a frase con el mismo proveedor.
          const ok: { id: string; sourceText: string; text: string }[] = [];
          const bad: typeof batch = [];
          if (prepared === ci) {
            for (const b of batch) {
              try {
                const [text] = await c.provider.translate([b.text], req.from, req.to);
                ok.push({ id: b.id, sourceText: b.text, text: text ?? '' });
              } catch {
                bad.push(b);
              }
            }
          } else bad.push(...batch); // ni siquiera se pudo preparar
          if (ok.length) {
            await this.#deps.cache.putMany(key, c.provider.id, ok);
            yield {
              kind: 'translations',
              cached: false,
              providerId: c.provider.id,
              translations: ok.map(({ id, text }) => ({ id, text })),
            };
          }
          if (bad.length === batch.length) {
            ci++; // este proveedor no sirve: el siguiente lo intenta con lo que falta
            batch.splice(0, batch.length, ...bad);
            continue;
          }
          if (bad.length) {
            yield { kind: 'failed', ids: bad.map((b) => b.id), reason: String(error) };
          }
          break;
        }
      }
    }
  }
}
