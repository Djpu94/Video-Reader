import type { Cue } from '../contracts';
import type { CuesUpdate } from '../playback/controller';
import { sameLang } from './langs';
import type { TranslateChunk, TranslateRequest } from './protocol';

/*
 * Content script: convierte las frases del vídeo en frases traducidas con los MISMOS tiempos
 * (source 'translated') que entran al planificador de siempre.
 *
 * - Vídeo completo: se entregan al momento con el texto pendiente; se traducen por ventanas de
 *   los próximos 60 s (cada segundo se pide lo que falte) y cada traducción se aplica en cuanto
 *   llega. El planificador espera a una frase pendiente dentro de su ventana.
 * - En vivo: cada lote se traduce al llegar y se entrega ya traducido.
 * - Reintento parcial: si un trabajo se corta, solo se vuelven a pedir las frases que faltaban.
 */

export type TranslateFn = (
  req: TranslateRequest,
  onChunk: (chunk: TranslateChunk) => void,
  signal: AbortSignal,
) => Promise<void>;

export interface CueOutput {
  setCues(update: CuesUpdate): void;
  patchCues(cues: Cue[]): void;
}

export interface CueTranslatorOptions {
  translate: TranslateFn;
  output: CueOutput;
  /** Posición del vídeo en ms. */
  getTimeMs: () => number;
  /** Ventana por delante que se mantiene traducida. */
  windowMs?: number;
  /** Margen por detrás (una frase recién empezada aún se puede leer). */
  behindMs?: number;
  maxPerJob?: number;
  intervalMs?: number;
  maxAttempts?: number;
  /**
   * Ningún traductor local puede con el par (o no tradujo ni una frase): quien lo usa puede
   * pedir otra fuente, como la traducción automática de YouTube (prompt 11).
   */
  onUnavailable?: (info: { videoId: string; from: string; to: string }) => void;
  logger?: Pick<Console, 'warn' | 'debug' | 'info'>;
}

type Status = 'pending' | 'requested' | 'done' | 'failed';

interface Entry {
  cue: Cue;
  status: Status;
  attempts: number;
}

const PREFIX = '[Lee YouTube traducción]';

export class CueTranslator {
  readonly #opts: CueTranslatorOptions;
  #target: string | null = null;
  #last: CuesUpdate | undefined;
  #entries = new Map<string, Entry>();
  #order: Entry[] = [];
  #ctx: { videoId: string; trackId: string; from: string } | undefined;
  #inflight: AbortController | undefined;
  readonly #live = new Set<AbortController>();
  #timer: ReturnType<typeof setInterval> | undefined;
  #generation = 0;

  constructor(opts: CueTranslatorOptions) {
    this.#opts = opts;
  }

  get target(): string | null {
    return this.#target;
  }

