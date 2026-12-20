import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { type CommandName, isCommandName, runCommand } from '@/lib/commands';
import { getDebugFlags } from '@/lib/debug';
import { createRouter, notify, notifyTab, type Sender, sendToTab } from '@/lib/messaging/bus';
import { CLIENT_PORT, type PortLike } from '@/lib/offscreen/jobs';
import { offscreenCreator, relayJob } from '@/lib/offscreen/relay';
import { getSettings, saveMigratedSettings, updateSettings } from '@/lib/settings/store';

/** Service worker: reenvía estado a la UI, enruta trabajos al offscreen y ejecuta atajos. */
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
        withTabId(sender, (tabId) => notify({ type: 'ui/tab-video-changed', tabId, videoId }));
        return null;
      },
      'background/channel-changed': ({ videoId }, sender) => {
        withTabId(sender, (tabId) => notify({ type: 'ui/tab-channel-changed', tabId, videoId }));
        return null;
      },
      'background/subtitles-state': ({ state }, sender) => {
        withTabId(sender, (tabId) => notify({ type: 'ui/subtitles-state', tabId, state }));
        return null;
      },
      'background/playback-state': ({ state }, sender) => {
        withTabId(sender, (tabId) => notify({ type: 'ui/playback-state', tabId, state }));
        return null;
      },
      'background/transcript-changed': ({ videoId, revision }, sender) => {
        withTabId(sender, (tabId) =>
          notify({ type: 'ui/transcript-changed', tabId, videoId, revision }),
        );
        return null;
      },
      'background/speech-word': ({ word }, sender) => {
        withTabId(sender, (tabId) => notify({ type: 'ui/speech-word', tabId, word }));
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
      if (isCommandName(command)) void runShortcut(command, tab?.id);
    });

    // Al instalar o actualizar, guardar los settings ya migrados.
    browser.runtime.onInstalled.addListener(({ reason }) => {
      void saveMigratedSettings();
      // Bienvenida (prompt 9) solo la primera vez, no en cada actualización.
      if (reason === 'install') {
        void browser.tabs.create({ url: browser.runtime.getURL('/onboarding.html') });
      }
    });
  },
});

/** La difusión a la UI solo tiene sentido si el mensaje vino de una pestaña. */
function withTabId(sender: Sender, send: (tabId: number) => void): void {
  const tabId = sender.tab?.id;
  if (tabId !== undefined) send(tabId);
}

async function activeTabId(): Promise<number | undefined> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab?.id;
}

async function runShortcut(command: CommandName, fromTabId: number | undefined): Promise<void> {
  const tabId = fromTabId ?? (await activeTabId());
  try {
    await runCommand(command, {
      getSettings,
      updateSettings,
      togglePause: async () => {
        if (tabId === undefined) return null;
        const { paused } = await sendToTab(tabId, { type: 'content/toggle-pause' });
        return paused;
      },
      announce: (text) => {
        if (tabId !== undefined) notifyTab(tabId, { type: 'content/announce', text });
      },
    });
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
    const { fakeTranslation } = await getDebugFlags();
    await browser.offscreen.createDocument({
      url: browser.runtime.getURL(fakeTranslation ? `${OFFSCREEN_URL}?fake=1` : OFFSCREEN_URL),
      reasons: [browser.offscreen.Reason.WORKERS, browser.offscreen.Reason.AUDIO_PLAYBACK],
      justification:
        'Traducción local de subtítulos (Translator API o Bergamot) y voz neuronal Piper sin conexión',
    });
  },
});
