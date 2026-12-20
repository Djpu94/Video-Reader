import { browser } from 'wxt/browser';

/** Banderas de depuración en storage.local (las usan los E2E; no hay UI para ellas). */
export const DEBUG_STORAGE_KEY = 'lee-youtube:debug';

export interface DebugFlags {
  /** Usa la voz simulada en lugar de speechSynthesis (sin audio, tiempos estimados). */
  fakeSpeech?: boolean;
  /** Traducción simulada en el offscreen ("[es] texto"), sin modelos ni red. */
  fakeTranslation?: boolean;
}

export async function getDebugFlags(): Promise<DebugFlags> {
  try {
    const stored = await browser.storage.local.get(DEBUG_STORAGE_KEY);
    const value = stored[DEBUG_STORAGE_KEY];
    return typeof value === 'object' && value !== null ? (value as DebugFlags) : {};
  } catch {
    return {};
  }
}
