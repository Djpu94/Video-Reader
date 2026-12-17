import { useEffect, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import type { PlaybackState, SubtitlesState } from '@/lib/contracts';
import { createRouter, sendToTab } from '@/lib/messaging/bus';
import { describePlayback, describeSubtitles } from '@/lib/ui/subtitles-summary';

/** Pestaña objetivo: `?tabId=` (tests/depuración) o la pestaña activa. */
async function resolveTabId(): Promise<number | null> {
  const param = Number(new URLSearchParams(location.search).get('tabId'));
  if (Number.isInteger(param) && param > 0) return param;
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab?.id ?? null;
}

/**
 * Panel de depuración TEMPORAL (prompt 2): muestra el último `subtitles:state` de la pestaña.
 * Se sustituye por la UI final en prompts posteriores.
 */
export function SubtitlesDebug() {
  const [tabId, setTabId] = useState<number | null | undefined>(undefined);
  const [state, setState] = useState<SubtitlesState | null>(null);
  const [playback, setPlayback] = useState<PlaybackState | null>(null);

  useEffect(() => {
    void resolveTabId().then(setTabId);
  }, []);

  useEffect(() => {
    if (tabId == null) return;
    let alive = true;
    const refresh = () =>
      sendToTab(tabId, { type: 'content/get-subtitles-state' })
        .then((s) => alive && setState(s))
        .catch(() => alive && setState(null)) // la pestaña no es YouTube
        .then(() => sendToTab(tabId, { type: 'content/get-playback-state' }))
        .then((p) => alive && p && setPlayback(p))
        .catch(() => alive && setPlayback(null));
    void refresh();
    const stop = createRouter('ui', {
      'ui/subtitles-state': ({ tabId: from, state: next }) => {
        if (from === tabId) setState(next);
        return null;
      },
      'ui/playback-state': ({ tabId: from, state: next }) => {
        if (from === tabId) setPlayback(next);
        return null;
      },
      'ui/tab-video-changed': ({ tabId: from }) => {
        if (from === tabId) void refresh();
        return null;
      },
    }).listen();
    return () => {
      alive = false;
      stop();
    };
  }, [tabId]);

  const tracks = state?.tracks ?? [];
  return (
    <section class="debug" aria-label="Depuración de subtítulos">
      <h2>Depuración · subtítulos</h2>
      <p data-testid="subtitles-summary" data-status={state?.status ?? 'none'}>
        {describeSubtitles(state)}
      </p>
      <p data-testid="playback-summary" data-status={playback?.status ?? 'none'}>
        {describePlayback(playback)}
      </p>
      {tracks.length > 1 && tabId != null && (
        <label class="debug-track">
          <span>Pista</span>
          <select
            value={state?.track?.id}
            onChange={(e) =>
              void sendToTab(tabId, {
                type: 'content/select-track',
                trackId: e.currentTarget.value,
              }).catch(() => {})
            }
          >
            {tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
      )}
    </section>
  );
}
