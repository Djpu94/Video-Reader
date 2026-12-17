/**
 * Estimador de duración de locución por voz. Arranca con caracteres por segundo (a velocidad 1)
 * y se calibra con lo que tardan de verdad las frases leídas (media móvil exponencial).
 */
export interface EstimatorOptions {
  /** Caracteres por segundo iniciales a velocidad 1. */
  initialCps?: number;
  /** Retardo fijo de arranque de la voz (ms). */
  overheadMs?: number;
  /** Peso de cada medición nueva (0..1). */
  alpha?: number;
  /** Frases más cortas no calibran (el retardo fijo domina). */
  minCalibrationChars?: number;
}

const DEFAULT_KEY = '*';
const charCount = (text: string) => text.replace(/\s+/g, ' ').trim().length;

export class DurationEstimator {
  readonly #cps = new Map<string, number>();
  readonly #opts: Required<EstimatorOptions>;

  constructor(opts: EstimatorOptions = {}) {
    this.#opts = {
      initialCps: 15,
      overheadMs: 120,
      alpha: 0.3,
      minCalibrationChars: 12,
      ...opts,
    };
  }

  /** Caracteres por segundo (a velocidad 1) de la voz. */
  cps(voiceId: string = DEFAULT_KEY): number {
    return this.#cps.get(voiceId) ?? this.#cps.get(DEFAULT_KEY) ?? this.#opts.initialCps;
  }

  estimate(text: string, rate: number, voiceId?: string): number {
    const chars = charCount(text);
    if (!chars) return 0;
    const r = rate > 0 ? rate : 1;
    return Math.round(this.#opts.overheadMs + (chars / (this.cps(voiceId) * r)) * 1000);
  }

  /** Registra una locución completa (no interrumpida). */
  record(text: string, rate: number, durationMs: number, voiceId: string = DEFAULT_KEY): void {
    const chars = charCount(text);
    const speaking = durationMs - this.#opts.overheadMs;
    if (chars < this.#opts.minCalibrationChars || speaking <= 0 || rate <= 0) return;
    const observed = Math.min(40, Math.max(4, chars / (speaking / 1000) / rate));
    const prev = this.cps(voiceId);
    this.#cps.set(voiceId, prev + this.#opts.alpha * (observed - prev));
  }
}
