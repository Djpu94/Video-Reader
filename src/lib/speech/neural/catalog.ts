import { z } from 'zod';
import type { Voice } from '../../contracts';
import bundledCatalog from './catalog.json';

/*
 * Catálogo de voces neuronales (Piper) incluido en la extensión. Cada archivo lleva su URL fija
 * (revisión concreta del repositorio de voces), su tamaño y su SHA-256: lo descargado solo se
 * usa si coincide. Los datos del fonemizador (eSpeak NG) se comparten entre todas las voces.
 */

const RemoteFileSchema = z.object({
  url: z.url(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  sizeBytes: z.number().int().positive(),
});
export type RemoteFile = z.infer<typeof RemoteFileSchema>;

const NeuralVoiceEntrySchema = z.object({
  id: z.string().startsWith('piper:'),
  name: z.string().min(1),
  /** BCP 47. */
  lang: z.string().min(2),
  model: RemoteFileSchema,
  config: RemoteFileSchema,
});
export type NeuralVoiceEntry = z.infer<typeof NeuralVoiceEntrySchema>;

const NeuralCatalogSchema = z.object({
  source: z.string(),
  phonemizerData: RemoteFileSchema,
  voices: z.array(NeuralVoiceEntrySchema).min(1),
});
export type NeuralCatalog = z.infer<typeof NeuralCatalogSchema>;

/** El catálogo va dentro de la extensión: si no valida, es un bug de la build. */
export const NEURAL_CATALOG: NeuralCatalog = NeuralCatalogSchema.parse(bundledCatalog);

export const NEURAL_PROVIDER_ID = 'piper';

export function isNeuralVoiceId(voiceId: string | undefined): voiceId is string {
  return voiceId?.startsWith(`${NEURAL_PROVIDER_ID}:`) ?? false;
}

export function findNeuralVoice(
  voiceId: string,
  catalog: NeuralCatalog = NEURAL_CATALOG,
): NeuralVoiceEntry | undefined {
  return catalog.voices.find((voice) => voice.id === voiceId);
}

/** Bytes a descargar para una voz (sin los datos compartidos del fonemizador). */
export function voiceDownloadBytes(entry: NeuralVoiceEntry): number {
  return entry.model.sizeBytes + entry.config.sizeBytes;
}

export function toNeuralVoice(entry: NeuralVoiceEntry, installed: boolean): Voice {
  return {
    id: entry.id,
    name: entry.name,
    lang: entry.lang,
    providerId: NEURAL_PROVIDER_ID,
    quality: 'neural',
    installed,
    sizeBytes: voiceDownloadBytes(entry),
  };
}
