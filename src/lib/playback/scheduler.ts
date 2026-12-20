import type {
  Cue,
  CueSource,
  PlaybackState,
  SpeechProvider,
  SpeechRequest,
  WordRange,
} from '../contracts';
import type { FitPolicy } from '../settings/schema';
import { lookupByLang } from '../speech/voices';
import { mapWordToSource } from '../speech/words';
import { isAbortError } from '../util/async';
import type { AdSignal, MediaLike } from './media';
import { VolumeController } from './volume';

/** Hook del pipeline de texto antes de hablar. Devolver '' hace que la frase no se lea. */
export type TransformText = (cue: Cue) => string;

/** Por ahora no hace nada; los filtros llegan en el prompt 8. */
const identityTransform: TransformText = (cue) => cue.text;

export interface SchedulerSettings {
  /** Multiplicador de velocidad de la voz elegido por el usuario. */
  speed: number;
  pitch: number;
  volume: number;
  fitPolicy: FitPolicy;
  /** Desplazamiento de los subtítulos (positivo = más tarde). */
  offsetMs: number;
  /** Cuánto antes del cue se empieza a hablar (compensa la latencia de la voz). */
  leadMs: number;
  ducking: boolean;
  dubbing: boolean;
  voiceByLang: Record<string, string>;
  favoriteVoiceByLang: Record<string, string>;
}

/** Un SpeechProvider que además sabe qué voz usaría (para estimar con su calibración). */
export type SchedulerSpeech = SpeechProvider & {
  resolveVoiceId?(lang: string, preferredId?: string): string | undefined;
};

/** Lo que pasa con cada locución (depuración, tests y la palabra que suena en el panel). */
export type SpeechEvent =
  | { type: 'start' | 'end' | 'cancel' | 'skip'; cue: Cue; rate?: number; voiceId?: string }
  | { type: 'word'; cue: Cue; word: WordRange };

export interface SchedulerOptions {
  speech: SchedulerSpeech;
  media: MediaLike;
  ads?: AdSignal;
  settings: SchedulerSettings;
  transformText?: TransformText;
  onState?: (state: PlaybackState) => void;
  /** Al empezar/terminar cada locución y en cada palabra (si la voz lo sabe). */
  onSpeech?: (event: SpeechEvent) => void;
  requestFrame?: (cb: () => void) => number;
  cancelFrame?: (id: number) => void;
  videoId?: string;
  logger?: Pick<Console, 'warn' | 'debug'>;
  /**
   * Frase aún sin texto definitivo (p. ej. traducción en camino, prompt 5). Al llegar su momento
   * se espera dentro de su ventana; si la ventana acaba sin texto, se salta.
   */
  isPending?: (cue: Cue) => boolean;
}

/** Tope de la política `speedup`: 1,5× la velocidad del usuario. */
export const MAX_SPEEDUP = 1.5;
/** Tras un seek, una frase cuyo inicio quedó hasta aquí por detrás aún se lee. */
export const SEEK_TOLERANCE_MS = 300;
/** Pausa entre frases sin subir el volumen (evita bombeo entre frases seguidas). */
export const UNDUCK_DELAY_MS = 250;
const PREPARE_AHEAD_MS = 2_000;
/** Síntesis adelantada (voces neuronales): cuántas frases y hasta qué distancia en el vídeo. */
export const PREFETCH_COUNT = 3;
export const PREFETCH_HORIZON_MS = 30_000;
const MIN_LIVE_WINDOW_MS = 1_500;

const SPEECH_KEYS = ['speed', 'pitch', 'volume'] as const;

/** ¿El cambio de settings se oye en la frase en curso? */
export function affectsSpeech(a: SchedulerSettings, b: SchedulerSettings): boolean {
  return (
    SPEECH_KEYS.some((k) => a[k] !== b[k]) ||
    !sameMap(a.voiceByLang, b.voiceByLang) ||
    !sameMap(a.favoriteVoiceByLang, b.favoriteVoiceByLang)
  );
}

