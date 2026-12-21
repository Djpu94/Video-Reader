import { defineContentScript } from 'wxt/utils/define-content-script';
import type { SubtitlesState } from '@/lib/contracts';
import { getDebugFlags } from '@/lib/debug';
import { t } from '@/lib/i18n';
import { createRouter, notify } from '@/lib/messaging/bus';
import { createIsolatedBridge, createNonce } from '@/lib/messaging/page-bridge';
import { jobId, runOffscreenJob } from '@/lib/offscreen/client';
import { PlaybackController } from '@/lib/playback/controller';
import { playerAdSignal } from '@/lib/playback/media';
import { TranscriptFeed } from '@/lib/playback/transcript-feed';
import type { Settings } from '@/lib/settings/schema';
import { getSettings, updateSettings, watchSettings } from '@/lib/settings/store';
import { FakeSpeechProvider } from '@/lib/speech/fake-speech';
import { findNeuralVoice } from '@/lib/speech/neural/catalog';
import {
  type NeuralFailure,
  NeuralSpeech,
  runTtsJobOffscreen,
} from '@/lib/speech/neural/neural-speech';
import { SwitchableSpeech } from '@/lib/speech/switchable';
import { SystemSpeechProvider } from '@/lib/speech/system-speech';
import { CueTranslator } from '@/lib/translation/cue-translator';
import { TranslateChunkSchema } from '@/lib/translation/protocol';
import { PlayerButton } from '@/lib/youtube/player-button';
import { watchVideoId } from '@/lib/youtube/video-id';

const findVideo = () => document.querySelector<HTMLVideoElement>('#movie_player video');

/** Título del vídeo tal como lo pone YouTube en la pestaña ("(3) Título - YouTube"). */
function videoTitle(): string | undefined {
  const title = document.title
    .replace(/^\(\d+\)\s*/, '')
    .replace(/\s+-\s+YouTube$/, '')
    .trim();
  return title || undefined;
}

/** Mensaje claro cuando una voz natural no se puede usar (se oye la del sistema). */
function fallbackMessage({ voiceId, reason }: NeuralFailure): string {
  const name = findNeuralVoice(voiceId)?.name ?? voiceId;
  return t(`neural.fallback.${reason}`, { name });
}

const voicesChanged = (a: Settings, b: Settings) =>
  JSON.stringify([a.voiceByLang, a.favoriteVoiceByLang]) !==
  JSON.stringify([b.voiceByLang, b.favoriteVoiceByLang]);

