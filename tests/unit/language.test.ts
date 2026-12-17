import { describe, expect, it, vi } from 'vitest';
import { detectLanguage } from '@/lib/subtitles/language';
import { describeSubtitles } from '@/lib/ui/subtitles-summary';

function scope(
  results: { detectedLanguage: string; confidence: number }[],
  availability = 'available',
) {
  const destroy = vi.fn();
  return {
    destroy,
    LanguageDetector: {
      availability: async () => availability,
      create: async () => ({ detect: async () => results, destroy }),
    },
  };
}

describe('detectLanguage', () => {
  it('devuelve el idioma más probable si supera la confianza mínima', async () => {
    const s = scope([{ detectedLanguage: 'es', confidence: 0.93 }]);
    expect(await detectLanguage('hola qué tal', s)).toBe('es');
    expect(s.destroy).toHaveBeenCalled();
  });
  it('undefined si la API no existe, no está disponible, duda o falla', async () => {
    expect(await detectLanguage('hola', {})).toBeUndefined();
    expect(await detectLanguage('hola', scope([], 'unavailable'))).toBeUndefined();
    expect(
      await detectLanguage('hola', scope([{ detectedLanguage: 'es', confidence: 0.2 }])),
    ).toBeUndefined();
    expect(
      await detectLanguage('hola', scope([{ detectedLanguage: 'und', confidence: 1 }])),
    ).toBeUndefined();
    const broken = {
      LanguageDetector: {
        availability: async () => 'downloadable',
        create: async () => {
          throw new Error('gesture');
        },
      },
    };
    expect(await detectLanguage('hola', broken)).toBeUndefined();
  });
});

describe('describeSubtitles (panel de depuración)', () => {
  it('resume el estado como en el entregable', () => {
    expect(
      describeSubtitles({
        status: 'ready',
        videoId: 'dQw4w9WgXcQ',
        cueCount: 142,
        source: 'capture',
        track: {
          id: 'a.en',
          lang: 'en',
          label: 'English (auto-generated)',
          kind: 'auto',
          isTranslatable: true,
        },
      }),
    ).toBe('142 frases · inglés · automáticos · fuente: captura');
    expect(describeSubtitles({ status: 'no-subtitles', videoId: 'dQw4w9WgXcQ' })).toBe(
      'Este vídeo no tiene subtítulos',
    );
    expect(describeSubtitles(null)).toBe('Abre un vídeo de YouTube');
  });
});
