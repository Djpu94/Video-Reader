import { z } from 'zod';
import { USER_LANG } from '../i18n';

export const SETTINGS_SCHEMA_VERSION = 3;

export const FitPolicySchema = z.enum(['speedup', 'pause', 'skip']);
export type FitPolicy = z.infer<typeof FitPolicySchema>;

/** Idioma (BCP 47) → id de voz. */
const VoiceByLangSchema = z.record(z.string(), z.string());

const TranslateSettingsSchema = z.object({
  enabled: z.boolean(),
  /** Idioma destino BCP 47. */
  target: z.string().min(2),
});

/** Reglas incluidas: se pueden desactivar o editar, no borrar. */
export const BUILTIN_FILTERS = ['sound-tags', 'emojis', 'acronyms'] as const;
export type BuiltinFilter = (typeof BUILTIN_FILTERS)[number];

/** Regla de texto: expresión regular (siempre global y Unicode) → reemplazo (admite $1...). */
export const FilterRuleSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().max(80),
  pattern: z.string().min(1).max(500),
  replacement: z.string().max(200),
  enabled: z.boolean(),
  caseSensitive: z.boolean(),
  builtin: z.enum(BUILTIN_FILTERS).optional(),
});
export type FilterRule = z.infer<typeof FilterRuleSchema>;

/** Pronunciación: cada aparición de `word` (palabra completa) se lee como `say`. */
export const DictionaryEntrySchema = z.object({
  id: z.string().min(1).max(64),
  word: z.string().trim().min(1).max(80),
  say: z.string().max(200),
  caseSensitive: z.boolean(),
});
export type DictionaryEntry = z.infer<typeof DictionaryEntrySchema>;

/** Ajustes de un canal que mandan sobre los generales al ver sus vídeos. */
export const ChannelProfileSchema = z.object({
  /** Nombre del canal al guardarlo (para las tarjetas). */
  name: z.string().max(200),
  voiceByLang: VoiceByLangSchema.optional(),
  speed: z.number().min(0.25).max(4).optional(),
  translate: TranslateSettingsSchema.optional(),
  updatedAt: z.number().int().nonnegative(),
});
export type ChannelProfile = z.infer<typeof ChannelProfileSchema>;

/**
 * Settings v2. Los campos de v1 viven en chrome.storage.sync bajo una sola clave (límite 8 KB);
 * los de v2 (listas que pueden crecer y lo propio de este equipo) en chrome.storage.local
 * (ver LOCAL_SETTING_KEYS). Para quien los usa es un solo objeto.
 *
 * Regla: los prompts siguientes solo agregan campos con migración (schemaVersion + 1).
 * v3 (prompt 11): mismos campos; la traducción al idioma de la persona pasa a estar activada.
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
  translate: TranslateSettingsSchema,
  // v2 (prompt 8): personalización de la lectura, en storage.local.
  /** Reglas de texto, en orden de aplicación. */
  filters: z.array(FilterRuleSchema).max(100),
  dictionary: z.array(DictionaryEntrySchema).max(500),
  /** Id del canal de YouTube (UC...) → perfil. */
  channelProfiles: z.record(z.string().min(1), ChannelProfileSchema),
  /** Leer solo si los subtítulos (CC) del reproductor están activados. */
  ccOnly: z.boolean(),
  /** Seguir leyendo con la pestaña en segundo plano y bajar la calidad del vídeo. */
  audioOnly: z.boolean(),
});
export type Settings = z.infer<typeof SettingsSchema>;

/** Campos que se guardan en chrome.storage.local (el resto, en sync). */
export const LOCAL_SETTING_KEYS = [
  'filters',
  'dictionary',
  'channelProfiles',
  'ccOnly',
  'audioOnly',
] as const satisfies readonly (keyof Settings)[];

/** Reglas incluidas por defecto. Las siglas se deletrean solo si la persona lo activa. */
export const DEFAULT_FILTERS: readonly FilterRule[] = [
  {
    id: 'sound-tags',
    builtin: 'sound-tags',
    label: 'Quitar [Música], [Aplausos] y notas ♪',
    pattern: '\\[[^\\]\\n]{1,40}\\]|[♪♫]+',
    replacement: '',
    enabled: true,
    caseSensitive: false,
  },
  {
    id: 'emojis',
    builtin: 'emojis',
    label: 'Quitar emojis',
    pattern: '\\p{Extended_Pictographic}(?:\\uFE0F|\\u200D\\p{Extended_Pictographic})*',
    replacement: '',
    enabled: true,
    caseSensitive: false,
  },
  {
    id: 'acronyms',
    builtin: 'acronyms',
    label: 'Deletrear siglas (ONU → O N U)',
    // Un espacio entre dos mayúsculas de una palabra de 2 a 4 mayúsculas.
    pattern: '(?<=(?<![\\p{L}\\p{N}])(?=\\p{Lu}{2,4}(?![\\p{L}\\p{N}]))\\p{Lu}{1,3})(?=\\p{Lu})',
    replacement: ' ',
    enabled: false,
    caseSensitive: true,
  },
];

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
  // Prompt 11: leer siempre en el idioma de la persona (el de Chrome); se puede cambiar.
  translate: { enabled: true, target: USER_LANG },
  filters: DEFAULT_FILTERS.map((rule) => ({ ...rule })),
  dictionary: [],
  channelProfiles: {},
  ccOnly: false,
  audioOnly: false,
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
