import type { Cue, Track, Voice } from './media';
import type { WordRange } from './transcript';

/*
 * Interfaces de proveedores. Solo contratos: las implementaciones llegan en prompts posteriores.
 * Las funciones no se modelan con Zod; los datos que cruzan contextos (Cue, Track, Voice) sí.
 */

/** Contexto con el que un proveedor decide si puede actuar. */
export interface ProviderContext {
  videoId: string;
  /** Idioma preferido del usuario o de la interfaz (BCP 47). */
  preferredLang?: string;
}

/** Cues completos (archivo, pista descargada) o en vivo (p. ej. leídos del DOM mientras se reproduce). */
export type CueSource =
  | { mode: 'complete'; cues: Cue[] }
  | {
      mode: 'live';
      /** Recibe cada lote nuevo de cues; devuelve la función para cancelar la suscripción. */
      subscribe(cb: (cues: Cue[]) => void): () => void;
    };

export interface SubtitleProvider {
  readonly id: string;
  /** Mayor número = se prueba antes. */
  readonly priority: number;
  isAvailable(ctx: ProviderContext): Promise<boolean>;
  listTracks(videoId: string): Promise<Track[]>;
  /**
   * `signal` (opcional, añadido en el prompt 2) se aborta al agotar el tiempo o al cambiar de
   * vídeo/pista: el proveedor debe dejar de esperar y deshacer lo que haya tocado.
   */
  load(videoId: string, track: Track, signal?: AbortSignal): Promise<CueSource>;
}

export interface SpeechRequest {
  text: string;
  lang: string;
  voiceId?: string;
  /** Multiplicador de velocidad (1 = normal). */
  rate: number;
  pitch: number;
  /** 0..1 */
  volume: number;
}

/** Avisos opcionales durante una locución (prompt 7: resaltar la palabra que suena). */
export interface SpeechHooks {
  /** Empieza a sonar la palabra `word` del texto pedido. */
  onWord?: (word: WordRange) => void;
}

export interface SpeechProvider {
  readonly id: string;
  listVoices(): Promise<Voice[]>;
  /** Resuelve al terminar de hablar; rechaza con AbortError si `signal` se aborta. */
  speak(
    req: SpeechRequest,
    signal: AbortSignal,
    hooks?: SpeechHooks,
  ): Promise<{ durationMs: number }>;
  /** `voiceId` (opcional, prompt 3): la estimación se calibra por voz. */
  estimateDurationMs(text: string, rate: number, voiceId?: string): number;
  cancel(): void;
  /**
   * Opcional (prompt 6): empieza a preparar la locución por adelantado (síntesis neuronal).
   * Idempotente: el planificador puede pedir lo mismo varias veces.
   */
  prefetch?(req: SpeechRequest): void;
  /**
   * Opcional (prompt 6): duración real a `req.rate` si ya se sintetizó; `undefined` si aún no
   * se sabe (entonces vale `estimateDurationMs`).
   */
  measuredDurationMs?(req: SpeechRequest): number | undefined;
}

export type TranslationAvailability = 'ready' | 'downloadable' | 'no';

export interface TranslationProvider {
  readonly id: string;
  /**
   * Asíncrono porque las APIs reales (Translator API de Chrome) lo son.
   * Desviación consciente del borrador del prompt 1, que lo mostraba síncrono.
   */
  availability(from: string, to: string): Promise<TranslationAvailability>;
  translate(
    texts: string[],
    from: string,
    to: string,
    onProgress?: (done: number, total: number) => void,
  ): Promise<string[]>;
}
