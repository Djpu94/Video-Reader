import type { SpeechHooks, SpeechRequest, Voice } from '../../contracts';
import { jobId, runOffscreenJob } from '../../offscreen/client';
import { JobError } from '../../offscreen/jobs';
import type { SchedulerSpeech } from '../../playback/scheduler';
import { abortError } from '../../util/async';
import { playWordTimeline } from '../words';
import { isNeuralVoiceId, NEURAL_CATALOG, toNeuralVoice } from './catalog';
import { TTS_ERRORS, type TtsChunk, TtsChunkSchema, type TtsPayload } from './protocol';

/*
 * Voz del content script: las voces "Natural" (Piper) se sintetizan y suenan en el documento
 * offscreen; el resto, y cualquier fallo de una voz natural, van a la voz del sistema. Así el
 * planificador nunca se queda sin voz.
 */

export type RunTtsJob = (
  payload: TtsPayload,
  onChunk: (chunk: TtsChunk) => void,
  signal?: AbortSignal,
) => Promise<void>;

/** Trabajo `tts` real: content script → SW → documento offscreen. */
export const runTtsJobOffscreen: RunTtsJob = (payload, onChunk, signal) =>
  runOffscreenJob(
    { kind: 'tts', id: jobId('tts'), payload },
    {
      ...(signal ? { signal } : {}),
      onChunk: (raw) => {
        const chunk = TtsChunkSchema.safeParse(raw);
        if (chunk.success) onChunk(chunk.data);
      },
    },
  );

export type NeuralFailureReason = 'missing' | 'corrupt' | 'failed';

export interface NeuralFailure {
  voiceId: string;
  reason: NeuralFailureReason;
  message: string;
}

export interface NeuralSpeechDeps {
  system: SchedulerSpeech;
  runJob: RunTtsJob;
  /** Una voz natural no se pudo usar: a partir de ahora suena la del sistema. */
  onFallback?: (failure: NeuralFailure) => void;
  /** Empieza a sonar una frase natural: ms desde que se pidió (latencia percibida). */
  onAudioStart?: (latencyMs: number, req: SpeechRequest) => void;
  logger?: Pick<Console, 'warn'>;
}

interface Measured {
  durationMs: number;
  synthRate: number;
}

const MAX_MEASURED = 200;

const FAILURE_BY_CODE: Record<string, NeuralFailureReason> = {
  [TTS_ERRORS.missing]: 'missing',
  [TTS_ERRORS.corrupt]: 'corrupt',
  [TTS_ERRORS.failed]: 'failed',
};

export class NeuralSpeech implements SchedulerSpeech {
  readonly id = 'neural';
  readonly #deps: NeuralSpeechDeps;
  readonly #measured = new Map<string, Measured>();
  readonly #inFlight = new Set<string>();
  /** Voces naturales que fallaron: se usa la del sistema hasta `retryFailedVoices()`. */
  readonly #failed = new Set<string>();

  constructor(deps: NeuralSpeechDeps) {
    this.#deps = deps;
  }

