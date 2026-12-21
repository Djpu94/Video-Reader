import type { Cue, SubtitleProvider, SubtitleSourceId, SubtitlesState, Track } from '../contracts';
import { isAbortError, withTimeout } from '../util/async';
import { UNKNOWN_LANG } from './language';
import { chooseTrack, youtubeTranslation } from './tracks';

type Logger = Pick<Console, 'info' | 'warn' | 'debug'>;

export interface OrchestratorOptions {
  /** Se prueban por prioridad descendente. */
  providers: SubtitleProvider[];
  onState?: (state: SubtitlesState) => void;
  /** Frases listas: lista completa (`append: false`) o lote nuevo en modo live. */
  onCues?: (event: CuesEvent) => void;
  /** Tiempo máximo por paso (isAvailable, listTracks, load) de cada proveedor. */
  timeoutMs?: number;
  /** Idioma de la persona: se prefiere una pista en él (cambia con `setPreferredLang`). */
  preferredLang?: string;
  /** Espera previa a que la página esté lista (p. ej. el reproductor). Si falla, se sigue igual. */
  waitUntilReady?: (videoId: string, signal: AbortSignal) => Promise<unknown>;
  /** Detección de idioma para pistas sin metadatos (LanguageDetector). */
  detectLanguage?: (text: string) => Promise<string | undefined>;
  logger?: Logger;
}

export interface CuesEvent {
  videoId: string;
  mode: 'complete' | 'live';
  append: boolean;
  cues: Cue[];
  /** Pista de la que salen (opcional, prompt 5: clave de la caché de traducciones). */
  trackId?: string;
}

interface CacheEntry {
  cues: Cue[];
  track: Track;
  source: SubtitleSourceId;
  tracks: Track[];
}

const PREFIX = '[Lee YouTube subtítulos]';
/** Texto mínimo antes de intentar detectar el idioma de cues en vivo. */
const LIVE_DETECT_MIN_CHARS = 60;

/**
 * Prueba los proveedores en orden y pasa al siguiente si fallan, agotan el tiempo o devuelven
 * cero frases. Emite `subtitles:state` en cada cambio. Cachea por sesión en memoria
 * (vídeo + pista); la caché persistente llega en el prompt 5.
 */
export class SubtitleOrchestrator {
  #state: SubtitlesState = { status: 'loading' };
  #cues: Cue[] = [];
  #tracks: Track[] = [];
  #videoId: string | null = null;
  #run: AbortController | undefined;
  #stopLive: (() => void) | undefined;
  #preferredLang: string | undefined;
  /** Traducción automática de YouTube pedida para este vídeo (prompt 11). */
  #youtubeLang: { videoId: string; lang: string } | undefined;
  readonly #cache = new Map<string, CacheEntry>();
  readonly #opts: Required<Pick<OrchestratorOptions, 'timeoutMs'>> & OrchestratorOptions;
  readonly #log: Logger;

  constructor(opts: OrchestratorOptions) {
    this.#opts = { timeoutMs: 10_000, ...opts };
    this.#log = opts.logger ?? console;
    this.#preferredLang = opts.preferredLang;
  }

  /** Idioma preferido para las próximas cargas (no recarga). */
  setPreferredLang(lang: string | undefined): void {
    this.#preferredLang = lang;
  }

  /** Lectura apagada (prompt 11): no se busca nada y se informa con el estado `off`. */
  idle(videoId: string | null): SubtitlesState {
    this.#reset();
    this.#videoId = videoId;
    return this.#emit({ status: 'off', ...(videoId ? { videoId } : {}) });
  }

