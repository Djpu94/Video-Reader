import { describe, expect, it } from 'vitest';
import { DurationEstimator } from '@/lib/speech/estimator';
import { lookupByLang, pickVoice, usableSystemVoices } from '@/lib/speech/voices';

const v = (name: string, lang: string, localService = true, isDefault = false) => ({
  voiceURI: name,
  name,
  lang,
  localService,
  default: isDefault,
});

describe('voces del sistema', () => {
  const all = [
    v('Microsoft Helena - Spanish (Spain)', 'es-ES'),
    v('Microsoft Sabina - Spanish (Mexico)', 'es-MX', true, true),
    v('Google español', 'es-ES', true),
    v('Remota', 'es-ES', false),
    v('Microsoft Zira - English (United States)', 'en-US'),
  ];

  it('solo locales y sin las "Google ..."', () => {
    expect(usableSystemVoices(all).map((x) => x.name)).toEqual([
      'Microsoft Helena - Spanish (Spain)',
      'Microsoft Sabina - Spanish (Mexico)',
      'Microsoft Zira - English (United States)',
    ]);
  });

  it('elige la preferida, luego idioma exacto y luego idioma base (la predeterminada primero)', () => {
    const usable = usableSystemVoices(all);
    expect(pickVoice(usable, 'es', 'Microsoft Helena - Spanish (Spain)')?.name).toContain('Helena');
    expect(pickVoice(usable, 'es-ES')?.name).toContain('Helena');
    expect(pickVoice(usable, 'es-419')?.name).toContain('Sabina');
    expect(pickVoice(usable, 'en')?.name).toContain('Zira');
    expect(pickVoice(usable, 'ja')).toBeUndefined();
    expect(pickVoice(usable, 'en', 'no-existe')?.name).toContain('Zira');
  });

  it('busca en los mapas idioma → voz por idioma exacto o base', () => {
    expect(lookupByLang({ 'es-ES': 'a', en: 'b' }, 'es-ES')).toBe('a');
    expect(lookupByLang({ 'es-ES': 'a' }, 'es-419')).toBe('a');
    expect(lookupByLang({ en: 'b' }, 'en-GB')).toBe('b');
    expect(lookupByLang({}, 'en')).toBeUndefined();
  });
});

describe('DurationEstimator', () => {
  it('arranca con caracteres por segundo y escala con la velocidad', () => {
    const e = new DurationEstimator({ initialCps: 10, overheadMs: 0 });
    expect(e.estimate('x'.repeat(20), 1)).toBe(2_000);
    expect(e.estimate('x'.repeat(20), 2)).toBe(1_000);
    expect(e.estimate('   ', 1)).toBe(0);
  });

  it('se calibra por voz con lo que tardan de verdad las frases', () => {
    const e = new DurationEstimator({ initialCps: 10, overheadMs: 0, alpha: 0.5 });
    // La voz "rápida" lee 20 caracteres en 1 s (20 cps), el doble de lo supuesto.
    for (let i = 0; i < 8; i++) e.record('x'.repeat(20), 1, 1_000, 'rapida');
    expect(e.cps('rapida')).toBeCloseTo(20, 0);
    expect(e.estimate('x'.repeat(20), 1, 'rapida')).toBeCloseTo(1_000, -2);
    expect(e.cps('otra')).toBe(10); // las demás voces no cambian
    e.record('corta', 1, 50, 'rapida'); // demasiado corta: no calibra
    expect(e.cps('rapida')).toBeCloseTo(20, 0);
  });
});