function sameMap(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

interface Prepared {
  index: number;
  text: string;
  voiceId: string | undefined;
}

interface Speaking {
  index: number;
  cue: Cue;
  controller: AbortController;
  slotEndMs: number;
}

/**
 * Motor de sincronización: lee cada frase cuando el vídeo llega a ella. Combina
 * requestAnimationFrame (precisión) con `timeupdate` (sigue funcionando con la pestaña oculta).
 * Acepta cualquier SpeechProvider y cualquier CueSource.
 */
export class Scheduler {
  readonly #opts: SchedulerOptions;
  readonly #media: MediaLike;
  readonly #volume: VolumeController;
  #settings: SchedulerSettings;
  #cues: Cue[] = [];
  #live = false;
  #hasSource = false;
  #next = 0;
  #speaking: Speaking | undefined;
  #prepared: Prepared | undefined;
  /** Peticiones ya adelantadas al proveedor (texto, voz y velocidad). */
  readonly #prefetched = new Set<string>();
  #pausedByUs = false;
  #unduckTimer: ReturnType<typeof setTimeout> | undefined;
  #frame: number | undefined;
  #disposed = false;
  #state: PlaybackState = { status: 'idle', currentCueId: null };
  #stopLive: (() => void) | undefined;
  #stopAds: (() => void) | undefined;
  readonly #warnedLangs = new Set<string>();
  readonly #listeners: [string, () => void][];

  constructor(opts: SchedulerOptions) {
    this.#opts = opts;
    this.#media = opts.media;
    this.#settings = opts.settings;
    this.#volume = new VolumeController(opts.media, {
      ducking: opts.settings.ducking,
      dubbing: opts.settings.dubbing,
    });
    this.#listeners = [
      ['play', () => this.#tick()],
      ['playing', () => this.#tick()],
      ['pause', () => this.#onPause()],
      ['seeking', () => this.#onSeeking()],
      ['seeked', () => this.#onSeeked()],
      ['ratechange', () => this.#tick()],
      ['timeupdate', () => this.#tick()],
      ['ended', () => this.#cancel('cancel')],
    ];
    for (const [type, fn] of this.#listeners) this.#media.addEventListener(type, fn);
    this.#stopAds = opts.ads?.subscribe((showing) => this.#onAd(showing));
    this.#loop();
    this.#updateState();
  }

  get state(): PlaybackState {
    return this.#state;
  }

  /** Frases cargadas (en modo live, con los tiempos reajustados a su llegada). */
  get cues(): readonly Cue[] {
    return this.#cues;
  }

  /** Cambia la fuente de frases (otro vídeo, otra pista). null = sin frases. */
  setSource(source: CueSource | null, videoId?: string): void {
    this.#cancel('cancel');
    this.#stopLive?.();
    this.#stopLive = undefined;
    this.#cues = [];
    this.#prepared = undefined;
    this.#live = source?.mode === 'live';
    this.#hasSource = source !== null;
    if (videoId !== undefined) this.#opts.videoId = videoId;
    if (source?.mode === 'complete') {
      this.#cues = [...source.cues].sort((a, b) => a.startMs - b.startMs);
    } else if (source?.mode === 'live') {
      this.#stopLive = source.subscribe((batch) => this.#onLiveCues(batch));
    }
    this.#reposition();
    this.#updateState();
    this.#tick();
  }

  /**
   * Sustituye frases ya cargadas por otra versión con el mismo id (el texto traducido llega
   * después). Conserva los tiempos y la posición de lectura.
   */
  patchCues(updated: readonly Cue[]): void {
    if (!updated.length) return;
    const byId = new Map(updated.map((c) => [c.id, c]));
    this.#cues = this.#cues.map((c) => {
      const next = byId.get(c.id);
      return next ? { ...next, startMs: c.startMs, endMs: c.endMs } : c;
    });
    const prepared = this.#prepared && this.#cues[this.#prepared.index];
    if (prepared && byId.has(prepared.id)) this.#prepared = undefined;
    this.#tick();
  }

  /**
   * Aplica settings nuevos. Si cambia algo que se oye (velocidad, tono, volumen o voz) mientras
   * suena una frase, esa frase se corta y se vuelve a decir con los valores nuevos: el cambio se
   * oye al momento, no a partir de la frase siguiente.
   */
  updateSettings(settings: SchedulerSettings): void {
    const prev = this.#settings;
    this.#settings = settings;
    this.#prepared = undefined;
    this.#volume.setOptions({ ducking: settings.ducking, dubbing: settings.dubbing });
    if (this.#speaking && affectsSpeech(prev, settings)) {
      const interrupted = this.#cancel('cancel');
      if (interrupted && !this.#blocked()) {
        void this.#speak(interrupted.index, this.#now());
        return;
      }
      if (interrupted) this.#next = Math.min(this.#next, interrupted.index);
    }
    this.#tick();
  }

  /** Para todo y devuelve el volumen original del vídeo. */
  dispose(): void {
    if (this.#disposed) return;
    this.#cancel('cancel');
    this.#disposed = true;
    if (this.#pausedByUs) {
      this.#pausedByUs = false;
      void this.#media.play();
    }
    for (const [type, fn] of this.#listeners) this.#media.removeEventListener(type, fn);
    this.#stopAds?.();
    this.#stopLive?.();
    if (this.#frame !== undefined) this.#opts.cancelFrame?.(this.#frame);
    clearTimeout(this.#unduckTimer);
    this.#volume.restore();
    this.#emit({ status: 'idle', currentCueId: null });
  }

  /* --------------------------------- tiempos --------------------------------- */

  #now(): number {
    return this.#media.currentTime * 1000;
  }

  #trigger(cue: Cue): number {
    return cue.startMs + this.#settings.offsetMs - this.#settings.leadMs;
  }

  /** Fin de la ventana de una frase: hasta que empieza la siguiente (o su propio final). */
  #slotEnd(index: number): number {
    const cue = this.#cues[index];
    if (!cue) return Number.POSITIVE_INFINITY;
    const next = this.#cues[index + 1];
    const end = next ? Math.max(cue.endMs, next.startMs) : cue.endMs;
    return end + this.#settings.offsetMs;
  }

  #reposition() {
    this.#prepared = undefined;
    if (this.#live) {
      this.#next = this.#cues.length; // en vivo no se recupera lo ya pasado
      return;
    }
    const t = this.#now();
    const i = this.#cues.findIndex((c) => this.#trigger(c) >= t - SEEK_TOLERANCE_MS);
    this.#next = i === -1 ? this.#cues.length : i;
  }

  /* --------------------------------- bucle ---------------------------------- */

  #loop = () => {
    if (this.#disposed || !this.#opts.requestFrame) return;
    this.#tick();
    this.#frame = this.#opts.requestFrame(this.#loop);
  };

  #blocked(): boolean {
    return (
      this.#disposed ||
      (this.#opts.ads?.isShowing() ?? false) ||
      this.#media.seeking ||
      this.#media.ended ||
      (this.#media.paused && !this.#pausedByUs)
    );
  }

  #tick = () => {
    this.#updateState();
    this.#prefetchAhead();
    if (this.#blocked()) return;
    const t = this.#now();

    if (this.#speaking) {
      // Política "pause": si la frase se pasa de su ventana, el vídeo espera a la voz.
      if (
        this.#settings.fitPolicy === 'pause' &&
        !this.#pausedByUs &&
        !this.#media.paused &&
        t >= this.#speaking.slotEndMs
      ) {
        this.#pausedByUs = true;
        this.#media.pause();
      }
      return;
    }

    while (this.#next < this.#cues.length && t >= this.#slotEnd(this.#next)) this.#next++;
    const cue = this.#cues[this.#next];
    if (!cue) return;
    const trigger = this.#trigger(cue);
    const pending = this.#opts.isPending?.(cue) ?? false;
    if (t >= trigger) {
      if (pending) return; // espera al texto dentro de su ventana (el while de arriba la salta)
      const index = this.#next++;
      void this.#speak(index, t);
    } else if (trigger - t <= PREPARE_AHEAD_MS && !pending) {
      this.#prepared = this.#prepare(this.#next); // la siguiente frase queda lista de antemano
    }
  };

  /**
   * Síntesis adelantada de las próximas frases. También con el vídeo en pausa: así la primera
   * frase ya está lista cuando la persona pulsa play.
   */
  #prefetchAhead() {
    if (!this.#opts.speech.prefetch || this.#disposed || this.#media.ended) return;
    if (this.#opts.ads?.isShowing()) return;
    const t = this.#now();
    const last = Math.min(this.#cues.length, this.#next + PREFETCH_COUNT);
    for (let index = this.#next; index < last; index++) {
      const cue = this.#cues[index] as Cue;
      if (this.#trigger(cue) - t > PREFETCH_HORIZON_MS) break;
      if (this.#opts.isPending?.(cue)) continue;
      const request = this.#request(index, this.#baseRate());
      if (!request) continue;
      const key = `${request.voiceId ?? ''}|${request.rate}|${request.text}`;
      if (this.#prefetched.has(key)) continue;
      if (this.#prefetched.size > 500) this.#prefetched.clear();
      this.#prefetched.add(key);
      this.#opts.speech.prefetch(request);
    }
  }

  /** Velocidad de la voz sin ajuste: la elegida por la persona × la del vídeo. */
  #baseRate(): number {
    return this.#settings.speed * (this.#media.playbackRate || 1);
  }

  /** Lo que se pediría al proveedor para la frase `index` a `rate`; nada si no hay texto. */
  #request(index: number, rate: number): SpeechRequest | undefined {
    const { text, voiceId } = this.#prepare(index);
    if (!text) return undefined;
    const cue = this.#cues[index] as Cue;
    return {
      text,
      lang: cue.lang,
      ...(voiceId ? { voiceId } : {}),
      rate,
      pitch: this.#settings.pitch,
      volume: this.#settings.volume,
    };
  }

  #prepare(index: number): Prepared {
    if (this.#prepared?.index === index) return this.#prepared;
    return this.#utterance(index);
  }

  /** Texto y voz de una frase (sin guardar nada). */
  #utterance(index: number): Prepared {
    const cue = this.#cues[index] as Cue;
    const text = (this.#opts.transformText ?? identityTransform)(cue).trim();
    // La voz elegida para el idioma manda; la favorita es la alternativa.
    const preferred =
      lookupByLang(this.#settings.voiceByLang, cue.lang) ??
      lookupByLang(this.#settings.favoriteVoiceByLang, cue.lang);
    const voiceId = this.#opts.speech.resolveVoiceId?.(cue.lang, preferred) ?? preferred;
    return { index, text, voiceId };
  }

  async #speak(index: number, t: number): Promise<void> {
    const cue = this.#cues[index] as Cue;
    const baseRate = this.#baseRate();
    const request = this.#request(index, baseRate);
    this.#prepared = undefined;
    if (!request) return this.#tick();

    const s = this.#settings;
    const videoRate = this.#media.playbackRate || 1;
    const slotEndMs = this.#slotEnd(index);
    const availableMs = (slotEndMs - t) / videoRate;
    // La duración real (voz neuronal ya sintetizada) manda sobre la estimación.
    const estimateMs =
      this.#opts.speech.measuredDurationMs?.(request) ??
      this.#opts.speech.estimateDurationMs(request.text, baseRate, request.voiceId);
    let rate = baseRate;
    if (estimateMs > availableMs) {
      if (s.fitPolicy === 'skip') {
        this.#opts.onSpeech?.({ type: 'skip', cue });
        return this.#tick();
      }
      if (s.fitPolicy === 'speedup') {
        rate = Math.min(baseRate * MAX_SPEEDUP, (baseRate * estimateMs) / Math.max(availableMs, 1));
      }
    }

    const controller = new AbortController();
    this.#speaking = { index, cue, controller, slotEndMs };
    clearTimeout(this.#unduckTimer);
    this.#volume.setSpeaking(true);
    this.#opts.onSpeech?.({
      type: 'start',
      cue,
      rate,
      ...(request.voiceId ? { voiceId: request.voiceId } : {}),
    });
    this.#updateState();
    try {
      const onWord = (word: WordRange) => {
        if (this.#speaking?.controller !== controller) return;
        // El panel resalta sobre el texto de la frase, no sobre lo que se dice.
        const shown = mapWordToSource(request.text, cue.text, word);
        if (shown) this.#opts.onSpeech?.({ type: 'word', cue, word: shown });
      };
      await this.#opts.speech.speak({ ...request, rate }, controller.signal, { onWord });
      if (this.#speaking?.controller === controller) this.#opts.onSpeech?.({ type: 'end', cue });
    } catch (error) {
      if (!isAbortError(error) && !this.#warnedLangs.has(cue.lang)) {
        this.#warnedLangs.add(cue.lang);
        this.#opts.logger?.warn('[Lee YouTube voz] no se pudo leer:', error);
      }
    } finally {
      if (this.#speaking?.controller === controller) {
        this.#speaking = undefined;
        this.#afterSpeech();
      }
    }
  }

  #afterSpeech() {
    if (this.#pausedByUs) {
      this.#pausedByUs = false;
      void this.#media.play();
    }
    clearTimeout(this.#unduckTimer);
    this.#unduckTimer = setTimeout(() => {
      if (!this.#speaking) this.#volume.setSpeaking(false);
    }, UNDUCK_DELAY_MS);
    this.#updateState();
    this.#tick();
  }

  /** Corta la frase en curso (si la hay) y sube el volumen al momento. */
  #cancel(type: 'cancel'): Speaking | undefined {
    const current = this.#speaking;
    if (current) {
      this.#speaking = undefined;
      current.controller.abort();
      this.#opts.speech.cancel();
      this.#opts.onSpeech?.({ type, cue: current.cue });
    }
    clearTimeout(this.#unduckTimer);
    if (!this.#disposed) this.#volume.setSpeaking(false);
    this.#updateState();
    return current;
  }

  /* -------------------------------- eventos --------------------------------- */

  #onPause() {
    if (this.#pausedByUs) return this.#updateState(); // pausa nuestra (política "pause")
    const interrupted = this.#cancel('cancel');
    // Al reanudar, la frase cortada se repite si aún está en su ventana.
    if (interrupted) this.#next = Math.min(this.#next, interrupted.index);
  }

  #onSeeking() {
    this.#pausedByUs = false;
    this.#cancel('cancel');
  }

  #onSeeked() {
    this.#reposition();
    this.#tick();
  }

  #onAd(showing: boolean) {
    if (showing) {
      if (this.#pausedByUs) this.#pausedByUs = false;
      this.#cancel('cancel');
    } else {
      this.#reposition(); // al volver del anuncio el tiempo vuelve a ser el del vídeo
      this.#tick();
    }
  }

  #onLiveCues(batch: Cue[]) {
    const t = this.#now();
    const { offsetMs, leadMs } = this.#settings;
    // En vivo cada frase llega cuando ya pasó en pantalla: se lee al llegar, con su duración.
    for (const cue of batch) {
      const duration = Math.max(MIN_LIVE_WINDOW_MS, cue.endMs - cue.startMs);
      const startMs = Math.max(0, Math.round(t - offsetMs + leadMs));
      this.#cues.push({ ...cue, startMs, endMs: startMs + duration });
    }
    this.#tick();
  }

  /* --------------------------------- estado --------------------------------- */

  #updateState() {
    if (this.#disposed) return;
    const ad = this.#opts.ads?.isShowing() ?? false;
    let status: PlaybackState['status'];
    if (!this.#hasSource) status = 'idle';
    else if (ad) status = 'ad';
    else if (this.#media.ended) status = 'idle';
    else if (this.#media.paused && !this.#pausedByUs) status = 'paused';
    else status = 'reading';
    this.#emit({
      status,
      currentCueId: this.#speaking?.cue.id ?? null,
      ...(this.#opts.videoId ? { videoId: this.#opts.videoId } : {}),
      ...(this.#speaking ? { currentText: this.#speaking.cue.text } : {}),
    });
  }

  #emit(state: PlaybackState) {
    const prev = this.#state;
    if (
      prev.status === state.status &&
      prev.currentCueId === state.currentCueId &&
      prev.videoId === state.videoId
    ) {
      return;
    }
    this.#state = state;
    this.#opts.onState?.(state);
  }
}
