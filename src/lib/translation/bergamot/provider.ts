import type { TranslationAvailability, TranslationProvider } from '../../contracts';
import { baseLang } from '../langs';
import type { BergamotEngine, ModelBuffers, Pair } from './engine';
import type { DownloadOptions, ModelEntry, ModelFile, ModelStore, Registry } from './model-store';

const PIVOT = 'en';

/** Modelos necesarios para el par: directo o pivotando por inglés. null = no hay. */
export function routeFor(registry: Registry, from: string, to: string): Pair[] | null {
  const f = baseLang(from);
  const t = baseLang(to);
  if (f === t) return null;
  const has = (a: string, b: string) => Boolean(registry[`${a}${b}`]);
  if (has(f, t)) return [{ from: f, to: t }];
  if (f !== PIVOT && t !== PIVOT && has(f, PIVOT) && has(PIVOT, t)) {
    return [
      { from: f, to: PIVOT },
      { from: PIVOT, to: t },
    ];
  }
  return null;
}

const filesOf = (entry: ModelEntry): ModelFile[] =>
  Object.values(entry).filter((f): f is ModelFile => Boolean(f?.name));

function toBuffers(entry: ModelEntry, filesByName: Map<string, ArrayBuffer>): ModelBuffers {
  const get = (part: string) => {
    const file = entry[part];
    return file ? filesByName.get(file.name) : undefined;
  };
  const model = get('model');
  const shortlist = get('lex');
  const vocab = get('vocab');
  const src = get('srcvocab');
  const trg = get('trgvocab');
  if (!model || !shortlist) throw new Error('Modelo Bergamot incompleto');
  const vocabs = vocabularies(vocab, src, trg);
  const config: Record<string, string> = {};
  if (entry.model?.name.endsWith('intgemm8.bin')) config['gemm-precision'] = 'int8shiftAll';
  return { model, shortlist, vocabs, qualityModel: null, config };
}

/** Un vocabulario compartido o el par origen/destino; sin ninguno, el modelo no sirve. */
function vocabularies(
  shared: ArrayBuffer | undefined,
  source: ArrayBuffer | undefined,
  target: ArrayBuffer | undefined,
): ArrayBuffer[] {
  if (shared) return [shared];
  if (source && target) return [source, target];
  throw new Error('Modelo Bergamot sin vocabulario');
}

export interface BergamotProviderDeps {
  store: ModelStore;
  /** Se crea al primer uso (arrancar el WASM cuesta). */
  createEngine: () => BergamotEngine;
}

/**
 * Respaldo local: Bergamot (WASM) en un worker del documento offscreen. Descarga los modelos una
 * vez (avance por `prepare`) y después traduce sin conexión.
 */
export class BergamotProvider implements TranslationProvider {
  readonly id = 'bergamot';
  readonly #deps: BergamotProviderDeps;
  #engine: BergamotEngine | undefined;
  readonly #loading = new Map<string, Promise<void>>();

  constructor(deps: BergamotProviderDeps) {
    this.#deps = deps;
  }

  get #eng(): BergamotEngine {
    this.#engine ??= this.#deps.createEngine();
    return this.#engine;
  }

  async #route(from: string, to: string): Promise<{ route: Pair[]; registry: Registry } | null> {
    const registry = await this.#deps.store.registry();
    const route = routeFor(registry, from, to);
    return route ? { route, registry } : null;
  }

  async availability(from: string, to: string): Promise<TranslationAvailability> {
    try {
      const found = await this.#route(from, to);
      if (!found) return 'no';
      const files = found.route.flatMap((p) => filesOf(found.registry[`${p.from}${p.to}`] ?? {}));
      return (await this.#deps.store.hasFiles(files)) ? 'ready' : 'downloadable';
    } catch {
      return 'no'; // sin registro (sin conexión y nunca descargado)
    }
  }

  /** Descarga (si falta) y carga en el worker los modelos del par. */
  async prepare(from: string, to: string, opts: DownloadOptions = {}): Promise<Pair[]> {
    const found = await this.#route(from, to);
    if (!found) throw new Error(`Bergamot no traduce ${from} → ${to}`);
    const { route, registry } = found;
    const entries = route.map((p) => registry[`${p.from}${p.to}`] ?? {});
    const all = entries.flatMap(filesOf);
    const files = await this.#deps.store.getFiles(all, opts);
    for (const [i, pair] of route.entries()) {
      const key = `${pair.from}${pair.to}`;
      let loading = this.#loading.get(key);
      if (!loading) {
        loading = (async () => {
          if (!(await this.#eng.hasModel(pair))) {
            await this.#eng.loadModel(pair, toBuffers(entries[i] ?? {}, files));
          }
        })();
        this.#loading.set(key, loading);
        loading.catch(() => this.#loading.delete(key));
      }
      await loading;
    }
    return route;
  }

  async translate(
    texts: string[],
    from: string,
    to: string,
    onProgress?: (done: number, total: number) => void,
  ): Promise<string[]> {
    const route = await this.prepare(from, to);
    const out = await this.#eng.translate(route, texts);
    onProgress?.(texts.length, texts.length);
    return out;
  }
}
