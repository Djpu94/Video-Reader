import { defineContentScript } from 'wxt/utils/define-content-script';
import type { SubtitlesState } from '@/lib/contracts';
import { getDebugFlags } from '@/lib/debug';
import { createRouter, sendMessage } from '@/lib/messaging/bus';
import { createIsolatedBridge, createNonce } from '@/lib/messaging/page-bridge';
import { PlaybackController } from '@/lib/playback/controller';
import { playerAdSignal } from '@/lib/playback/media';
import { getSettings, watchSettings } from '@/lib/settings';
import { FakeSpeechProvider } from '@/lib/speech/fake-speech';
import { SwitchableSpeech } from '@/lib/speech/switchable';
import { SystemSpeechProvider } from '@/lib/speech/system-speech';
import { watchVideoId } from '@/lib/youtube/video-id';

/** Título del vídeo tal como lo pone YouTube en la pestaña ("(3) Título - YouTube"). */
function videoTitle(): string | undefined {
  const title = document.title
    .replace(/^\(\d+\)\s*/, '')
    .replace(/\s+-\s+YouTube$/, '')
    .trim();
  return title || undefined;
}

/** Content script principal (isolated world): estado, voz y sincronización. */
export default defineContentScript({
  matches: ['*://*.youtube.com/*'],
  runAt: 'document_start',
  main(ctx) {
    let videoId: string | null = null;
    /** Último `subtitles:state` recibido del MAIN world. */
    let subtitles: SubtitlesState = { status: 'loading' };

    // Todo lo síncrono primero: el puente debe hacer el handshake antes que la página.
    const speech = new SwitchableSpeech(new SystemSpeechProvider());
    const playback = new PlaybackController({
      speech,
      findMedia: () => document.querySelector<HTMLVideoElement>('#movie_player video'),
      ads: playerAdSignal(document),
      requestFrame: (cb) => requestAnimationFrame(cb),
      cancelFrame: (id) => cancelAnimationFrame(id),
      onState: (state) => sendMessage({ type: 'background/playback-state', state }).catch(() => {}),
      onSpeech: (e) =>
        console.debug(
          `[Lee YouTube voz] ${e.type} ${e.cue.id}${e.rate ? ` ×${e.rate.toFixed(2)}` : ''}: ${e.cue.text}`,
        ),
      logger: console,
    });

    const bridge = createIsolatedBridge(window, createNonce(), (msg) => {
      switch (msg.type) {
        case 'main/ready':
          console.debug('[Lee YouTube] MAIN world conectado');
          break;
        case 'main/subtitles-state':
          subtitles = msg.state;
          if (msg.state.status !== 'ready') playback.clearCues(msg.state.videoId);
          sendMessage({ type: 'background/subtitles-state', state: msg.state }).catch(() => {});
          break;
        case 'main/cues':
          playback.setCues(msg);
          break;
      }
    });

    const stopRouter = createRouter('content', {
      'content/get-state': () => {
        const title = videoId ? videoTitle() : undefined;
        return { videoId, url: location.href, ...(title ? { title } : {}) };
      },
      'content/get-subtitles-state': () => subtitles,
      'content/get-playback-state': () => playback.state,
      'content/select-track': ({ trackId }) => {
        bridge.send({ type: 'isolated/select-track', trackId });
        return null;
      },
      'content/enable-cc': () => {
        bridge.send({ type: 'isolated/enable-cc' });
        return null;
      },
    }).listen();

    const stopSettings = watchSettings((next) => playback.setSettings(next));
    void (async () => {
      if ((await getDebugFlags()).fakeSpeech) speech.use(new FakeSpeechProvider());
      playback.setSettings(await getSettings());
      bridge.send({ type: 'isolated/get-cues' }); // por si el MAIN world ya tenía frases
    })();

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
      stopSettings();
      stopRouter();
      bridge.dispose();
      playback.dispose();
    });
  },
});