/** Content script principal (isolated world): estado, voz y sincronización. */
export default defineContentScript({
  matches: ['*://*.youtube.com/*'],
  runAt: 'document_start',
  main(ctx) {
    let videoId: string | null = null;
    /** Último `subtitles:state` recibido del MAIN world. */
    let subtitles: SubtitlesState = { status: 'loading' };

    // Todo lo síncrono primero: el puente debe hacer el handshake antes que la página.
    // Voces "Natural" en el offscreen; si fallan, la del sistema (y un aviso sobre el vídeo).
    const neural = new NeuralSpeech({
      system: new SystemSpeechProvider(),
      runJob: runTtsJobOffscreen,
      onFallback: (failure) => button?.announce(fallbackMessage(failure)),
      onAudioStart: (latencyMs, req) =>
        console.debug(
          `[Lee YouTube voz neuronal] suena en ${Math.round(latencyMs)} ms: ${req.text}`,
        ),
      logger: console,
    });
    const speech = new SwitchableSpeech(neural);
    const playback = new PlaybackController({
      speech,
      findMedia: findVideo,
      ads: playerAdSignal(document),
      requestFrame: (cb) => requestAnimationFrame(cb),
      cancelFrame: (id) => cancelAnimationFrame(id),
      onState: (state) => notify({ type: 'background/playback-state', state }),
      onSpeech: (e) => {
        if (e.type === 'word') {
          const translated = e.cue.source === 'translated';
          notify({
            type: 'background/speech-word',
            word: { cueId: e.cue.id, translated, ...e.word },
          });
          return;
        }
        console.debug(
          `[Lee YouTube voz] ${e.type} ${e.cue.id}${e.rate ? ` ×${e.rate.toFixed(2)}` : ''}: ${e.cue.text}`,
        );
      },
      logger: console,
      isPending: (cue) => translator.isPending(cue),
    });

    // Transcripción para el panel lateral (prompt 7): originales + lo que se lee.
    const transcript = new TranscriptFeed({
      onChange: (id, revision) =>
        notify({ type: 'background/transcript-changed', videoId: id, revision }),
    });

    // Traducción local (prompt 5): frases traducidas con los mismos tiempos.
    const translator = new CueTranslator({
      output: {
        setCues: (update) => {
          playback.setCues(update);
          transcript.setRead(update.cues, !update.append);
        },
        patchCues: (cues) => {
          playback.patchCues(cues);
          transcript.setRead(cues, false);
        },
      },
      getTimeMs: () => (findVideo()?.currentTime ?? 0) * 1000,
      translate: (payload, onChunk, signal) =>
        runOffscreenJob(
          { kind: 'translate', id: jobId('tr'), payload },
          {
            signal,
            onChunk: (raw) => {
              const chunk = TranslateChunkSchema.safeParse(raw);
              if (chunk.success) onChunk(chunk.data);
            },
          },
        ),
      logger: console,
    });
    const translateTarget = (s: Settings) => (s.translate.enabled ? s.translate.target : null);

    const bridge = createIsolatedBridge(window, createNonce(), (msg) => {
      switch (msg.type) {
        case 'main/ready':
          console.debug('[Lee YouTube] MAIN world conectado');
          break;
        case 'main/subtitles-state':
          subtitles = msg.state;
          if (msg.state.status !== 'ready') {
            translator.clear();
            playback.clearCues(msg.state.videoId);
            transcript.clear(msg.state.videoId ?? null);
          }
          notify({ type: 'background/subtitles-state', state: msg.state });
          break;
        case 'main/cues':
          transcript.setOriginal(msg); // antes: push entrega ya lo que se lee
          translator.push(msg);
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
      'content/toggle-pause': () => {
        const video = findVideo();
        if (!video) return { paused: null };
        if (video.paused) {
          // Si el navegador bloquea play() sin gesto, el vídeo sigue en pausa: no hay nada que hacer.
          video.play().catch(() => {});
          return { paused: false };
        }
        video.pause();
        return { paused: true };
      },
      'content/get-transcript': ({ sinceRevision }) => transcript.snapshot(sinceRevision),
      'content/seek': ({ timeMs }) => {
        const video = findVideo();
        // El planificador ve el seek y sigue leyendo desde la frase de ese momento.
        if (video) video.currentTime = timeMs / 1000;
        return null;
      },
      'content/announce': ({ text }) => {
        button?.announce(text);
        return null;
      },
    }).listen();

    // Botón en la barra del reproductor (solo en el documento principal, no en iframes).
    const button =
      window.top === window
        ? new PlayerButton(document, {
            onToggle: () => void getSettings().then((s) => updateSettings({ enabled: !s.enabled })),
          })
        : undefined;

    const stopSettings = watchSettings((next, prev) => {
      if (voicesChanged(next, prev)) neural.retryFailedVoices();
      translator.setTarget(translateTarget(next));
      playback.setSettings(next);
      button?.setEnabled(next.enabled);
    });
    void (async () => {
      if ((await getDebugFlags()).fakeSpeech) speech.use(new FakeSpeechProvider());
      const settings = await getSettings();
      translator.setTarget(translateTarget(settings));
      playback.setSettings(settings);
      button?.setEnabled(settings.enabled);
      bridge.send({ type: 'isolated/get-cues' }); // por si el MAIN world ya tenía frases
    })();

    let first = true;
    const stopWatching = watchVideoId(window, (id, url) => {
      videoId = id;
      if (id) console.info(`Lee YouTube: listo en ${id}`);
      const type = first ? 'background/content-ready' : 'background/video-changed';
      first = false;
      notify({ type, videoId: id, url });
    });

    ctx.onInvalidated(() => {
      stopWatching();
      stopSettings();
      stopRouter();
      bridge.dispose();
      translator.dispose();
      transcript.dispose();
      playback.dispose();
      button?.dispose();
    });
  },
});
