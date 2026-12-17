import type { Track } from '../contracts';
import { playerResponseVideoId } from '../subtitles/tracks';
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
}

function trackOption(track: Track): PlayerCaptionTrack {
  return { languageCode: track.lang, ...(track.kind === 'auto' ? { kind: 'asr' } : {}) };
}

function isTrackSelected(current: unknown, track: Track): boolean {
  const c = current as PlayerCaptionTrack | null | undefined;
  return c?.languageCode === track.lang && (c.kind === 'asr') === (track.kind === 'auto');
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
