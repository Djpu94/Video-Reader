import type { SpeechProvider, SpeechRequest, Voice } from '../contracts';
import { abortError } from '../util/async';
import { DurationEstimator } from './estimator';

/**
 * Voz simulada: "habla" durante la duración estimada sin producir audio. Para tests y para los
 * E2E (se activa con la clave de depuración `lee-youtube:debug` en storage.local).
 */
export class FakeSpeechProvider implements SpeechProvider {
  readonly id = 'fake';
  readonly estimator = new DurationEstimator();
  #controllers = new Set<AbortController>();

  async listVoices(): Promise<Voice[]> {
    return [
      {
        id: 'fake',
        name: 'Fake',
        lang: 'en',
        providerId: 'fake',
        quality: 'system',
        installed: true,
      },
    ];
  }

  estimateDurationMs(text: string, rate: number, voiceId?: string): number {
    return this.estimator.estimate(text, rate, voiceId);
  }

  speak(req: SpeechRequest, signal: AbortSignal): Promise<{ durationMs: number }> {
    if (signal.aborted) return Promise.reject(abortError());
    const durationMs = this.estimateDurationMs(req.text, req.rate);
    const inner = new AbortController();
    this.#controllers.add(inner);
    return new Promise((resolve, reject) => {
      const stop = () => {
        clearTimeout(timer);
        this.#controllers.delete(inner);
        reject(abortError());
      };
      const timer = setTimeout(() => {
        this.#controllers.delete(inner);
        signal.removeEventListener('abort', stop);
        resolve({ durationMs });
      }, durationMs);
      signal.addEventListener('abort', stop, { once: true });
      inner.signal.addEventListener('abort', stop, { once: true });
    });
  }

  cancel(): void {
    for (const c of this.#controllers) c.abort();
  }
}
