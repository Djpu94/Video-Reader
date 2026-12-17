/*
 * Detección de idioma con la API LanguageDetector de Chrome (Built-in AI, Chrome 138+).
 * Solo se usa cuando la pista no trae metadatos de idioma (proveedor DOM, archivos).
 */

interface DetectionResult {
  detectedLanguage: string;
  confidence: number;
}
interface LanguageDetectorInstance {
  detect(text: string): Promise<DetectionResult[]>;
  destroy?(): void;
}
interface LanguageDetectorStatic {
  availability(): Promise<'unavailable' | 'downloadable' | 'downloading' | 'available'>;
  create(): Promise<LanguageDetectorInstance>;
}

export const UNKNOWN_LANG = 'und';

/** Idioma BCP 47 más probable, o undefined si la API no existe, no está lista o duda. */
export async function detectLanguage(
  text: string,
  scope: object = globalThis,
  minConfidence = 0.5,
): Promise<string | undefined> {
  const api = (scope as { LanguageDetector?: LanguageDetectorStatic }).LanguageDetector;
  if (!api || !text.trim()) return undefined;
  try {
    if ((await api.availability()) === 'unavailable') return undefined;
    const detector = await api.create();
    try {
      const [top] = await detector.detect(text.slice(0, 2_000));
      if (!top || top.detectedLanguage === UNKNOWN_LANG || top.confidence < minConfidence) {
        return undefined;
      }
      return top.detectedLanguage;
    } finally {
      detector.destroy?.();
    }
  } catch {
    return undefined; // p. ej. el modelo exige descarga con activación del usuario
  }
}
