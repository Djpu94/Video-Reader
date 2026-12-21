import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WordRange } from '@/lib/contracts';
import { FakeSpeechProvider } from '@/lib/speech/fake-speech';
import { SystemSpeechProvider } from '@/lib/speech/system-speech';
import { proportionalTimeline, wordAt, wordRanges } from '@/lib/speech/words';

const wordsOf = (text: string, ranges: WordRange[]) =>
  ranges.map((r) => text.slice(r.charIndex, r.charIndex + r.charLength));

describe('palabras de una frase', () => {
  it('separa palabras con tildes, apóstrofos y guiones, sin la puntuación', () => {
    const text = '¿Qué tal, María? Don’t stop — co-op 42.';
    expect(wordsOf(text, wordRanges(text))).toEqual([
      'Qué',
      'tal',
      'María',
      'Don’t',
      'stop',
      'co-op',
      '42',
    ]);
  });

  it('encuentra la palabra de un índice (o la siguiente si cae en un espacio)', () => {
    const text = 'Hola mundo';
    expect(wordAt(text, 0)).toEqual({ charIndex: 0, charLength: 4 });
    expect(wordAt(text, 2)).toEqual({ charIndex: 0, charLength: 4 });
    expect(wordAt(text, 4)).toEqual({ charIndex: 5, charLength: 5 });
    expect(wordAt(text, 20)).toBeUndefined();
  });

  it('voz neuronal: cada palabra empieza en la proporción de caracteres de la duración real', () => {
    // 19 caracteres en 2 s: "dos" empieza en el carácter 5 → 2000 × 5/19 ≈ 526 ms.
    expect(proportionalTimeline('Hola dos tres cuatr', 2_000).map((w) => w.atMs)).toEqual([
      0, 526, 947, 1474,
    ]);
  });
});

describe('avisos de palabra de las voces', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('la voz simulada avisa de cada palabra y deja de hacerlo al abortar', async () => {
    const speech = new FakeSpeechProvider();
    const seen: number[] = [];
    const controller = new AbortController();
    const done = speech
      .speak(
        { text: 'uno dos tres cuatro', lang: 'es', rate: 1, pitch: 1, volume: 1 },
        controller.signal,
        {
          onWord: (w) => seen.push(w.charIndex),
        },
      )
      .catch(() => 'abortada');

    await vi.advanceTimersByTimeAsync(1);
    expect(seen).toEqual([0]);
    controller.abort();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(await done).toBe('abortada');
    expect(seen).toEqual([0]);
  });

  it('voz del sistema: onboundary de palabra (completa la longitud si la voz no la da)', async () => {
    const utterances: SpeechSynthesisUtterance[] = [];
    const voice = { voiceURI: 'v', name: 'v', lang: 'es-ES', localService: true, default: true };
    const synth = {
      getVoices: () => [voice],
      speak: (u: SpeechSynthesisUtterance) => utterances.push(u),
      cancel: () => undefined,
      speaking: false,
      pending: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    } as unknown as SpeechSynthesis;
    // happy-dom no trae Web Speech: una locución mínima basta.
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        onboundary: ((event: SpeechSynthesisEvent) => void) | null = null;
        constructor(readonly text: string) {}
      },
    );
    const seen: WordRange[] = [];
    const speech = new SystemSpeechProvider(synth);

    void speech.speak(
      { text: 'Hola mundo', lang: 'es', rate: 1, pitch: 1, volume: 1 },
      new AbortController().signal,
      { onWord: (w) => seen.push(w) },
    );
    await vi.waitFor(() => expect(utterances).toHaveLength(1));
    const boundary = (name: string, charIndex: number, charLength: number) =>
      utterances[0]?.onboundary?.({ name, charIndex, charLength } as SpeechSynthesisEvent);
    boundary('word', 0, 4);
    boundary('sentence', 0, 10);
    boundary('word', 5, 0);

    expect(seen).toEqual([
      { charIndex: 0, charLength: 4 },
      { charIndex: 5, charLength: 5 },
    ]);
  });
});
