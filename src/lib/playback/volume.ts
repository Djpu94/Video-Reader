import type { MediaLike } from './media';

export interface VolumeOptions {
  /** Bajar el volumen del vídeo mientras habla la voz. */
  ducking: boolean;
  /** Modo doblaje: el vídeo en silencio mientras la lectura está activa. */
  dubbing: boolean;
  /** Fracción del volumen original durante el ducking. */
  duckLevel?: number;
}

const EPS = 1e-6;

/**
 * Controla el volumen del vídeo. Guarda el volumen y el mute originales y, al `restore()`, los deja
 * exactamente igual. Si el usuario (o YouTube) cambia el volumen mientras tanto, ese pasa a ser el
 * nuevo original.
 */
export class VolumeController {
  #base: { volume: number; muted: boolean };
  #expected: { volume: number; muted: boolean };
  #speaking = false;
  #opts: Required<VolumeOptions>;
  #active = true;
  readonly #onChange = () => this.#adoptExternalChange();

  constructor(
    private readonly media: MediaLike,
    opts: VolumeOptions,
  ) {
    this.#opts = { duckLevel: 0.3, ...opts };
    this.#base = { volume: media.volume, muted: media.muted };
    this.#expected = { ...this.#base };
    media.addEventListener('volumechange', this.#onChange);
    this.#apply();
  }

  get original(): { volume: number; muted: boolean } {
    return { ...this.#base };
  }

  setOptions(opts: Partial<VolumeOptions>): void {
    this.#opts = { ...this.#opts, ...opts };
    this.#apply();
  }

  setSpeaking(speaking: boolean): void {
    if (this.#speaking === speaking) return;
    this.#speaking = speaking;
    this.#apply();
  }

  /** Devuelve el volumen y el mute originales y deja de controlar. */
  restore(): void {
    if (!this.#active) return;
    this.#active = false;
    this.media.removeEventListener('volumechange', this.#onChange);
    this.media.volume = this.#base.volume;
    this.media.muted = this.#base.muted;
  }

  #target() {
    const { volume, muted } = this.#base;
    if (this.#opts.dubbing) return { volume, muted: true };
    if (this.#opts.ducking && this.#speaking)
      return { volume: volume * this.#opts.duckLevel, muted };
    return { volume, muted };
  }

  #apply() {
    if (!this.#active) return;
    const t = this.#target();
    this.#expected = t;
    if (Math.abs(this.media.volume - t.volume) > EPS) this.media.volume = t.volume;
    if (this.media.muted !== t.muted) this.media.muted = t.muted;
  }

  #adoptExternalChange() {
    if (!this.#active) return;
    const { volume, muted } = this.media;
    const sameVolume = Math.abs(volume - this.#expected.volume) <= EPS;
    if (sameVolume && muted === this.#expected.muted) return; // nuestro propio cambio
    this.#base = {
      // Lo que el usuario pone es el nuevo volumen base (si hay ducking, se vuelve a bajar).
      volume: sameVolume ? this.#base.volume : volume,
      muted: this.#opts.dubbing ? this.#base.muted : muted,
    };
    this.#apply();
  }
}
