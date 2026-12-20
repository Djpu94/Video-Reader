import type { TranslationAvailability } from '../contracts';
import { baseLang } from './langs';
import type { PreparableProvider } from './service';

/**
 * Traducción simulada para los E2E (bandera de depuración `fakeTranslation`): "[es] texto".
 * Sin red ni modelos; cuenta cuántas frases tradujo de verdad (para comprobar la caché).
 */
export class FakeTranslationProvider implements PreparableProvider {
  readonly id = 'fake';
  translated = 0;

  constructor(private readonly delayMs = 30) {}

  async availability(from: string, to: string): Promise<TranslationAvailability> {
    return baseLang(from) === baseLang(to) ? 'no' : 'ready';
  }

  async translate(texts: string[], _from: string, to: string): Promise<string[]> {
    await new Promise((r) => setTimeout(r, this.delayMs));
    this.translated += texts.length;
    return texts.map((t) => `[${baseLang(to)}] ${t}`);
  }
}
