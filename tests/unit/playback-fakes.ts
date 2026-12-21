import type { Cue, SpeechHooks, SpeechRequest, Voice } from '@/lib/contracts';
import type { AdSignal, MediaLike } from '@/lib/playback/media';
import type { SchedulerSettings, SchedulerSpeech } from '@/lib/playback/scheduler';
import { abortError } from '@/lib/util/async';

/** <video> falso: el tiempo solo avanza con `step()` (junto con los timers falsos de Vitest). */
export class FakeMedia extends EventTarget implements MediaLike {
  currentTime = 0;
  paused = true;
  seeking = false;
  ended = false;
  #rate = 1;
  #volume = 0.8;
  #muted = false;
  pauseCalls = 0;
  playCalls = 0;

  get playbackRate() {
    return this.#rate;
  }
  set playbackRate(v: number) {
    this.#rate = v;
    this.emit('ratechange');
  }
  get volume() {
    return this.#volume;
  }
  set volume(v: number) {
    this.#volume = v;
    this.emit('volumechange');
  }
  get muted() {
    return this.#muted;
  }
  set muted(v: boolean) {
    this.#muted = v;
    this.emit('volumechange');
  }
  play() {
    this.playCalls++;
    if (!this.paused) return;
    this.paused = false;
    this.emit('play');
  }
  pause() {
    this.pauseCalls++;
    if (this.paused) return;
    this.paused = true;
    this.emit('pause');
  }
  emit(type: string) {
    this.dispatchEvent(new Event(type));
  }
  get ms() {
    return Math.round(this.currentTime * 1000);
  }
  seek(ms: number) {
    this.seeking = true;
    this.emit('seeking');
    this.currentTime = ms / 1000;
    this.seeking = false;
    this.emit('seeked');
  }
}

export class FakeAds implements AdSignal {
  showing = false;
  readonly #cbs = new Set<(s: boolean) => void>();
  isShowing() {
    return this.showing;
  }
  subscribe(cb: (s: boolean) => void) {
    this.#cbs.add(cb);
    return () => this.#cbs.delete(cb);
  }
  set(showing: boolean) {
    this.showing = showing;
    for (const cb of this.#cbs) cb(showing);
  }
}

/** Voz falsa: tarda exactamente lo que estima (`msPerChar` a velocidad 1). */
export class FakeSpeech implements SchedulerSpeech {
  readonly id = 'test';
  readonly requests: SpeechRequest[] = [];
  readonly log: string[] = [];
  active: SpeechRequest | undefined;
  /** Avisos de la última locución (para emitir palabras desde el test). */
  hooks: SpeechHooks | undefined;
  cancels = 0;
  constructor(public msPerChar = 50) {}
  async listVoices(): Promise<Voice[]> {
    return [];
  }
  resolveVoiceId(lang: string, preferredId?: string) {
    return preferredId ?? `voice-${lang}`;
  }
  estimateDurationMs(text: string, rate: number) {
    return Math.round((text.length * this.msPerChar) / rate);
  }
  speak(req: SpeechRequest, signal: AbortSignal, hooks?: SpeechHooks) {
    this.requests.push(req);
    this.hooks = hooks;
    this.log.push(`start ${req.text}`);
    this.active = req;
    return new Promise<{ durationMs: number }>((resolve, reject) => {
      const ms = this.estimateDurationMs(req.text, req.rate);
      const timer = setTimeout(() => {
        this.active = undefined;
        this.log.push(`end ${req.text}`);
        resolve({ durationMs: ms });
      }, ms);
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        if (this.active === req) this.active = undefined;
        this.log.push(`abort ${req.text}`);
        reject(abortError());
      });
    });
  }
  cancel() {
    this.cancels++;
  }
}

export const SETTINGS: SchedulerSettings = {
  speed: 1,
  pitch: 1,
  volume: 1,
  fitPolicy: 'speedup',
  offsetMs: 0,
  leadMs: 0,
  ducking: true,
  dubbing: false,
  voiceByLang: {},
  favoriteVoiceByLang: {},
};

export function cue(id: string, startMs: number, endMs: number, text = id): Cue {
  return { id, startMs, endMs, text, lang: 'en', source: 'manual' };
}
