import { describe, expect, it, vi } from 'vitest';
import { compileTextTransform, SLOW_RULE_MS, validatePattern } from '@/lib/playback/text-transform';
import { DEFAULT_FILTERS, type DictionaryEntry, type FilterRule } from '@/lib/settings/schema';

const builtin = (id: FilterRule['id'], enabled = true): FilterRule => {
  const rule = DEFAULT_FILTERS.find((r) => r.id === id);
  if (!rule) throw new Error(id);
  return { ...rule, enabled };
};
const rule = (pattern: string, replacement = '', extra: Partial<FilterRule> = {}): FilterRule => ({
  id: `r-${pattern}`,
  label: pattern,
  pattern,
  replacement,
  enabled: true,
  caseSensitive: false,
  ...extra,
});
const entry = (word: string, say: string, caseSensitive = false): DictionaryEntry => ({
  id: word,
  word,
  say,
  caseSensitive,
});

const transform = (filters: FilterRule[], dictionary: DictionaryEntry[] = []) =>
  compileTextTransform({ filters, dictionary });
const DEFAULTS = DEFAULT_FILTERS.map((r) => ({ ...r }));

describe('transformText: reglas incluidas', () => {
  const cases: [string, string][] = [
    ['[Música]', ''],
    ['[Music] Hola', 'Hola'],
    ['Hola [Aplausos] y adiós', 'Hola y adiós'],
    ['♪ la la la ♪', 'la la la'],
    ['♫♫', ''],
    ['Qué bien 😀😀', 'Qué bien'],
    ['Familia 👨‍👩‍👧 feliz', 'Familia feliz'],
    ['Corazón ❤️ rojo', 'Corazón rojo'],
    ['Precio: 20 €', 'Precio: 20 €'],
    ['[ ]', ''],
  ];
  it.each(cases)('por defecto: %j → %j', (input, expected) => {
    expect(transform(DEFAULTS).apply(input)).toBe(expected);
  });

  it('las siglas se deletrean solo si se activa la regla', () => {
    expect(transform(DEFAULTS).apply('La ONU y la UE.')).toBe('La ONU y la UE.');
    const withAcronyms = [builtin('sound-tags'), builtin('emojis'), builtin('acronyms')];
    expect(transform(withAcronyms).apply('La ONU y la UE.')).toBe('La O N U y la U E.');
  });

  it('las siglas no tocan palabras en mayúsculas largas ni mixtas', () => {
    const t = transform([builtin('acronyms')]);
    expect(t.apply('GRACIAS ÁRBOL iPhone USB-C')).toBe('GRACIAS ÁRBOL iPhone U S B-C');
  });
});

describe('transformText: reglas propias', () => {
  it('reemplaza todas las apariciones, sin distinguir mayúsculas por defecto', () => {
    expect(transform([rule('eh+', 'em')]).apply('Eh, ehhh, EH')).toBe('em, em, em');
  });

  it('con mayúsculas: solo la forma exacta', () => {
    const t = transform([rule('Apple', 'manzana', { caseSensitive: true })]);
    expect(t.apply('Apple y apple')).toBe('manzana y apple');
  });

  it('usa grupos de captura en el reemplazo', () => {
    expect(transform([rule('(\\d+)%', '$1 por ciento')]).apply('Sube un 20%')).toBe(
      'Sube un 20 por ciento',
    );
  });

  it('las reglas se aplican en el orden de la lista', () => {
    const ab = transform([rule('a', 'b'), rule('b', 'c')]);
    const ba = transform([rule('b', 'c'), rule('a', 'b')]);
    expect(ab.apply('a')).toBe('c');
    expect(ba.apply('a')).toBe('b');
  });

  it('las reglas desactivadas no hacen nada', () => {
    expect(transform([rule('Hola', 'Adiós', { enabled: false })]).apply('Hola')).toBe('Hola');
  });

  it('una frase que queda solo con puntuación no se lee', () => {
    expect(transform([rule('\\p{L}+')]).apply('Hola, ¿qué?')).toBe('');
  });

  it('quita los espacios que dejan las reglas, también antes de la puntuación', () => {
    expect(transform([rule('um')]).apply('Bueno um , vale  um.')).toBe('Bueno, vale.');
  });
});

describe('transformText: reglas mal escritas', () => {
  it.each([
    ['(sin cerrar', 'paréntesis'],
    ['[a-', 'corchete'],
    ['*empieza', 'cuantificador suelto'],
    ['\\p{NoExiste}', 'propiedad Unicode desconocida'],
    ['(?<nombre)', 'grupo con nombre roto'],
  ])('%j (%s) se ignora con aviso y el resto sigue', (pattern) => {
    const t = transform([rule(pattern, 'x'), rule('malo', 'bueno')]);

    expect(t.apply('algo malo')).toBe('algo bueno');
    expect(t.problems).toEqual([
      expect.objectContaining({
        ruleId: `r-${pattern}`,
        message: expect.stringMatching(/no es válida/),
      }),
    ]);
  });

  it('validatePattern explica el error y acepta las válidas', () => {
    expect(validatePattern('(a')).toMatch(/^La expresión no es válida/);
    expect(validatePattern('')).toBe('Escribe una expresión.');
    expect(validatePattern('\\p{Lu}+')).toBeUndefined();
  });

  it('una regla demasiado lenta se deja de aplicar con aviso', () => {
    const now = vi.spyOn(performance, 'now');
    let clock = 0;
    now.mockImplementation(() => {
      clock += SLOW_RULE_MS + 1; // cada medida avanza: la regla "tarda" de más
      return clock;
    });
    const t = transform([rule('a', 'b')]);

    expect(t.apply('a')).toBe('b');
    expect(t.apply('a')).toBe('a');
    expect(t.problems[0]?.message).toMatch(/tarda demasiado/);
  });
});

describe('transformText: diccionario de pronunciación', () => {
  it('cambia palabras completas, no trozos', () => {
    const t = transform([], [entry('API', 'a pe i')]);
    expect(t.apply('La API de RAPID')).toBe('La a pe i de RAPID');
  });

  it('sin mayúsculas por defecto; con mayúsculas si se pide', () => {
    expect(transform([], [entry('gif', 'yif')]).apply('Un GIF')).toBe('Un yif');
    expect(transform([], [entry('Mac', 'mak', true)]).apply('Mac y mac')).toBe('mak y mac');
  });

  it('frases de varias palabras y la más larga primero', () => {
    const t = transform([], [entry('Nueva', 'niu'), entry('Nueva York', 'niu york')]);
    expect(t.apply('Nueva York es Nueva')).toBe('niu york es niu');
  });

  it('palabras con tildes y signos se escapan bien', () => {
    const t = transform([], [entry('C++', 'ce más más'), entry('pingüino', 'pinguino')]);
    expect(t.apply('Aprendo C++ con un pingüino')).toBe('Aprendo ce más más con un pinguino');
  });

  it('va antes que las reglas: lo del diccionario no se deletrea', () => {
    const t = transform([builtin('acronyms')], [entry('NASA', 'nasa')]);
    expect(t.apply('La NASA y la ESA')).toBe('La nasa y la E S A');
  });
});
