import { z } from 'zod';

export const SETTINGS_SCHEMA_VERSION = 1;

export const FitPolicySchema = z.enum(['speedup', 'pause', 'skip']);
export type FitPolicy = z.infer<typeof FitPolicySchema>;

/** Idioma (BCP 47) → id de voz. */
const VoiceByLangSchema = z.record(z.string(), z.string());

/**
 * Settings v1. Vive en chrome.storage.sync bajo una sola clave (límite 8 KB por clave):
 * nada de listas largas aquí; esas van a chrome.storage.local.
 *
 * Regla: los prompts siguientes solo agregan campos opcionales con migración (schemaVersion + 1).
 */
export const SettingsSchema = z.object({
  schemaVersion: z.literal(SETTINGS_SCHEMA_VERSION),
  enabled: z.boolean(),
  /** Multiplicador de velocidad de la voz. */
  speed: z.number().min(0.25).max(4),
  pitch: z.number().min(0).max(2),
  volume: z.number().min(0).max(1),
  voiceByLang: VoiceByLangSchema,
  favoriteVoiceByLang: VoiceByLangSchema,
  /** Qué hacer si la locución no cabe en la duración del cue. */
  fitPolicy: FitPolicySchema,
  /** Desplazamiento global de los subtítulos (positivo = más tarde). */
  offsetMs: z.number().int().min(-10_000).max(10_000),
  /** Cuánto antes del cue se empieza a preparar/hablar. */
  leadMs: z.number().int().min(0).max(5_000),
  /** Bajar el volumen del vídeo mientras se habla. */
  ducking: z.boolean(),
  /** Silenciar el audio original (modo doblaje). */
  dubbing: z.boolean(),
  translate: z.object({
    enabled: z.boolean(),
    /** Idioma destino BCP 47. */
    target: z.string().min(2),
  }),
});
export type Settings = z.infer<typeof SettingsSchema>;

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  schemaVersion: SETTINGS_SCHEMA_VERSION,
  enabled: true,
  speed: 1,
  pitch: 1,
  volume: 1,
  voiceByLang: {},
  favoriteVoiceByLang: {},
  fitPolicy: 'speedup',
  offsetMs: 0,
  leadMs: 150,
  ducking: true,
  dubbing: false,
  translate: { enabled: false, target: 'es' },
}) as Settings;

/** Rango que la persona ajusta en la UI y con los atajos (más estrecho que el schema). */
export interface UserRange {
  readonly min: number;
  readonly max: number;
  readonly step: number;
  /** Marcas etiquetadas bajo la barra. */
  readonly ticks?: readonly number[];
}

/** Única fuente de los rangos de popup, opciones y atajos de teclado. */
export const USER_RANGES = {
  speed: { min: 0.5, max: 3, step: 0.1, ticks: [0.5, 1, 1.5, 2, 2.5, 3] },
  pitch: { min: 0.5, max: 1.5, step: 0.1 },
  volume: { min: 0, max: 1, step: 0.05 },
  offsetMs: { min: -5_000, max: 5_000, step: 100, ticks: [-5_000, -2_500, 0, 2_500, 5_000] },
  leadMs: { min: 0, max: 1_000, step: 50 },
} as const satisfies Record<string, UserRange>;

/** Cambio parcial: los objetos anidados (translate) también se pueden dar parcialmente. */
export type SettingsPatch = Partial<Omit<Settings, 'schemaVersion' | 'translate'>> & {
  translate?: Partial<Settings['translate']>;
};
