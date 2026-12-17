import { defineContentScript } from 'wxt/utils/define-content-script';
import type { SubtitlesState } from '@/lib/contracts';
import { createRouter, sendMessage } from '@/lib/messaging/bus';
import { createIsolatedBridge, createNonce } from '@/lib/messaging/page-bridge';
import { watchVideoId } from '@/lib/youtube/video-id';

/** Content script principal (isolated world). */
export default defineContentScript({
  matches: ['*://*.youtube.com/*'],
  runAt: 'document_start',
  main(ctx) {
    let videoId: string | null = null;
    /** Último `subtitles:state` recibido del MAIN world. */
    let subtitles: SubtitlesState = { status: 'loading' };

    const bridge = createIsolatedBridge(window, createNonce(), (msg) => {
      switch (msg.type) {
        case 'main/ready':
          console.debug('[Lee YouTube] MAIN world conectado');
          break;
        case 'main/subtitles-state':
          subtitles = msg.state;
          sendMessage({ type: 'background/subtitles-state', state: msg.state }).catch(() => {});
          break;
      }
    });

    const stopRouter = createRouter('content', {
      'content/get-state': () => ({ videoId, url: location.href }),
      'content/get-subtitles-state': () => subtitles,
      'content/select-track': ({ trackId }) => {
        bridge.send({ type: 'isolated/select-track', trackId });
        return null;
      },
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