  /**
   * La traducción local no puede con el idioma: se vuelve a cargar la pista con la traducción
   * automática de YouTube a `lang` (si la pista lo permite).
   */
  translateWithYoutube(videoId: string, lang: string): Promise<SubtitlesState> {
    if (videoId !== this.#videoId) return Promise.resolve(this.#state);
    const current = this.#youtubeLang;
    if (current?.videoId === videoId && current.lang === lang) {
      return Promise.resolve(this.#state);
    }
    this.#youtubeLang = { videoId, lang };
    return this.load(
      videoId,
      this.#state.track?.translatedFrom ? undefined : this.#state.track?.id,
    );
  }

  get state(): SubtitlesState {
    return this.#state;
  }
  get cues(): readonly Cue[] {
    return this.#cues;
  }
  get videoId(): string | null {
    return this.#videoId;
  }
  /** Pistas disponibles según el proveedor usado. */
  listTracks(): Track[] {
    return [...this.#tracks];
  }

  /** Reinicia el estado y carga los subtítulos de `videoId` (null = no hay vídeo). */
  async load(videoId: string | null, trackId?: string): Promise<SubtitlesState> {
    this.#reset();
    this.#videoId = videoId;
    if (this.#youtubeLang?.videoId !== videoId) this.#youtubeLang = undefined;
    const run = new AbortController();
    this.#run = run;

    if (!videoId) return this.#emit({ status: 'no-subtitles' });
    this.#emit({ status: 'loading', videoId });

    try {
      await this.#opts.waitUntilReady?.(videoId, run.signal);
    } catch (error) {
      if (run.signal.aborted) return this.#state;
      this.#log.debug(PREFIX, 'la página no estuvo lista a tiempo', error);
    }

    let sawTracks = false;
    const providers = [...this.#opts.providers].sort((a, b) => b.priority - a.priority);
    for (const provider of providers) {
      if (run.signal.aborted) return this.#state;
      const attempt = new AbortController();
      const abort = () => attempt.abort();
      run.signal.addEventListener('abort', abort, { once: true });
      const step = <T>(p: Promise<T>) => withTimeout(p, this.#opts.timeoutMs, run.signal);
      try {
        if (!(await step(provider.isAvailable({ videoId, ...this.#pref() })))) {
          this.#log.debug(PREFIX, `${provider.id}: no disponible`);
          continue;
        }
        const tracks = await step(provider.listTracks(videoId));
        if (!tracks.length) {
          this.#log.debug(PREFIX, `${provider.id}: sin pistas`);
          continue;
        }
        sawTracks = true;
        const chosen =
          (trackId ? tracks.find((t) => t.id === trackId) : undefined) ??
          chooseTrack(tracks, this.#preferredLang);
        if (!chosen) continue;
        const track = this.#withYoutubeTranslation(videoId, chosen);

        const cached = this.#cache.get(cacheKey(videoId, track.id));
        if (cached) return this.#ready(cached, 'complete');

        const source = await step(provider.load(videoId, track, attempt.signal));
        if (run.signal.aborted) return this.#state;
        const id = provider.id as SubtitleSourceId;

        if (source.mode === 'live') {
          this.#tracks = tracks;
          this.#startLive(source.subscribe.bind(source), videoId, track, id, run.signal);
          return this.#state;
        }
        if (!source.cues.length) {
          this.#log.warn(PREFIX, `${provider.id}: respuesta vacía, se prueba el siguiente`);
          continue;
        }
        const resolved = await this.#resolveLang(source.cues, track);
        if (run.signal.aborted) return this.#state;
        const entry: CacheEntry = { ...resolved, source: id, tracks };
        this.#cache.set(cacheKey(videoId, track.id), entry);
        return this.#ready(entry, 'complete');
      } catch (error) {
        if (run.signal.aborted) return this.#state;
        if (!isAbortError(error)) {
          this.#log.warn(PREFIX, `${provider.id} falló, se prueba el siguiente:`, error);
        }
      } finally {
        attempt.abort(); // el proveedor deja de esperar y restaura lo que tocó
        run.signal.removeEventListener('abort', abort);
      }
    }
    if (run.signal.aborted) return this.#state;
    return this.#emit({ status: sawTracks ? 'capture-failed' : 'no-subtitles', videoId });
  }

  /** Cambia de pista: reinicia y vuelve a cargar el vídeo actual. */
  selectTrack(trackId: string): Promise<SubtitlesState> {
    return this.load(this.#videoId, trackId);
  }

  /** Vuelve a cargar (sin caché para la pista actual). */
  reload(): Promise<SubtitlesState> {
    const { videoId, track } = this.#state;
    if (videoId && track) this.#cache.delete(cacheKey(videoId, track.id));
    return this.load(this.#videoId, track?.id);
  }

  dispose(): void {
    this.#reset();
  }

  #pref() {
    return this.#preferredLang ? { preferredLang: this.#preferredLang } : {};
  }

  #withYoutubeTranslation(videoId: string, track: Track): Track {
    const wanted = this.#youtubeLang;
    if (wanted?.videoId !== videoId) return track;
    return youtubeTranslation(track, wanted.lang) ?? track;
  }

  #reset() {
    this.#run?.abort();
    this.#run = undefined;
    this.#stopLive?.();
    this.#stopLive = undefined;
    this.#cues = [];
    this.#tracks = [];
  }

  #emit(state: SubtitlesState): SubtitlesState {
    this.#state = state;
    try {
      this.#opts.onState?.(state);
    } catch (error) {
      this.#log.warn(PREFIX, 'onState falló', error);
    }
    return state;
  }

  /** Últimas frases como evento de lista completa (para quien se conecta tarde). */
  currentCues(): CuesEvent | undefined {
    const { status, videoId, mode, track } = this.#state;
    if (status !== 'ready' || !videoId || !mode) return undefined;
    return {
      videoId,
      mode,
      append: false,
      cues: [...this.#cues],
      ...(track ? { trackId: track.id } : {}),
    };
  }

  #emitCues(event: CuesEvent) {
    try {
      this.#opts.onCues?.(event);
    } catch (error) {
      this.#log.warn(PREFIX, 'onCues falló', error);
    }
  }

  #ready(entry: CacheEntry, mode: 'complete' | 'live'): SubtitlesState {
    this.#cues = entry.cues;
    this.#tracks = entry.tracks;
    const videoId = this.#videoId ?? undefined;
    if (videoId) {
      this.#emitCues({
        videoId,
        mode,
        append: false,
        cues: [...entry.cues],
        trackId: entry.track.id,
      });
    }
    this.#log.info(
      `Lee YouTube: ${entry.cues.length} frases · ${entry.track.lang} · ${entry.track.kind} · fuente: ${entry.source}`,
    );
    return this.#emit({
      status: 'ready',
      ...(videoId ? { videoId } : {}),
      track: entry.track,
      source: entry.source,
      cueCount: entry.cues.length,
      mode,
      tracks: entry.tracks,
    });
  }

  /** Idioma: primero el de la pista; si no hay, LanguageDetector sobre el texto. */
  async #resolveLang(cues: Cue[], track: Track): Promise<{ cues: Cue[]; track: Track }> {
    if (track.lang && track.lang !== UNKNOWN_LANG) return { cues, track };
    const text = cues.map((c) => c.text).join(' ');
    const lang = await this.#opts.detectLanguage?.(text);
    if (!lang) return { cues, track };
    return { cues: cues.map((c) => ({ ...c, lang })), track: { ...track, lang } };
  }

  #startLive(
    subscribe: (cb: (cues: Cue[]) => void) => () => void,
    videoId: string,
    initialTrack: Track,
    source: SubtitleSourceId,
    signal: AbortSignal,
  ) {
    let track = initialTrack;
    let detecting = false;
    const entry = (): CacheEntry => ({ cues: this.#cues, track, source, tracks: this.#tracks });

    const needsLang = () => !track.lang || track.lang === UNKNOWN_LANG;
    const maybeDetect = () => {
      if (!needsLang() || detecting || !this.#opts.detectLanguage) return;
      const text = this.#cues.map((c) => c.text).join(' ');
      if (text.length < LIVE_DETECT_MIN_CHARS) return;
      detecting = true;
      void this.#opts.detectLanguage(text).then((lang) => {
        if (signal.aborted) return;
        if (lang) {
          track = { ...track, lang };
          this.#cues = this.#cues.map((c) => ({ ...c, lang }));
          this.#ready(entry(), 'live');
        } else detecting = false; // reintenta con más texto
      });
    };

    this.#cues = [];
    this.#ready(entry(), 'live');
    const unsubscribe = subscribe((batch) => {
      if (signal.aborted || this.#videoId !== videoId) return;
      const lang = needsLang() ? undefined : track.lang;
      const added = lang ? batch.map((c) => ({ ...c, lang })) : batch;
      this.#cues = [...this.#cues, ...added];
      this.#emitCues({ videoId, mode: 'live', append: true, cues: added, trackId: track.id });
      this.#emit({ ...this.#state, cueCount: this.#cues.length });
      maybeDetect();
    });
    this.#stopLive = unsubscribe;
  }
}

function cacheKey(videoId: string, trackId: string) {
  return `${videoId}|${trackId}`;
}
