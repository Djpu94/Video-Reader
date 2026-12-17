import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { createRouter, sendMessage, sendToTab } from '@/lib/messaging/bus';
import { migrateSettings, SETTINGS_STORAGE_KEY } from '@/lib/settings';

export default defineBackground({
  type: 'module',
  main() {
    createRouter('background', {
      'background/content-ready': ({ videoId }, sender) => {
        const tabId = sender.tab?.id ?? null;
        console.debug('[Lee YouTube SW] content listo', { tabId, videoId });
        return { tabId };
      },
      'background/video-changed': ({ videoId }, sender) => {
        const tabId = sender.tab?.id;
        if (tabId !== undefined) {
          // Difusión a popup/opciones; si no hay ninguna abierta, el rechazo es normal.
          sendMessage({ type: 'ui/tab-video-changed', tabId, videoId }).catch(() => {});
        }
        return null;
      },
      'background/subtitles-state': ({ state }, sender) => {
        const tabId = sender.tab?.id;
        if (tabId !== undefined) {
          sendMessage({ type: 'ui/subtitles-state', tabId, state }).catch(() => {});
        }
        return null;
      },
      'background/playback-state': ({ state }, sender) => {
        const tabId = sender.tab?.id;
        if (tabId !== undefined) {
          sendMessage({ type: 'ui/playback-state', tabId, state }).catch(() => {});
        }
        return null;
      },
      'background/ping': () => ({ pong: true, from: 'background' }),
      'background/get-tab-state': async ({ tabId }) => {
        try {
          const { videoId } = await sendToTab(tabId, { type: 'content/get-state' });
          return { videoId };
        } catch {
          return { videoId: null }; // pestaña sin content script (no es YouTube)
        }
      },
    }).listen();

    // Al instalar/actualizar, guardar los settings ya migrados (aplica migraciones de esquema).
    browser.runtime.onInstalled.addListener(async () => {
      const stored = await browser.storage.sync.get(SETTINGS_STORAGE_KEY);
      await browser.storage.sync.set({
        [SETTINGS_STORAGE_KEY]: migrateSettings(stored[SETTINGS_STORAGE_KEY]),
      });
    });
  },
});