  /** Idioma destino (null = sin traducción). Si cambia, se reaplica a las frases actuales. */
  setTarget(target: string | null): void {
    if (target === this.#target) return;
    this.#target = target;
    if (this.#last) this.push(this.#last);
  }

  /** ¿La frase espera su traducción? (el planificador no la lee aún). */
  isPending = (cue: Cue): boolean => {
    const status = this.#entries.get(cue.id)?.status;
    return status === 'pending' || status === 'requested';
  };

  push(update: CuesUpdate): void {
    if (!update.append) {
      this.#reset();
      this.#last = update;
    }
    const lang = update.cues[0]?.lang;
    const target = this.#target;
    const translating = target !== null && !!lang && lang !== 'und' && !sameLang(lang, target);

    if (update.mode === 'live') {
      if (!update.append) this.#opts.output.setCues({ ...update, cues: [] });
      if (!update.cues.length) return;
      if (!translating) {
        this.#opts.output.setCues({ ...update, append: true });
        return;
      }
      this.#translateLive(update, target, lang);
      return;
    }

    if (!translating) {
      this.#opts.output.setCues(update);
      return;
    }
    this.#ctx = { videoId: update.videoId, trackId: update.trackId ?? 'unknown', from: lang };
    this.#order = [...update.cues]
      .sort((a, b) => a.startMs - b.startMs)
      .map((cue) => ({ cue, status: 'pending' as Status, attempts: 0 }));
    this.#entries = new Map(this.#order.map((e) => [e.cue.id, e]));
    this.#opts.output.setCues({
      ...update,
      cues: update.cues.map((c) => this.#translated(c, '')),
    });
    this.#timer = setInterval(() => this.#pump(), this.#opts.intervalMs ?? 1_000);
    this.#pump();
  }

  /** Sin frases (otro vídeo, sin subtítulos). */
  clear(): void {
    this.#reset();
    this.#last = undefined;
  }

  dispose(): void {
    this.clear();
  }

  #translated(cue: Cue, text: string): Cue {
    return { ...cue, text, lang: this.#target ?? cue.lang, source: 'translated' };
  }

  #reset() {
    this.#generation++;
    this.#inflight?.abort();
    this.#inflight = undefined;
    for (const c of this.#live) c.abort();
    this.#live.clear();
    clearInterval(this.#timer);
    this.#timer = undefined;
    this.#entries = new Map();
    this.#order = [];
    this.#ctx = undefined;
  }

  /** Pide la traducción de lo que falte en la ventana [t − behind, t + window]. */
  #pump() {
    const ctx = this.#ctx;
    const target = this.#target;
    if (this.#inflight || !ctx || !target) return;
    const t = this.#opts.getTimeMs();
    const from = t - (this.#opts.behindMs ?? 2_000);
    const to = t + (this.#opts.windowMs ?? 60_000);
    const batch = this.#order
      .filter((e) => e.status === 'pending' && e.cue.endMs >= from && e.cue.startMs <= to)
      .slice(0, this.#opts.maxPerJob ?? 60);
    if (!batch.length) {
      if (this.#order.every((e) => e.status === 'done' || e.status === 'failed')) {
        clearInterval(this.#timer);
        this.#timer = undefined;
      }
      return;
    }
    for (const e of batch) {
      e.status = 'requested';
      e.attempts++;
    }
    const controller = new AbortController();
    this.#inflight = controller;
    const generation = this.#generation;
    const req: TranslateRequest = {
      op: 'translate',
      videoId: ctx.videoId,
      trackId: ctx.trackId,
      from: ctx.from,
      to: target,
      cues: batch.map((e) => ({ id: e.cue.id, text: e.cue.text })),
    };
    this.#opts
      .translate(
        req,
        (chunk) => generation === this.#generation && this.#onChunk(chunk),
        controller.signal,
      )
      .catch((error: unknown) => {
        if (!controller.signal.aborted) this.#opts.logger?.warn(PREFIX, 'trabajo cortado', error);
      })
      .finally(() => {
        if (generation !== this.#generation) return;
        if (this.#inflight === controller) this.#inflight = undefined;
        // Lo que quedó sin respuesta se vuelve a pedir (o se da por perdido tras varios intentos).
        const max = this.#opts.maxAttempts ?? 3;
        for (const e of batch) {
          if (e.status === 'requested') e.status = e.attempts >= max ? 'failed' : 'pending';
        }
        this.#pump();
      });
  }

  #onChunk(chunk: TranslateChunk) {
    switch (chunk.kind) {
      case 'translations': {
        const patched: Cue[] = [];
        for (const { id, text } of chunk.translations) {
          const e = this.#entries.get(id);
          if (!e || e.status === 'done') continue;
          e.status = 'done';
          patched.push(this.#translated(e.cue, text));
        }
        if (patched.length) this.#opts.output.patchCues(patched);
        this.#opts.logger?.debug(
          PREFIX,
          `${chunk.translations.length} frases ${chunk.cached ? 'desde la caché' : 'traducidas'}`,
        );
        break;
      }
      case 'failed': {
        for (const id of chunk.ids) {
          const e = this.#entries.get(id);
          if (e) e.status = 'failed'; // sin texto: el planificador la salta
        }
        this.#opts.logger?.warn(PREFIX, `${chunk.ids.length} frases sin traducir:`, chunk.reason);
        const nothingTranslated = this.#order.every((e) => e.status !== 'done');
        if (nothingTranslated) this.#reportUnavailable();
        break;
      }
      case 'unsupported': {
        // Ningún proveedor traduce este par: se leen las frases originales.
        this.#opts.logger?.warn(PREFIX, `no se puede traducir ${chunk.from} → ${chunk.to}`);
        this.#reportUnavailable();
        const last = this.#last;
        this.#reset();
        if (last) this.#opts.output.setCues(last);
        break;
      }
      default:
        break;
    }
  }

  #reportUnavailable(info?: { videoId: string; from: string; to: string }) {
    const ctx = this.#ctx;
    const target = this.#target;
    const resolved =
      info ?? (ctx && target ? { videoId: ctx.videoId, from: ctx.from, to: target } : undefined);
    if (resolved) this.#opts.onUnavailable?.(resolved);
  }

  #translateLive(update: CuesUpdate, target: string, from: string) {
    const controller = new AbortController();
    this.#live.add(controller);
    const generation = this.#generation;
    const done = new Set<string>();
    const byId = new Map(update.cues.map((c) => [c.id, c]));
    const emit = (cues: Cue[]) => {
      if (generation !== this.#generation || !cues.length) return;
      this.#opts.output.setCues({ ...update, append: true, cues });
    };
    const req: TranslateRequest = {
      op: 'translate',
      videoId: update.videoId,
      trackId: update.trackId ?? 'live',
      from,
      to: target,
      cues: update.cues.map((c) => ({ id: c.id, text: c.text })),
    };
    this.#opts
      .translate(
        req,
        (chunk) => {
          if (chunk.kind === 'translations') {
            const cues: Cue[] = [];
            for (const { id, text } of chunk.translations) {
              const cue = byId.get(id);
              if (cue && !done.has(id)) {
                done.add(id);
                cues.push(this.#translated(cue, text));
              }
            }
            emit(cues);
          } else if (chunk.kind === 'unsupported') {
            this.#reportUnavailable({ videoId: update.videoId, from, to: target });
            emit(update.cues.filter((c) => !done.has(c.id)));
          }
        },
        controller.signal,
      )
      .catch((error: unknown) => {
        if (!controller.signal.aborted) this.#opts.logger?.warn(PREFIX, 'lote en vivo', error);
      })
      .finally(() => this.#live.delete(controller));
  }
}
