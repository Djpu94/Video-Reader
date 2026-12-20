import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { isCommandName, nextSpeed } from '@/lib/commands';
import { getDebugFlags } from '@/lib/debug';
import { formatSpeed, t } from '@/lib/i18n';
import { createRouter, sendMessage, sendToTab } from '@/lib/messaging/bus';
import { CLIENT_PORT, type PortLike } from '@/lib/offscreen/jobs';
import { offscreenCreator, relayJob } from '@/lib/offscreen/relay';
import { getSettings, migrateSettings, SETTINGS_STORAGE_KEY, updateSettings } from '@/lib/settings';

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
      'background/keepalive': () => null,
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

    // Trabajos para el documento offscreen (traducción; TTS en el prompt 6), creado bajo demanda.
    browser.runtime.onConnect.addListener((port) => {
      if (port.name !== CLIENT_PORT) return;
      relayJob(port as unknown as PortLike, {
        ensureOffscreen,
        connectOffscreen: (name) => browser.runtime.connect({ name }) as unknown as PortLike,
        logger: console,
      });
    });

    // Atajos de teclado. El aviso aparece sobre el vídeo de la pestaña (si es YouTube).
    browser.commands.onCommand.addListener((command, tab) => {
      if (isCommandName(command)) void runCommand(command, tab?.id);
    });

    // Al instalar/actualizar, guardar los settings ya migrados (aplica migraciones de esquema).
    browser.runtime.onInstalled.addListener(async () => {
      const stored = await browser.storage.sync.get(SETTINGS_STORAGE_KEY);
      await browser.storage.sync.set({
        [SETTINGS_STORAGE_KEY]: migrateSettings(stored[SETTINGS_STORAGE_KEY]),
      });
    });
  },
});

async function activeTabId(): Promise<number | undefined> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab?.id;
}

function announce(tabId: number | undefined, text: string) {
  if (tabId === undefined) return;
  sendToTab(tabId, { type: 'content/announce', text }).catch(() => {}); // no es YouTube
}

async function runCommand(
  command: 'toggle-reading' | 'toggle-pause' | 'speed-up' | 'speed-down',
  fromTab: number | undefined,
): Promise<void> {
  const tabId = fromTab ?? (await activeTabId());
  try {
    switch (command) {
      case 'toggle-reading': {
        const { enabled } = await updateSettings({ enabled: !(await getSettings()).enabled });
        announce(tabId, t(enabled ? 'announce.on' : 'announce.off'));
        break;
      }
      case 'speed-up':
      case 'speed-down': {
        const current = await getSettings();
        const speed = nextSpeed(current.speed, command === 'speed-up' ? 1 : -1);
        if (speed !== current.speed) await updateSettings({ speed });
        announce(tabId, t('announce.speed', { value: formatSpeed(speed) }));
        break;
      }
      case 'toggle-pause': {
        if (tabId === undefined) return;
        const { paused } = await sendToTab(tabId, { type: 'content/toggle-pause' });
        if (paused !== null) announce(tabId, t(paused ? 'announce.paused' : 'announce.playing'));
        break;
      }
    }
  } catch (error) {
    console.debug('[Lee YouTube SW] atajo sin efecto', command, error);
  }
}

const OFFSCREEN_URL = '/offscreen.html';

/** Crea el documento offscreen si no existe (si Chrome lo cerró, se vuelve a crear). */
const ensureOffscreen = offscreenCreator({
  hasDocument: async () => {
    const contexts = await browser.runtime.getContexts({
      contextTypes: [browser.runtime.ContextType.OFFSCREEN_DOCUMENT],
    });
    return contexts.length > 0;
  },
  createDocument: async () => {
    const fake = (await getDebugFlags()).fakeTranslation;
    await browser.offscreen.createDocument({
      url: browser.runtime.getURL(fake ? `${OFFSCREEN_URL}?fake=1` : OFFSCREEN_URL),
      reasons: [browser.offscreen.Reason.WORKERS],
      justification: 'Traducción local de subtítulos (Translator API o Bergamot en un worker WASM)',
    });
  },
});
