import { z } from 'zod';
import type { Voice } from '../../contracts';
import bundledCatalog from './catalog.json';

/*
 * Catálogo de voces neuronales incluido en la extensión: Piper (una voz = un modelo) y, desde el
 * prompt 11, Kokoro-82M (un modelo compartido + un vector de estilo por voz). Cada archivo lleva
 * su URL fija (revisión concreta del repositorio), su tamaño y su SHA-256: lo descargado solo se
 * usa si coincide. Los datos del fonemizador (eSpeak NG) se comparten entre todas las voces.
 */

const RemoteFileSchema = z.object({
  url: z.url(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  sizeBytes: z.number().int().positive(),
});
export type RemoteFile = z.infer<typeof RemoteFileSchema>;

const PiperVoiceEntrySchema = z.object({
  engine: z.literal('piper'),
  id: z.string().startsWith('piper:'),
  name: z.string().min(1),
  /** BCP 47. */
  lang: z.string().min(2),
  model: RemoteFileSchema,
  config: RemoteFileSchema,
});
export type PiperVoiceEntry = z.infer<typeof PiperVoiceEntrySchema>;

const KokoroVoiceEntrySchema = z.object({
  engine: z.literal('kokoro'),
  id: z.string().startsWith('kokoro:'),
  name: z.string().min(1),
  lang: z.string().min(2),
  /** Voz de eSpeak NG con la que se sacan los fonemas. */
  espeak: z.string().min(1),
  /** Vectores de estilo de la voz (float32, 510 × 256). */
  style: RemoteFileSchema,
});
export type KokoroVoiceEntry = z.infer<typeof KokoroVoiceEntrySchema>;

const NeuralVoiceEntrySchema = z.discriminatedUnion('engine', [
  PiperVoiceEntrySchema,
  KokoroVoiceEntrySchema,
]);
export type NeuralVoiceEntry = z.infer<typeof NeuralVoiceEntrySchema>;
export type NeuralEngine = NeuralVoiceEntry['engine'];

const NeuralCatalogSchema = z.object({
  source: z.string(),
  phonemizerData: RemoteFileSchema,
  /** Modelo Kokoro compartido por todas sus voces. */
  kokoro: z.object({ source: z.string(), model: RemoteFileSchema }),
  voices: z.array(NeuralVoiceEntrySchema).min(1),
});
export type NeuralCatalog = z.infer<typeof NeuralCatalogSchema>;

/** El catálogo va dentro de la extensión: si no valida, es un bug de la build. */
export const NEURAL_CATALOG: NeuralCatalog = NeuralCatalogSchema.parse(bundledCatalog);

const NEURAL_PREFIXES = ['piper:', 'kokoro:'] as const;

export function isNeuralVoiceId(voiceId: string | undefined): voiceId is string {
  return NEURAL_PREFIXES.some((prefix) => voiceId?.startsWith(prefix) ?? false);
}

export const isKokoroVoiceId = (voiceId: string | undefined): voiceId is string =>
  voiceId?.startsWith('kokoro:') ?? false;

export function findNeuralVoice(
  voiceId: string,
  catalog: NeuralCatalog = NEURAL_CATALOG,
): NeuralVoiceEntry | undefined {
  return catalog.voices.find((voice) => voice.id === voiceId);
}

/** Archivos propios de la voz (sin los compartidos). */
export function ownFiles(entry: NeuralVoiceEntry): RemoteFile[] {
  return entry.engine === 'piper' ? [entry.model, entry.config] : [entry.style];
}

/** Archivos compartidos que la voz necesita: el fonemizador y, en Kokoro, su modelo. */
export function sharedFiles(entry: NeuralVoiceEntry, catalog = NEURAL_CATALOG): RemoteFile[] {
  return entry.engine === 'kokoro'
    ? [catalog.kokoro.model, catalog.phonemizerData]
    : [catalog.phonemizerData];
}

/**
 * Bytes a descargar para una voz sin nada instalado (sin los datos del fonemizador, que se
 * comparten con todas). En Kokoro incluye el modelo, que solo se baja con la primera voz.
 */
export function voiceDownloadBytes(entry: NeuralVoiceEntry, catalog = NEURAL_CATALOG): number {
  const own = ownFiles(entry).reduce((sum, file) => sum + file.sizeBytes, 0);
  return entry.engine === 'kokoro' ? own + catalog.kokoro.model.sizeBytes : own;
}

export function toNeuralVoice(
  entry: NeuralVoiceEntry,
  installed: boolean,
  catalog = NEURAL_CATALOG,
): Voice {
  return {
    id: entry.id,
    name: entry.engine === 'kokoro' ? `${entry.name} · Kokoro` : entry.name,
    lang: entry.lang,
    providerId: entry.engine,
    quality: 'neural',
    installed,
    sizeBytes: voiceDownloadBytes(entry, catalog),
  };
}

/** Voces Kokoro del idioma (base) de `lang`, en el orden del catálogo (la primera, la mejor). */
export function kokoroVoicesFor(lang: string, catalog = NEURAL_CATALOG): KokoroVoiceEntry[] {
  const base = lang.toLowerCase().split(/[-_]/)[0];
  return catalog.voices.filter(
    (voice): voice is KokoroVoiceEntry =>
      voice.engine === 'kokoro' && voice.lang.toLowerCase().split('-')[0] === base,
  );
}
