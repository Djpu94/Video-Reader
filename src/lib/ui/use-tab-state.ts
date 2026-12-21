import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import type { PlaybackState, SubtitlesState } from '../contracts';
import { sendToTab } from '../messaging/bus';
import type { VideoChannel } from '../subtitles/tracks';
import { onUiMessage } from './ui-events';

export interface TabState {
  /** undefined mientras se averigua la pestaña. */
  tabId: number | null | undefined;
  /** false: la pestaña no tiene el content script (no es YouTube). */
  connected: boolean;
  videoId: string | null;
  title: string | undefined;
  /** Canal del vídeo (perfiles por canal); undefined si aún no se sabe. */
  channel: VideoChannel | undefined;
  subtitles: SubtitlesState | null;
  playback: PlaybackState | null;
}

/** `?tabId=` fija la pestaña (tests); si no, se usa la activa. */
function fixedTabId(): number | null {
  const param = Number(new URLSearchParams(location.search).get('tabId'));
  return Number.isInteger(param) && param > 0 ? param : null;
}

async function activeTabId(): Promise<number | null> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab?.id ?? null;
}

const EMPTY: Omit<TabState, 'tabId'> = {
  connected: false,
  videoId: null,
  title: undefined,
  channel: undefined,
  subtitles: null,
  playback: null,
};

/** Estado de la pestaña (vídeo, subtítulos, lectura), al día con las difusiones `ui/*`. */
export function useTabState(): TabState & { refresh: () => void } {
  const [tabId, setTabId] = useState<number | null | undefined>(undefined);
  const [state, setState] = useState(EMPTY);
  const videoRef = useRef<string | null>(null);
  videoRef.current = state.videoId;

  useEffect(() => {
    const fixed = fixedTabId();
    if (fixed !== null) {
      setTabId(fixed);
      return;
    }
    void activeTabId().then(setTabId);
    // El panel lateral sigue abierto al cambiar de pestaña: pasa a la nueva de su ventana.
    let windowId: number | undefined;
    void browser.windows.getCurrent().then((win) => {
      windowId = win.id;
    });
    const onActivated = (info: { tabId: number; windowId: number }) => {
      if (info.windowId === windowId) setTabId(info.tabId);
    };
    browser.tabs.onActivated.addListener(onActivated);
    return () => browser.tabs.onActivated.removeListener(onActivated);
  }, []);

  const refresh = useCallback(() => {
    if (tabId == null) return;
    void (async () => {
      try {
        const info = await sendToTab(tabId, { type: 'content/get-state' });
        const [subtitles, playback] = await Promise.all([
          sendToTab(tabId, { type: 'content/get-subtitles-state' }),
          sendToTab(tabId, { type: 'content/get-playback-state' }),
        ]);
        setState({
          connected: true,
          videoId: info.videoId,
          title: info.title,
          channel: info.channel,
          subtitles,
          playback,
        });
      } catch {
        setState(EMPTY); // la pestaña no es YouTube
      }
    })();
  }, [tabId]);

  useEffect(() => {
    if (tabId == null) return;
    refresh();
    const stops = [
      onUiMessage('ui/subtitles-state', ({ tabId: from, state: subtitles }) => {
        if (from !== tabId) return;
        setState((s) => ({ ...s, subtitles }));
        // Vídeo nuevo (navegación dentro de YouTube): título y demás datos al día.
        if (subtitles.videoId && subtitles.videoId !== videoRef.current) refresh();
      }),
      onUiMessage('ui/playback-state', ({ tabId: from, state: playback }) => {
        if (from === tabId) setState((s) => ({ ...s, playback }));
      }),
      onUiMessage('ui/tab-video-changed', ({ tabId: from }) => {
        if (from === tabId) refresh();
      }),
      onUiMessage('ui/tab-channel-changed', ({ tabId: from }) => {
        if (from === tabId) refresh();
      }),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, [tabId, refresh]);

  return { tabId, ...state, refresh };
}
