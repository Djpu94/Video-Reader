import { defineContentScript } from 'wxt/utils/define-content-script';
import { createMainBridge } from '@/lib/messaging/page-bridge';

/**
 * Script del MAIN world: tendrá acceso a objetos de la página (reproductor, ytInitialPlayerResponse).
 * Por ahora solo establece el puente con el content script.
 */
export default defineContentScript({
  matches: ['*://*.youtube.com/*'],
  runAt: 'document_start',
  world: 'MAIN',
  main() {
    createMainBridge(
      window,
      (msg, bridge) => {
        if (msg.type === 'isolated/get-player-video') {
          bridge.send({ type: 'main/player-video', videoId: null }); // se implementa más adelante
        }
      },
      (bridge) => bridge.send({ type: 'main/ready' }),
    );
  },
});
