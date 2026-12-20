import type { SpeechHooks, SpeechProvider, SpeechRequest, Voice } from '../contracts';
import { abortError } from '../util/async';
import { DurationEstimator } from './estimator';
import { pickVoice, toVoice, usableSystemVoices } from './voices';
import { wordAt } from './words';

export class NoVoiceError extends Error {
  constructor(lang: string) {
    super(`No hay voz local para "${lang}"`);
    this.name = 'NoVoiceError';
  }
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/**
 * Voces locales del sistema con `speechSynthesis` (corre en el content script).
 * Solo `localService === true` y sin las "Google ..." (remotas).
 */
export class SystemSpeechProvider implements SpeechProvider {
  readonly id = 'system';
  readonly estimator: DurationEstimator;
  readonly #synth: SpeechSynthesis;
  #ready: Promise<void> | undefined;

  constructor(synth: SpeechSynthesis = speechSynthesis, estimator = new DurationEstimator()) {
    this.#synth = synth;
    this.estimator = estimator;
  }

  /** getVoices() viene vacío hasta el primer `voiceschanged`. */
  #voicesReady(): Promise<void> {
    this.#ready ??= new Promise<void>((resolve) => {
      if (this.#synth.getVoices().length) return resolve();
      const done = () => {
        clearTimeout(timer);
        this.#synth.removeEventListener('voiceschanged', done);
        resolve();
      };
      const timer = setTimeout(done, 3_000);
      this.#synth.addEventListener('voiceschanged', done);
    });
    return this.#ready;
  }

  #usable(): SpeechSynthesisVoice[] {
    return usableSystemVoices(this.#synth.getVoices());
  }

  async listVoices(): Promise<Voice[]> {
    await this.#voicesReady();
    return this.#usable().map(toVoice);
  }

  /** Id de la voz que se usaría para `lang` (para estimar con la calibración correcta). */
  resolveVoiceId(lang: string, preferredId?: string): string | undefined {
    return pickVoice(this.#usable(), lang, preferredId)?.voiceURI;
  }

  estimateDurationMs(text: string, rate: number, voiceId?: string): number {
    return this.estimator.estimate(text, rate, voiceId);
  }

  async speak(
    req: SpeechRequest,
    signal: AbortSignal,
    hooks?: SpeechHooks,
  ): Promise<{ durationMs: number }> {
    if (signal.aborted) throw abortError();
    await this.#voicesReady();
    if (signal.aborted) throw abortError();
    const voice = pickVoice(this.#usable(), req.lang, req.voiceId);
    if (!voice) throw new NoVoiceError(req.lang);

    const utterance = new SpeechSynthesisUtterance(req.text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = clamp(req.rate, 0.1, 10);
    utterance.pitch = clamp(req.pitch, 0, 2);
    utterance.volume = clamp(req.volume, 0, 1);
    const { onWord } = hooks ?? {};
    if (onWord) {
      utterance.onboundary = (event) => {
        if (event.name !== 'word') return;
        // Algunas voces no dan charLength: se completa con la palabra del texto.
        const word =
          event.charLength > 0
            ? { charIndex: event.charIndex, charLength: event.charLength }
            : wordAt(req.text, event.charIndex);
        if (word) onWord(word);
      };
    }

    return new Promise((resolve, reject) => {
      let startedAt: number | undefined;
      const queuedAt = performance.now();
      const onAbort = () => {
        this.#synth.cancel();
        reject(abortError());
      };
      signal.addEventListener('abort', onAbort, { once: true });
      utterance.onstart = () => {
        startedAt = performance.now();
      };
      utterance.onend = () => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) return;
        const durationMs = performance.now() - (startedAt ?? queuedAt);
        this.estimator.record(req.text, utterance.rate, durationMs, voice.voiceURI);
        resolve({ durationMs });
      };
      utterance.onerror = (event) => {
        signal.removeEventListener('abort', onAbort);
        if (event.error === 'interrupted' || event.error === 'canceled') reject(abortError());
        else reject(new Error(`speechSynthesis: ${event.error}`));
      };
      // Una locución anterior colgada bloquearía la cola.
      if (this.#synth.speaking || this.#synth.pending) this.#synth.cancel();
      this.#synth.speak(utterance);
    });
  }

  cancel(): void {
    this.#synth.cancel();
  }
}
