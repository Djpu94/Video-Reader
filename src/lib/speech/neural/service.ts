import { JobError } from '../../offscreen/jobs';
import type { AudioOutput } from './audio-output';
import { durationMsOf, type PiperRuntime, PiperVoice, type SynthesizedAudio } from './engine';
import { TTS_ERRORS, type TtsChunk, type TtsPayload } from './protocol';
import { CorruptVoiceError, MissingVoiceError, type VoiceStore } from './voice-store';

/*
 * Voz neuronal en el documento offscreen: una voz cargada a la vez, clips ya sintetizados en una
 * caché pequeña y una sola síntesis en curso (lo que debe sonar ya pasa delante de lo adelantado).
 */

/** Clips guardados: las próximas frases y algunas ya dichas (repetir tras una pausa es inmediato). */
const MAX_CLIPS = 24;
/** Si se pide adelantar a una velocidad muy distinta, se vuelve a sintetizar (mejor calidad). */
const RESYNTH_RATE_RATIO = 1.35;

interface Clip {
  audio: SynthesizedAudio;
  synthRate: number;
}

export interface NeuralSpeechServiceDeps {
  store: Pick<VoiceStore, 'load' | 'loadPhonemizerData'>;
  createRuntime: (phonemizerData: ArrayBuffer) => Promise<PiperRuntime>;
  output: AudioOutput;
  logger?: Pick<Console, 'info' | 'warn'>;
}

export class NeuralSpeechService {
  readonly #deps: NeuralSpeechServiceDeps;
  #runtime: Promise<PiperRuntime> | undefined;
  #voice: { id: string; loading: Promise<PiperVoice> } | undefined;
  readonly #clips = new Map<string, Promise<Clip>>();

  constructor(deps: NeuralSpeechServiceDeps) {
    this.#deps = deps;
  }

  /** Manejador del trabajo `tts`: cada `yield` es un chunk para el cliente. */
  async *handle(payload: TtsPayload, signal: AbortSignal): AsyncGenerator<TtsChunk> {
    switch (payload.op) {
      case 'synthesize': {
        const clip = await this.#clip(payload.voiceId, payload.text, payload.rate, {
          urgent: false,
        });
        yield {
          kind: 'synthesized',
          durationMs: durationMsOf(clip.audio),
          synthRate: clip.synthRate,
        };
        return;
      }
      case 'speak': {
        const clip = await this.#clip(payload.voiceId, payload.text, payload.rate, {
          urgent: true,
        });
        const playbackRate = payload.rate / clip.synthRate;
        yield { kind: 'started', durationMs: durationMsOf(clip.audio) / playbackRate };
        await this.#deps.output.play(clip.audio, { playbackRate, volume: payload.volume, signal });
        return;
      }
    }
  }

  async #clip(
    voiceId: string,
    text: string,
    rate: number,
    { urgent }: { urgent: boolean },
  ): Promise<Clip> {
    const key = `${voiceId}|${text}`;
    const cached = this.#clips.get(key);
    if (cached) {
      const clip = await cached.catch(() => undefined);
      const ratio = clip ? Math.max(rate / clip.synthRate, clip.synthRate / rate) : Infinity;
      // Lo que debe sonar ya nunca espera a otra síntesis: se ajusta en la reproducción.
      if (clip && (urgent || ratio < RESYNTH_RATE_RATIO)) return this.#touch(key, clip);
    }
    const voice = await this.#loadVoice(voiceId);
    const pending = voice
      .synthesize(text, rate, urgent ? 'now' : 'ahead')
      .then((audio) => ({ audio, synthRate: rate }));
    this.#remember(key, pending);
    return pending;
  }

  #touch(key: string, clip: Clip): Clip {
    this.#remember(key, Promise.resolve(clip));
    return clip;
  }

  #remember(key: string, clip: Promise<Clip>) {
    this.#clips.delete(key); // al final: más reciente
    this.#clips.set(key, clip);
    clip.catch(() => this.#clips.delete(key));
    while (this.#clips.size > MAX_CLIPS) {
      const oldest = this.#clips.keys().next().value;
      if (oldest === undefined) break;
      this.#clips.delete(oldest);
    }
  }

  /** La voz pedida, cargándola si hace falta (y soltando la anterior). */
  #loadVoice(voiceId: string): Promise<PiperVoice> {
    if (this.#voice?.id === voiceId) return this.#voice.loading;
    const previous = this.#voice;
    if (previous) void previous.loading.then((voice) => voice.release()).catch(() => undefined);
    this.#clips.clear();
    const loading = this.#createVoice(voiceId);
    this.#voice = { id: voiceId, loading };
    loading.catch(() => {
      if (this.#voice?.loading === loading) this.#voice = undefined; // reintentar la próxima vez
    });
    return loading;
  }

  async #createVoice(voiceId: string): Promise<PiperVoice> {
    const started = performance.now();
    try {
      const [runtime, { model, config }] = await Promise.all([
        this.#getRuntime(),
        this.#deps.store.load(voiceId),
      ]);
      const voice = await PiperVoice.load(model, config, runtime);
      this.#deps.logger?.info(
        `[Lee YouTube voz neuronal] ${voiceId} lista (${voice.backend}) en ${Math.round(performance.now() - started)} ms`,
      );
      return voice;
    } catch (error) {
      throw toJobError(error);
    }
  }

  #getRuntime(): Promise<PiperRuntime> {
    this.#runtime ??= this.#deps.store
      .loadPhonemizerData()
      .then((data) => this.#deps.createRuntime(data));
    this.#runtime.catch(() => {
      this.#runtime = undefined;
    });
    return this.#runtime;
  }
}

function toJobError(error: unknown): JobError {
  if (error instanceof MissingVoiceError) return new JobError(TTS_ERRORS.missing, error.message);
  if (error instanceof CorruptVoiceError) return new JobError(TTS_ERRORS.corrupt, error.message);
  const message = error instanceof Error ? error.message : String(error);
  return new JobError(TTS_ERRORS.failed, message);
}
