import { defineContentScript } from 'wxt/utils/define-content-script';
import { type Bridge, createMainBridge, type ToIsolated } from '@/lib/messaging/page-bridge';
import { TimedTextCapture } from '@/lib/subtitles/capture-store';
import { detectLanguage } from '@/lib/subtitles/language';
import { SubtitleOrchestrator } from '@/lib/subtitles/orchestrator';
import { createPageApi } from '@/lib/subtitles/page-api';
import { createCaptureProvider } from '@/lib/subtitles/providers/capture';
import { createDomProvider } from '@/lib/subtitles/providers/dom';
import { createFileProvider, SubtitleFileStore } from '@/lib/subtitles/providers/file';
import { createTranscriptProvider } from '@/lib/subtitles/providers/transcript';
import { playerResponseChannel } from '@/lib/subtitles/tracks';
import { pollUntil } from '@/lib/util/async';
import {
  captionsButton,
  captionsOn,
  getPlayer,
  getPlayerResponse,
  lowerVideoQuality,
} from '@/lib/youtube/player';
import { watchVideoId } from '@/lib/youtube/video-id';

/**
 * Script del MAIN world: ve el reproductor, `ytcfg` y las peticiones de la página.
 * Aquí viven los proveedores de subtítulos y su orquestador; el estado viaja al content script
 * por el puente (main/subtitles-state).
 *
 * Prompt 11: solo se buscan subtítulos con la lectura activada (lo dice el content script con
 * `isolated/set-active`). Apagada, no se enciende CC ni se pide nada: el estado es `off`.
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
    const files = new SubtitleFileStore();
    /** Último canal conocido, para reenviarlo si el content script se conecta tarde. */
    let videoInfo: Extract<ToIsolated, { type: 'main/video-info' }> | undefined;
    let restoreQuality: (() => void) | undefined;
    let preferredLang: string | undefined;
    let infoAbort: AbortController | undefined;
    /** Vídeo de la página (lo sepa o no el orquestador). */
    let pageVideo: string | null = null;
    /** null hasta el primer `isolated/set-active`: sin saberlo no se busca nada. */
    let active: boolean | null = null;

    /** Busca los subtítulos del vídeo actual, o se queda quieto si la lectura está apagada. */
    const refresh = () => {
      if (active === null) return;
      if (active) void orchestrator.load(pageVideo);
      else orchestrator.idle(pageVideo);
    };

    /** Canal del vídeo en cuanto la respuesta del reproductor lo trae (perfiles por canal). */
    const sendVideoInfo = async (videoId: string | null) => {
      infoAbort?.abort();
      videoInfo = undefined;
      if (!videoId) return;
      const abort = new AbortController();
      infoAbort = abort;
      try {
        const pr = await pollUntil(() => getPlayerResponse(videoId), {
          timeoutMs: 15_000,
          intervalMs: 100,
          signal: abort.signal,
        });
        videoInfo = {
          type: 'main/video-info',
          videoId,
          channel: playerResponseChannel(pr) ?? null,
        };
        bridge?.send(videoInfo);
      } catch {
        // Sin respuesta del reproductor (o vídeo cambiado): sin perfil de canal, se lee igual.
        if (!abort.signal.aborted) {
          videoInfo = { type: 'main/video-info', videoId, channel: null };
          bridge?.send(videoInfo);
        }
      }
    };

    const orchestrator = new SubtitleOrchestrator({
      providers: [
        createFileProvider(files),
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
          case 'isolated/set-active': {
            const langChanged = msg.lang !== preferredLang;
            preferredLang = msg.lang;
            orchestrator.setPreferredLang(msg.lang);
            if (msg.active !== active) {
              active = msg.active;
              refresh();
            } else if (active && langChanged) refresh(); // otra pista puede estar en el idioma nuevo
            break;
          }
          case 'isolated/youtube-translate':
            if (active) void orchestrator.translateWithYoutube(msg.videoId, msg.lang);
            break;
          case 'isolated/select-track':
            if (active) void orchestrator.selectTrack(msg.trackId);
            break;
          case 'isolated/reload-subtitles':
            if (active) void orchestrator.reload();
            break;
          case 'isolated/enable-cc':
            if (!active) break;
            if (!captionsOn()) captionsButton()?.click();
            void orchestrator.reload();
            break;
          case 'isolated/set-low-quality':
            if (msg.low) restoreQuality ??= lowerVideoQuality();
            else {
              restoreQuality?.();
              restoreQuality = undefined;
            }
            break;
          case 'isolated/subtitle-file':
            if (msg.file) files.set(msg.videoId, msg.file);
            else files.delete(msg.videoId);
            if (active && msg.videoId === orchestrator.videoId) void orchestrator.load(msg.videoId);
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
        if (videoInfo) b.send(videoInfo);
      },
    );

    Object.defineProperty(window, '__leeyt', {
      value: createPageApi(orchestrator, capture),
      configurable: true,
    });

    // Navegación SPA: cada vídeo nuevo reinicia el estado.
    watchVideoId(window, (videoId) => {
      pageVideo = videoId;
      refresh();
      void sendVideoInfo(videoId);
    });
  },
});
