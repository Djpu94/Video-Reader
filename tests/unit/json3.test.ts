import { describe, expect, it } from 'vitest';
import { parseJson3 } from '@/lib/subtitles/json3';
import { fixtureText } from './fixtures';

describe('parseJson3', () => {
  it('pista manual: un cue por evento, saltos de línea unidos y sin eventos vacíos', () => {
    const cues = parseJson3(fixtureText('json3/manual-en.json'), { lang: 'en', kind: 'manual' });
    expect(cues.map((c) => c.text)).toEqual([
      '[Music]',
      'Hello there, how are you?',
      "I'm fine, thanks.",
      "We're no strangers to love",
    ]);
    expect(cues[1]).toMatchObject({
      id: 'c1',
      startMs: 1800,
      endMs: 4200,
      lang: 'en',
      source: 'manual',
    });
    expect(cues.every((c) => c.words === undefined)).toBe(true);
  });

  it('pista automática: conserva las palabras con su desfase e ignora aAppend', () => {
    const cues = parseJson3(fixtureText('json3/auto-en.json'), { lang: 'en', kind: 'auto' });
    expect(cues).toHaveLength(4); // el evento de ventana y los dos "\n" no cuentan
    const [first] = cues;
    expect(first).toMatchObject({ startMs: 160, endMs: 4160, source: 'auto' });
    expect(first?.text).toBe("so today we're going to talk about captions.");
    expect(first?.words?.slice(0, 3)).toEqual([
      { offsetMs: 0, text: 'so' },
      { offsetMs: 240, text: 'today' },
      { offsetMs: 480, text: "we're" },
    ]);
    expect(cues[2]?.words).toHaveLength(22);
  });

  it('varias pistas: cada una con su idioma', () => {
    const es = parseJson3(fixtureText('json3/manual-es.json'), { lang: 'es-419', kind: 'manual' });
    expect(es.map((c) => [c.lang, c.text])).toEqual([
      ['es-419', 'Hola, ¿cómo estás?'],
      ['es-419', 'Bien, gracias.'],
    ]);
  });

  it('ordena por tiempo y tolera json3 sin eventos', () => {
    const cues = parseJson3(
      {
        events: [
          { tStartMs: 500, dDurationMs: 100, segs: [{ utf8: 'b' }] },
          { tStartMs: 0, dDurationMs: 100, segs: [{ utf8: 'a' }] },
        ],
      },
      { lang: 'en', kind: 'manual' },
    );
    expect(cues.map((c) => c.text)).toEqual(['a', 'b']);
    expect(parseJson3('{}', { lang: 'en', kind: 'manual' })).toEqual([]);
  });

  it('lanza con cuerpos que no son json3', () => {
    expect(() => parseJson3('', { lang: 'en', kind: 'manual' })).toThrow();
    expect(() => parseJson3('<transcript/>', { lang: 'en', kind: 'manual' })).toThrow();
    expect(() => parseJson3({ events: 'x' }, { lang: 'en', kind: 'manual' })).toThrow();
  });
});
