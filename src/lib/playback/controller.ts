import type { Cue, CueSource, PlaybackState } from '../contracts';
import type { Settings } from '../settings/schema';
import { pollUntil } from '../util/async';
import type { AdSignal, MediaLike } from './media';
import {
  Scheduler,
  type SchedulerOptions,
  type SchedulerSpeech,
  type TransformText,
} from './scheduler';

export interface CuesUpdate {
  videoId: string;
  mode: 'complete' | 'live';
  append: boolean;
  cues: Cue[];
  trackId?: string | undefined;
}

export interface PlaybackControllerOptions {
  speech: SchedulerSpeech;
  findMedia: () => MediaLike | null;
  ads?: AdSignal;
  onState?: (state: PlaybackState) => void;
  onSpeech?: SchedulerOptions['onSpeech'];
  requestFrame?: (cb: () => void) => number;
  cancelFrame?: (id: number) => void;
  mediaTimeoutMs?: number;
  logger?: Pick<Console, 'warn' | 'debug'>;
  isPending?: SchedulerOptions['isPending'];
  /** Lo que se dice de cada frase (filtros y diccionario); se puede cambiar en marcha. */
  transformText?: TransformText;
}

/** Fuente live alimentada desde fuera (lotes que llegan por el puente). */
class LiveFeed {
  readonly #listeners = new Set<(cues: Cue[]) => void>();
  readonly source: CueSource = {
    mode: 'live',
    subscribe: (cb) => {
      this.#listeners.add(cb);
      return () => this.#listeners.delete(cb);
    },
  };
  push(cues: Cue[]) {
    if (cues.length) for (const l of this.#listeners) l(cues);
  }
}

/**
 * Une el interruptor (settings.enabled), las frases del vídeo y el <video>: crea el Scheduler
 * cuando hace falta y lo destruye al apagar (lo que restaura el volumen original).
 */
export class PlaybackController {
  readonly #opts: PlaybackControllerOptions;
  #settings: Settings | undefined;
  #source: CueSource | null = null;
  #videoId: string | undefined;
  #live: LiveFeed | undefined;
  #scheduler: Scheduler | undefined;
  #media: MediaLike | undefined;
  #pending: Promise<void> | undefined;
  #state: PlaybackState = { status: 'idle', currentCueId: null };
  #transform: TransformText;

  constructor(opts: PlaybackControllerOptions) {
    this.#opts = opts;
    this.#transform = opts.transformText ?? ((cue) => cue.text);
  }

  /** Cambia los filtros y el diccionario: se notan desde la próxima frase. */
  setTransformText(transform: TransformText): void {
    this.#transform = transform;
  }

  get state(): PlaybackState {
    return this.#state;
  }

  get scheduler(): Scheduler | undefined {
    return this.#scheduler;
  }

  setSettings(settings: Settings): void {
    this.#settings = settings;
    if (!settings.enabled) {
      this.#stop();
      return;
    }
    this.#scheduler?.updateSettings(settings);
    void this.#ensure();
  }

  /** Frases nuevas desde el MAIN world. */
  setCues(update: CuesUpdate): void {
    if (update.append) {
      if (update.videoId === this.#videoId) this.#live?.push(update.cues);
      return;
    }
    this.#videoId = update.videoId;
    if (update.mode === 'live') {
      this.#live = new LiveFeed();
      this.#source = this.#live.source;
      const initial = update.cues;
      queueMicrotask(() => this.#live?.push(initial));
    } else {
      this.#live = undefined;
      this.#source = { mode: 'complete', cues: update.cues };
    }
    this.#scheduler?.setSource(this.#source, this.#videoId);
    void this.#ensure();
  }

  /** Nueva versión de frases ya entregadas (mismo id): p. ej. su traducción. */
  patchCues(cues: Cue[]): void {
    if (this.#source?.mode === 'complete') {
      const byId = new Map(cues.map((c) => [c.id, c]));
      this.#source = {
        mode: 'complete',
        cues: this.#source.cues.map((c) => byId.get(c.id) ?? c),
      };
    }
    this.#scheduler?.patchCues(cues);
  }

  /** Sin frases (cargando otro vídeo, sin subtítulos...). */
  clearCues(videoId?: string): void {
    this.#source = null;
    this.#live = undefined;
    this.#videoId = videoId;
    this.#scheduler?.setSource(null, videoId);
  }

  dispose(): void {
    this.#stop();
  }

  async #ensure(): Promise<void> {
    if (!this.#settings?.enabled || !this.#source) return;
    if (this.#scheduler && this.#media && isConnected(this.#media)) return;
    this.#pending ??= (async () => {
      try {
        const media = await pollUntil(() => this.#opts.findMedia(), {
          timeoutMs: this.#opts.mediaTimeoutMs ?? 15_000,
        });
        if (!this.#settings?.enabled) return;
        this.#scheduler?.dispose();
        this.#media = media;
        const settings = this.#settings;
        this.#scheduler = new Scheduler({
          speech: this.#opts.speech,
          media,
          settings,
          ...(this.#opts.ads ? { ads: this.#opts.ads } : {}),
          ...(this.#opts.onSpeech ? { onSpeech: this.#opts.onSpeech } : {}),
          ...(this.#opts.requestFrame ? { requestFrame: this.#opts.requestFrame } : {}),
          ...(this.#opts.cancelFrame ? { cancelFrame: this.#opts.cancelFrame } : {}),
          ...(this.#videoId ? { videoId: this.#videoId } : {}),
          ...(this.#opts.logger ? { logger: this.#opts.logger } : {}),
          ...(this.#opts.isPending ? { isPending: this.#opts.isPending } : {}),
          transformText: (cue) => this.#transform(cue),
          onState: (state) => this.#emit(state),
        });
        this.#scheduler.setSource(this.#source, this.#videoId);
      } catch (error) {
        this.#opts.logger?.debug('[Lee YouTube voz] no se encontró el <video>', error);
      } finally {
        this.#pending = undefined;
      }
    })();
    return this.#pending;
  }

  #stop() {
    this.#scheduler?.dispose(); // cancela la voz y restaura el volumen exacto
    this.#scheduler = undefined;
    this.#media = undefined;
    this.#emit({
      status: 'idle',
      currentCueId: null,
      ...(this.#videoId ? { videoId: this.#videoId } : {}),
    });
  }

  #emit(state: PlaybackState) {
    this.#state = state;
    this.#opts.onState?.(state);
  }
}

function isConnected(media: MediaLike): boolean {
  return (media as Partial<Node>).isConnected ?? true;
}
