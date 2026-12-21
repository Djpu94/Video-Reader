import { defineContentScript } from 'wxt/utils/define-content-script';
import type { SubtitlesState } from '@/lib/contracts';
import { getDebugFlags } from '@/lib/debug';
import { t } from '@/lib/i18n';
import { createRouter, notify } from '@/lib/messaging/bus';
import { createIsolatedBridge, createNonce, type ToMain } from '@/lib/messaging/page-bridge';
import { jobId, runOffscreenJob } from '@/lib/offscreen/client';
import { PlaybackController } from '@/lib/playback/controller';
import { createFrameScheduler, playerAdSignal } from '@/lib/playback/media';
import { compileTextTransform, type TextTransform } from '@/lib/playback/text-transform';
import { TranscriptFeed } from '@/lib/playback/transcript-feed';
import { channelProfile, effectiveSettings } from '@/lib/settings/profiles';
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
import type { VideoChannel } from '@/lib/subtitles/tracks';
import { CueTranslator } from '@/lib/translation/cue-translator';
import { TranslateChunkSchema } from '@/lib/translation/protocol';
import { watchUserCaptions } from '@/lib/youtube/player';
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

/** Clave de lo que cambia lo que se dice: si no cambia, no se recompila. */
const transformKey = (s: Settings) => JSON.stringify([s.filters, s.dictionary]);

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
    /** Ajustes guardados; lo que se usa son los efectivos (perfil del canal, «solo con CC»). */
    let stored: Settings | undefined;
    let channel: VideoChannel | null = null;
    let compiledKey = '';
    const warnedRules = new Set<string>();
    let ccHintVideo: string | null = null;
    let profileLogged = '';
    let lowQuality = false;
    /** Último `isolated/set-active` enviado: buscar subtítulos solo con la lectura activada. */
    let activeMessage: Extract<ToMain, { type: 'isolated/set-active' }> | undefined;
    const frames = createFrameScheduler(document, () => stored?.audioOnly === true);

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
      requestFrame: (cb) => frames.requestFrame(cb),
      cancelFrame: (id) => frames.cancelFrame(id),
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
        const rate = e.rate ? ` ×${e.rate.toFixed(2)}` : '';
        const voice = e.voiceId ? ` voz=${e.voiceId}` : '';
        console.debug(`[Lee YouTube voz] ${e.type} ${e.cue.id}${rate}${voice}: ${e.cue.text}`);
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
      // Sin traducción local para el par: la traducción automática de YouTube (prompt 11).
      onUnavailable: ({ videoId: id, to }) =>
        bridge.send({ type: 'isolated/youtube-translate', videoId: id, lang: to }),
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
          if (activeMessage) bridge.send(activeMessage); // por si se envió antes de conectar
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
        case 'main/video-info':
          if (msg.videoId !== videoId) break;
          channel = msg.channel;
          applySettings();
          notify({ type: 'background/channel-changed', videoId });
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
        return {
          videoId,
          url: location.href,
          ...(title ? { title } : {}),
          ...(videoId && channel ? { channel } : {}),
        };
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
      'content/load-subtitle-file': ({ file }) => {
        if (!videoId) return { loaded: false };
        bridge.send({ type: 'isolated/subtitle-file', videoId, file });
        return { loaded: true };
      },
      'content/clear-subtitle-file': () => {
        if (videoId) bridge.send({ type: 'isolated/subtitle-file', videoId, file: null });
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

    /** Avisa una vez por regla de las que no se pueden usar (mal escritas o muy lentas). */
    function warnRuleProblems(transform: TextTransform) {
      for (const problem of transform.problems) {
        const key = `${problem.ruleId}|${problem.message}`;
        if (warnedRules.has(key)) continue;
        warnedRules.add(key);
        console.warn(`[Lee YouTube] regla «${problem.label}» ignorada: ${problem.message}`);
      }
    }

    /** Recalcula lo que se usa en esta pestaña y se lo pasa a la voz y a la traducción. */
    function applySettings() {
      if (!stored) return;
      const effective = effectiveSettings(stored, {
        channelId: channel?.channelId,
        captionsOn: captions.on,
      });
      if (transformKey(stored) !== compiledKey) {
        compiledKey = transformKey(stored);
        const transform = compileTextTransform(stored);
        warnRuleProblems(transform);
        playback.setTransformText((cue) => {
          const text = transform.apply(cue.text);
          warnRuleProblems(transform); // las reglas lentas se descubren al usarlas
          return text;
        });
      }
      translator.setTarget(translateTarget(effective));
      playback.setSettings(effective);
      sendActive(effective);
      button?.setEnabled(stored.enabled);
      button?.setNeedsCc(stored.enabled && !effective.enabled);
      const profileKey = `${videoId}|${channel?.channelId}`;
      if (channel && channelProfile(stored, channel.channelId) && profileLogged !== profileKey) {
        profileLogged = profileKey;
        console.info(`[Lee YouTube] perfil del canal "${channel.channelName}" aplicado`);
      }
      if (stored.enabled && !effective.enabled && videoId && ccHintVideo !== videoId) {
        ccHintVideo = videoId; // una vez por vídeo
        button?.announce(t('player.ccOnlyHint'));
      }
      updateQuality();
    }

    /** Al MAIN world: ¿se buscan subtítulos? y en qué idioma se prefieren. */
    function sendActive(effective: Settings) {
      const next = {
        type: 'isolated/set-active',
        active: effective.enabled,
        lang: effective.translate.target,
      } as const;
      if (activeMessage?.active === next.active && activeMessage.lang === next.lang) return;
      activeMessage = next;
      bridge.send(next);
    }

    /** Modo solo audio: calidad mínima mientras la pestaña está oculta. */
    function updateQuality() {
      const low = document.hidden && stored?.audioOnly === true && stored.enabled;
      if (low === lowQuality) return;
      lowQuality = low;
      bridge.send({ type: 'isolated/set-low-quality', low });
    }
    const onVisibility = () => updateQuality();
    document.addEventListener('visibilitychange', onVisibility);

    const captions = watchUserCaptions(document, () => applySettings());

    const stopSettings = watchSettings((next, prev) => {
      if (voicesChanged(next, prev)) neural.retryFailedVoices();
      stored = next;
      applySettings();
    });
    void (async () => {
      if ((await getDebugFlags()).fakeSpeech) speech.use(new FakeSpeechProvider());
      stored = await getSettings();
      applySettings();
      bridge.send({ type: 'isolated/get-cues' }); // por si el MAIN world ya tenía frases
    })();

    let first = true;
    const stopWatching = watchVideoId(window, (id, url) => {
      const changed = id !== videoId;
      videoId = id;
      if (changed) {
        channel = null; // el canal llega después por el puente
        applySettings();
      }
      if (id) console.info(`Lee YouTube: listo en ${id}`);
      const type = first ? 'background/content-ready' : 'background/video-changed';
      first = false;
      notify({ type, videoId: id, url });
    });

    ctx.onInvalidated(() => {
      stopWatching();
      stopSettings();
      captions.stop();
      document.removeEventListener('visibilitychange', onVisibility);
      stopRouter();
      bridge.dispose();
      translator.dispose();
      transcript.dispose();
      playback.dispose();
      button?.dispose();
    });
  },
});
