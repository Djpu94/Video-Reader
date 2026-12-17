import type {
  ProviderContext,
  SpeechProvider,
  SubtitleProvider,
  TranslationProvider,
} from '../contracts';

interface Entry<P> {
  provider: P;
  priority: number;
  order: number;
}

/**
 * Registro genérico ordenado por prioridad (mayor primero; empate = orden de registro).
 * Los SubtitleProvider traen su prioridad; para el resto se indica al registrar.
 */
export class ProviderRegistry<P extends { readonly id: string; readonly priority?: number }> {
  readonly #entries = new Map<string, Entry<P>>();
  #counter = 0;

  /** Registra (o reemplaza, si el id ya existe) un proveedor. Devuelve la función para quitarlo. */
  register(provider: P, priority: number = provider.priority ?? 0): () => void {
    this.#entries.set(provider.id, { provider, priority, order: this.#counter++ });
    return () => {
      if (this.#entries.get(provider.id)?.provider === provider) this.#entries.delete(provider.id);
    };
  }

  get(id: string): P | undefined {
    return this.#entries.get(id)?.provider;
  }

  /** Proveedores ordenados por prioridad descendente. */
  list(): P[] {
    return [...this.#entries.values()]
      .sort((a, b) => b.priority - a.priority || a.order - b.order)
      .map((e) => e.provider);
  }

  get size(): number {
    return this.#entries.size;
  }
}

export class SubtitleProviderRegistry extends ProviderRegistry<SubtitleProvider> {
  /** Primer proveedor (por prioridad) que se declara disponible; los errores cuentan como "no". */
  async firstAvailable(ctx: ProviderContext): Promise<SubtitleProvider | undefined> {
    for (const provider of this.list()) {
      try {
        if (await provider.isAvailable(ctx)) return provider;
      } catch (error) {
        console.warn(`[Lee YouTube] isAvailable falló en ${provider.id}`, error);
      }
    }
    return undefined;
  }
}

export type SpeechProviderRegistry = ProviderRegistry<SpeechProvider>;
export type TranslationProviderRegistry = ProviderRegistry<TranslationProvider>;
