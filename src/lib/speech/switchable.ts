import type { SpeechHooks, SpeechRequest, Voice } from '../contracts';
import type { SchedulerSpeech } from '../playback/scheduler';

/** Delegado que permite cambiar de proveedor de voz sin recrear el planificador. */
export class SwitchableSpeech implements SchedulerSpeech {
  #current: SchedulerSpeech;

  constructor(initial: SchedulerSpeech) {
    this.#current = initial;
  }

  get id(): string {
    return this.#current.id;
  }

  use(next: SchedulerSpeech): void {
    this.#current.cancel();
    this.#current = next;
  }

  listVoices(): Promise<Voice[]> {
    return this.#current.listVoices();
  }
  speak(req: SpeechRequest, signal: AbortSignal, hooks?: SpeechHooks) {
    return this.#current.speak(req, signal, hooks);
  }
  estimateDurationMs(text: string, rate: number, voiceId?: string): number {
    return this.#current.estimateDurationMs(text, rate, voiceId);
  }
  resolveVoiceId(lang: string, preferredId?: string): string | undefined {
    return this.#current.resolveVoiceId?.(lang, preferredId);
  }
  // Opcionales: sin ellos el planificador no anticipa la síntesis ni usa la duración real.
  prefetch(req: SpeechRequest): void {
    this.#current.prefetch?.(req);
  }
  measuredDurationMs(req: SpeechRequest): number | undefined {
    return this.#current.measuredDurationMs?.(req);
  }
  cancel(): void {
    this.#current.cancel();
  }
}
