import type { Track } from '../contracts';
import { playerResponseVideoId } from '../subtitles/tracks';
import { youtubeLangCode } from '../translation/langs';
import { pollUntil } from '../util/async';

/*
 * Acceso al reproductor de YouTube. Solo funciona en el MAIN world: los métodos del elemento
 * #movie_player (getPlayerResponse, setOption...) no existen vistos desde el isolated world.
 */

export interface YtPlayer extends HTMLElement {
  getPlayerResponse?(): unknown;
  getOption?(module: string, option: string): unknown;
  setOption?(module: string, option: string, value: unknown): void;
  getCurrentTime?(): number;
  getPlaybackQuality?(): string;
  getAvailableQualityLevels?(): string[];
  setPlaybackQualityRange?(min: string, max?: string): void;
}

export interface YtWindow {
  ytInitialPlayerResponse?: unknown;
  ytInitialData?: unknown;
  ytcfg?: { get?(key: string): unknown; data_?: Record<string, unknown> };
}

export const SELECTORS = {
  player: '#movie_player',
  ccButton: '.ytp-subtitles-button',
  captionWindow: '.ytp-caption-window-container',
  segment: '.ytp-caption-segment',
  line: '.caption-visual-line',
} as const;

const HIDE_STYLE_ID = 'lee-youtube-hide-captions';

export function getPlayer(doc: Document = document): YtPlayer | null {
  return doc.querySelector<YtPlayer>(SELECTORS.player);
}

/** Respuesta del reproductor para `videoId` (la del elemento o la inicial), si ya existe. */
export function getPlayerResponse(
  videoId: string,
  doc: Document = document,
  win: YtWindow = window as YtWindow,
): unknown {
  const candidates = [
    safe(() => getPlayer(doc)?.getPlayerResponse?.()),
    win.ytInitialPlayerResponse,
  ];
  return candidates.find((pr) => playerResponseVideoId(pr) === videoId);
}

export function waitForPlayerResponse(
  videoId: string,
  signal?: AbortSignal,
  timeoutMs = 10_000,
): Promise<unknown> {
  return pollUntil(() => getPlayerResponse(videoId), { timeoutMs, signal });
}

function safe<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch {
    return undefined;
  }
}

export function captionsButton(doc: Document = document): HTMLElement | null {
  return doc.querySelector<HTMLElement>(`${SELECTORS.player} ${SELECTORS.ccButton}`);
}

export function captionsOn(doc: Document = document): boolean {
  return captionsButton(doc)?.getAttribute('aria-pressed') === 'true';
}

/** Posición de reproducción en ms (API del reproductor o, si no, el <video>). */
export function currentTimeMs(doc: Document = document): number {
  const fromPlayer = safe(() => getPlayer(doc)?.getCurrentTime?.());
  const seconds =
    typeof fromPlayer === 'number' && Number.isFinite(fromPlayer)
      ? fromPlayer
      : (doc.querySelector<HTMLVideoElement>(`${SELECTORS.player} video`)?.currentTime ?? 0);
  return Math.max(0, Math.round(seconds * 1000));
}

interface PlayerCaptionTrack {
  languageCode?: string;
  kind?: string;
  /** Traducción automática de YouTube (prompt 11). */
  translationLanguage?: { languageCode?: string } | null;
}

function trackOption(track: Track): PlayerCaptionTrack {
  return {
    languageCode: track.translatedFrom ?? track.lang,
    ...(track.kind === 'auto' ? { kind: 'asr' } : {}),
    ...(track.translatedFrom
      ? { translationLanguage: { languageCode: youtubeLangCode(track.lang) } }
      : {}),
  };
}

function isTrackSelected(current: unknown, track: Track): boolean {
  const c = current as PlayerCaptionTrack | null | undefined;
  const translation = c?.translationLanguage?.languageCode;
  return (
    c?.languageCode === (track.translatedFrom ?? track.lang) &&
    (c.kind === 'asr') === (track.kind === 'auto') &&
    translation === (track.translatedFrom ? youtubeLangCode(track.lang) : undefined)
  );
}

/**
 * Enciende los subtítulos con el botón CC (si estaban apagados) y selecciona `track`. Con `hide`
 * los oculta visualmente (siguen en el DOM). Devuelve la función que deja todo como estaba.
 */
export function enableCaptions(
  track: Track | undefined,
  opts: { hide: boolean },
  doc: Document = document,
): () => void {
  const player = getPlayer(doc);
  const button = captionsButton(doc);
  const wasOn = captionsOn(doc);
  const previous = safe(() => player?.getOption?.('captions', 'track'));
  let style: HTMLStyleElement | undefined;

  if (opts.hide && !doc.getElementById(HIDE_STYLE_ID)) {
    style = doc.createElement('style');
    style.id = HIDE_STYLE_ID;
    style.textContent = `${SELECTORS.captionWindow}{visibility:hidden!important}`;
    (doc.head ?? doc.documentElement).append(style);
  }
  if (!wasOn) button?.click();
  if (track) {
    const current = safe(() => player?.getOption?.('captions', 'track'));
    if (!isTrackSelected(current, track)) {
      safe(() => player?.setOption?.('captions', 'track', trackOption(track)));
    }
  }

  let restored = false;
  return () => {
    if (restored) return;
    restored = true;
    if (!wasOn) {
      if (captionsOn(doc)) captionsButton(doc)?.click();
    } else if (previous && track && !isTrackSelected(previous, track)) {
      safe(() => player?.setOption?.('captions', 'track', previous));
    }
    style?.remove();
  };
}

/**
 * Modo solo audio (prompt 8): baja la calidad del vídeo al mínimo disponible. Devuelve la
 * función que vuelve a la calidad de antes (o a la automática si no se sabía).
 */
export function lowerVideoQuality(doc: Document = document): () => void {
  const player = getPlayer(doc);
  const previous = safe(() => player?.getPlaybackQuality?.());
  const levels = safe(() => player?.getAvailableQualityLevels?.()) ?? [];
  const lowest = levels.filter((level) => level !== 'auto').at(-1) ?? 'tiny';
  safe(() => player?.setPlaybackQualityRange?.(lowest, lowest));
  return () => {
    const restoreTo = previous && previous !== 'unknown' ? previous : 'auto';
    safe(() => player?.setPlaybackQualityRange?.(restoreTo, restoreTo));
  };
}

/**
 * «Leer solo con CC» (prompt 8): avisa cuando la persona enciende o apaga el botón CC. Funciona
 * también desde el isolated world (solo mira el DOM). Mientras la extensión tiene los subtítulos
 * encendidos y ocultos para capturarlos, el botón no cuenta: no los encendió la persona.
 */
export function watchUserCaptions(
  doc: Document,
  onChange: (on: boolean) => void,
): { readonly on: boolean; stop(): void } {
  let on = captionsOn(doc);
  const check = () => {
    if (doc.getElementById(HIDE_STYLE_ID)) return;
    const next = captionsOn(doc);
    if (next === on) return;
    on = next;
    onChange(on);
  };
  const observer = new MutationObserver(check);
  observer.observe(doc.documentElement, {
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-pressed'],
    // El estilo de ocultar se quita al terminar la captura: hay que volver a mirar.
    childList: true,
  });
  return {
    get on() {
      return on;
    },
    stop: () => observer.disconnect(),
  };
}