  async listVoices(): Promise<Voice[]> {
    const system = await this.#deps.system.listVoices();
    const neural = NEURAL_CATALOG.voices.map((entry) =>
      toNeuralVoice(entry, !this.#failed.has(entry.id)),
    );
    return [...system, ...neural];
  }

  resolveVoiceId(lang: string, preferredId?: string): string | undefined {
    if (this.#isUsable(preferredId)) return preferredId;
    const systemPreferred = isNeuralVoiceId(preferredId) ? undefined : preferredId;
    return this.#deps.system.resolveVoiceId?.(lang, systemPreferred) ?? systemPreferred;
  }

  estimateDurationMs(text: string, rate: number, voiceId?: string): number {
    const systemVoice = isNeuralVoiceId(voiceId) ? undefined : voiceId;
    return this.#deps.system.estimateDurationMs(text, rate, systemVoice);
  }

  measuredDurationMs(req: SpeechRequest): number | undefined {
    if (!this.#isUsable(req.voiceId)) return undefined;
    const measured = this.#measured.get(clipKey(req.voiceId, req.text));
    return measured && (measured.durationMs * measured.synthRate) / req.rate;
  }

  prefetch(req: SpeechRequest): void {
    const { voiceId } = req;
    if (!this.#isUsable(voiceId)) return;
    const key = clipKey(voiceId, req.text);
    if (this.#measured.has(key) || this.#inFlight.has(key)) return;
    this.#inFlight.add(key);
    this.#deps
      .runJob({ op: 'synthesize', voiceId, text: req.text, rate: req.rate }, (chunk) => {
        if (chunk.kind === 'synthesized') this.#remember(key, chunk);
      })
      .catch((error: unknown) => this.#onError(voiceId, error))
      .finally(() => this.#inFlight.delete(key));
  }

  async speak(
    req: SpeechRequest,
    signal: AbortSignal,
    hooks?: SpeechHooks,
  ): Promise<{ durationMs: number }> {
    const { voiceId } = req;
    if (!this.#isUsable(voiceId)) {
      return this.#deps.system.speak(this.#toSystem(req), signal, hooks);
    }
    const started = performance.now();
    // Sin eventos de palabra en Piper: se estiman con la duración real del clip.
    const words = new AbortController();
    try {
      await this.#deps.runJob(
        { op: 'speak', voiceId, text: req.text, rate: req.rate, volume: req.volume },
        (chunk) => {
          if (chunk.kind !== 'started') return;
          this.#deps.onAudioStart?.(performance.now() - started, req);
          if (hooks?.onWord)
            playWordTimeline(req.text, chunk.durationMs, hooks.onWord, words.signal);
        },
        signal,
      );
      return { durationMs: performance.now() - started };
    } catch (error) {
      if (signal.aborted) throw abortError();
      this.#onError(voiceId, error);
      return this.#deps.system.speak(this.#toSystem(req), signal, hooks);
    } finally {
      words.abort();
    }
  }

  cancel(): void {
    // Las locuciones naturales se cortan con su AbortSignal (cierra el trabajo del offscreen).
    this.#deps.system.cancel();
  }

  /** Tras cambiar de voz o descargar una: volver a intentar las naturales que fallaron. */
  retryFailedVoices(): void {
    this.#failed.clear();
  }

  #isUsable(voiceId: string | undefined): voiceId is string {
    return isNeuralVoiceId(voiceId) && !this.#failed.has(voiceId);
  }

  #toSystem(req: SpeechRequest): SpeechRequest {
    const { voiceId: _neural, ...rest } = req;
    const voiceId = this.resolveVoiceId(
      req.lang,
      isNeuralVoiceId(req.voiceId) ? undefined : req.voiceId,
    );
    return voiceId ? { ...rest, voiceId } : rest;
  }

  #remember(key: string, measured: Measured) {
    if (this.#measured.size >= MAX_MEASURED) this.#measured.clear();
    this.#measured.set(key, { durationMs: measured.durationMs, synthRate: measured.synthRate });
  }

  /** Fallos de la voz (no instalada, dañada, el motor): se deja de usar y se avisa una vez. */
  #onError(voiceId: string, error: unknown) {
    const reason = error instanceof JobError ? FAILURE_BY_CODE[error.code] : undefined;
    if (!reason) {
      // Corte de la conexión con el offscreen u otro fallo pasajero: solo esta frase.
      this.#deps.logger?.warn('[Lee YouTube voz neuronal] fallo pasajero', error);
      return;
    }
    if (this.#failed.has(voiceId)) return;
    this.#failed.add(voiceId);
    const message = error instanceof Error ? error.message : String(error);
    this.#deps.logger?.warn('[Lee YouTube voz neuronal] uso la voz del sistema:', message);
    this.#deps.onFallback?.({ voiceId, reason, message });
  }
}

const clipKey = (voiceId: string, text: string) => `${voiceId}|${text}`;
