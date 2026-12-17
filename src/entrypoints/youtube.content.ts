import { defineContentScript } from 'wxt/utils/define-content-script';
import { createRouter, sendMessage } from '@/lib/messaging/bus';
import { createIsolatedBridge, createNonce } from '@/lib/messaging/page-bridge';
import { watchVideoId } from '@/lib/youtube/video-id';

/** Content script principal (isolated world). */
export default defineContentScript({
  matches: ['*://*.youtube.com/*'],
  runAt: 'document_start',
  main(ctx) {
    let videoId: string | null = null;

    const bridge = createIsolatedBridge(window, createNonce(), (msg) => {
      if (msg.type === 'main/ready') console.debug('[Lee YouTube] MAIN world conectado');
    });

    const stopRouter = createRouter('content', {
      'content/get-state': () => ({ videoId, url: location.href }),
    }).listen();

    let first = true;
    const stopWatching = watchVideoId(window, (id, url) => {
      videoId = id;
      if (id) console.info(`Lee YouTube: listo en ${id}`);
      const type = first ? 'background/content-ready' : 'background/video-changed';
      first = false;
      sendMessage({ type, videoId: id, url }).catch((error: unknown) =>
        console.debug('[Lee YouTube] SW no disponible', error),
      );
    });

    ctx.onInvalidated(() => {
      stopWatching();
      stopRouter();
      bridge.dispose();
    });
  },
});
