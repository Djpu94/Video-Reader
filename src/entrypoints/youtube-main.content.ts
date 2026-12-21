import { defineContentScript } from 'wxt/utils/define-content-script';
import { type Bridge, createMainBridge, type ToIsolated } from '@/lib/messaging/page-bridge';
import { TimedTextCapture } from '@/lib/subtitles/capture-store';
import { detectLanguage } from '@/lib/subtitles/language';
import { SubtitleOrchestrator } from '@/lib/subtitles/orchestrator';
import { createPageApi } from '@/lib/subtitles/page-api';
import { createCaptureProvider } from '@/lib/subtitles/providers/capture';
import { createDomProvider } from '@/lib/subtitles/providers/dom';
import { createTranscriptProvider } from '@/lib/subtitles/providers/transcript';
import { pollUntil } from '@/lib/util/async';
import { captionsButton, captionsOn, getPlayer, getPlayerResponse } from '@/lib/youtube/player';
import { watchVideoId } from '@/lib/youtube/video-id';

/**
 * Script del MAIN world: ve el reproductor, `ytcfg` y las peticiones de la página.
 * Aquí viven los proveedores de subtítulos y su orquestador; el estado viaja al content script
 * por el puente (main/subtitles-state).
 */
export default defineContentScript({
  matches: ['*://*.youtube.com/*'],
  runAt: 'document_start',
  world: 'MAIN',
  main() {
    // Primero de todo: el reproductor aún no ha pedido nada.
    const capture = new TimedTextCapture();
    capture.install(window);

    let bridge: Bridge<ToIsolated> | undefined;

    const orchestrator = new SubtitleOrchestrator({
      providers: [
        createCaptureProvider({ capture }),
        createTranscriptProvider(),
        createDomProvider(),
      ],
      timeoutMs: 10_000,
      waitUntilReady: (videoId, signal) =>
        pollUntil(() => (getPlayer() && getPlayerResponse(videoId) ? true : undefined), {
          timeoutMs: 15_000,
          intervalMs: 250,
          signal,
        }),
      detectLanguage: (text) => detectLanguage(text),
      onState: (state) => bridge?.send({ type: 'main/subtitles-state', state }),
      onCues: (event) => bridge?.send({ type: 'main/cues', ...event }),
    });

    bridge = createMainBridge(
      window,
      (msg, b) => {
        switch (msg.type) {
          case 'isolated/get-player-video':
            b.send({ type: 'main/player-video', videoId: orchestrator.videoId });
            break;
          case 'isolated/select-track':
            void orchestrator.selectTrack(msg.trackId);
            break;
          case 'isolated/reload-subtitles':
            void orchestrator.reload();
            break;
          case 'isolated/enable-cc':
            if (!captionsOn()) captionsButton()?.click();
            void orchestrator.reload();
            break;
          case 'isolated/get-cues': {
            const cues = orchestrator.currentCues();
            if (cues) b.send({ type: 'main/cues', ...cues });
            break;
          }
        }
      },
      (b) => {
        b.send({ type: 'main/ready' });
        b.send({ type: 'main/subtitles-state', state: orchestrator.state });
        const cues = orchestrator.currentCues();
        if (cues) b.send({ type: 'main/cues', ...cues });
      },
    );

    Object.defineProperty(window, '__leeyt', {
      value: createPageApi(orchestrator, capture),
      configurable: true,
    });

    // Navegación SPA: cada vídeo nuevo reinicia el estado.
    watchVideoId(window, (videoId) => void orchestrator.load(videoId));
  },
});
