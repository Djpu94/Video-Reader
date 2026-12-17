import { describe, expect, it } from 'vitest';
import type { Cue } from '@/lib/contracts';
import { parseJson3 } from '@/lib/subtitles/json3';
import { segmentAutoCues } from '@/lib/subtitles/segmenter';
import { fixtureText } from './fixtures';

const auto = () => parseJson3(fixtureText('json3/auto-en.json'), { lang: 'en', kind: 'auto' });

function wordsCue(startMs: number, words: string[], stepMs: number, endMs?: number): Cue {
  return {
    id: `w${startMs}`,
    startMs,
    endMs: endMs ?? startMs + words.length * stepMs,
    text: words.join(' '),
    words: words.map((text, i) => ({ offsetMs: i * stepMs, text })),
    lang: 'en',
    source: 'auto',
  };
}

describe('segmentAutoCues', () => {
  it('une palabras en frases: puntuación, pausa > 700 ms y máximo de 20 palabras', () => {
    const sentences = segmentAutoCues(auto());
    expect(sentences.map((s) => s.text)).toEqual([
      "so today we're going to talk about captions.", // punto final
      'they are useful', // pausa de 1100 ms antes de "and"
      'and this is a very long sentence without any punctuation at all because automatic captions often do not have it', // 20 palabras
      'you know right?',
    ]);
    expect(sentences.map((s) => s.id)).toEqual(['s0', 's1', 's2', 's3']);
  });

  it('conserva los tiempos por palabra, relativos al inicio de la frase', () => {
    const [first, second, , last] = segmentAutoCues(auto());
    expect(first).toMatchObject({ startMs: 160, endMs: 2000 }); // fin recortado al inicio de "they"
    expect(first?.words?.at(-1)).toEqual({ offsetMs: 1520, text: 'captions.' });
    expect(second).toMatchObject({ startMs: 2000, endMs: 2900 });
    expect(last?.startMs).toBe(8000);
    expect(last?.words).toEqual([
      { offsetMs: 0, text: 'you' },
      { offsetMs: 200, text: 'know' },
      { offsetMs: 800, text: 'right?' },
    ]);
    expect(last?.endMs).toBe(9400);
  });

  it('corta al superar 8 s aunque no haya pausa ni puntuación', () => {
    const words = Array.from({ length: 12 }, (_, i) => `w${i}`);
    const out = segmentAutoCues([wordsCue(0, words, 900)]);
    expect(out.map((s) => s.words?.length)).toEqual([8, 4]); // la 9.ª palabra acabaría en 8,1 s
    expect(out.every((s) => s.endMs - s.startMs <= 8_000)).toBe(true);
  });

  it('respeta opciones y reparte el texto de cues sin palabras', () => {
    const plain: Cue = {
      id: 'p',
      startMs: 0,
      endMs: 3000,
      text: 'uno dos tres',
      lang: 'es',
      source: 'auto',
    };
    const [only] = segmentAutoCues([plain]);
    expect(only?.words?.map((w) => w.offsetMs)).toEqual([0, 1000, 2000]);
    expect(segmentAutoCues([plain], { maxWords: 2 }).map((s) => s.text)).toEqual([
      'uno dos',
      'tres',
    ]);
    expect(segmentAutoCues([])).toEqual([]);
  });

  it('no inserta espacios en idiomas que no los usan', () => {
    const ja: Cue = { ...wordsCue(0, ['今日は', 'いい', '天気。'], 300), lang: 'ja' };
    expect(segmentAutoCues([ja])[0]?.text).toBe('今日はいい天気。');
  });
});
