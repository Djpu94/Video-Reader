import type { DictionaryEntry, FilterRule } from '../settings/schema';

/*
 * transformText (prompt 8): qué se lee de cada frase. Orden de aplicación:
 *   1. Diccionario de pronunciación (palabras completas). Va primero para que las reglas no
 *      deshagan lo que la persona pidió (p. ej. "NASA" → "nasa" no se deletrea después).
 *   2. Reglas de texto activas, en el orden de la lista.
 *   3. Limpieza: espacios repetidos o antes de la puntuación fuera; si no queda ninguna letra ni número, la frase no se lee.
 * Se compila una vez por cambio de ajustes; una regla mal escrita (o demasiado lenta) se ignora
 * y queda en `problems` para avisar.
 */

export interface RuleProblem {
  ruleId: string;
  label: string;
  message: string;
}

export interface TextTransform {
  apply(text: string): string;
  /** Reglas ignoradas y por qué (expresión inválida o demasiado lenta). */
  readonly problems: readonly RuleProblem[];
}

export interface TransformSources {
  filters: readonly FilterRule[];
  dictionary: readonly DictionaryEntry[];
}

/** Una regla que tarda más que esto en una frase se desactiva (protección contra regex lentas). */
export const SLOW_RULE_MS = 25;

const WORD_EDGE_BEFORE = '(?<![\\p{L}\\p{N}_])';
const WORD_EDGE_AFTER = '(?![\\p{L}\\p{N}_])';
const SPOKEN = /[\p{L}\p{N}]/u;

/** Mensaje claro si la expresión no es válida (en modo Unicode, como se usará); si no, undefined. */
export function validatePattern(pattern: string, caseSensitive = false): string | undefined {
  if (!pattern) return 'Escribe una expresión.';
  try {
    new RegExp(pattern, flagsFor(caseSensitive));
    return undefined;
  } catch (error) {
    const detail =
      error instanceof Error ? error.message.replace(/^Invalid regular expression: /, '') : '';
    return `La expresión no es válida${detail ? `: ${detail}` : ''}.`;
  }
}

function flagsFor(caseSensitive: boolean): string {
  return caseSensitive ? 'gu' : 'giu';
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

type Step = { rule: FilterRule; regex: RegExp };

/** Una expresión por diccionario (y por mayúsculas sí/no): una sola pasada por frase. */
function compileDictionary(entries: readonly DictionaryEntry[]): (text: string) => string {
  const groups = [true, false].flatMap((caseSensitive) => {
    const group = entries.filter((e) => e.caseSensitive === caseSensitive && e.word.trim());
    if (!group.length) return [];
    const say = new Map(
      group.map((e) => [caseSensitive ? e.word.trim() : e.word.trim().toLocaleLowerCase(), e.say]),
    );
    // Las palabras largas primero: "Nueva York" antes que "Nueva".
    const words = [...say.keys()].sort((a, b) => b.length - a.length).map(escapeRegExp);
    const regex = new RegExp(
      `${WORD_EDGE_BEFORE}(?:${words.join('|')})${WORD_EDGE_AFTER}`,
      flagsFor(caseSensitive),
    );
    const lookup = (match: string) => say.get(caseSensitive ? match : match.toLocaleLowerCase());
    return [(text: string) => text.replace(regex, (match) => lookup(match) ?? match)];
  });
  return (text) => groups.reduce((current, replace) => replace(current), text);
}

export function compileTextTransform({ filters, dictionary }: TransformSources): TextTransform {
  const problems: RuleProblem[] = [];
  const steps: Step[] = [];
  for (const rule of filters) {
    if (!rule.enabled) continue;
    const message = validatePattern(rule.pattern, rule.caseSensitive);
    if (message) {
      problems.push({ ruleId: rule.id, label: rule.label, message });
      continue;
    }
    steps.push({ rule, regex: new RegExp(rule.pattern, flagsFor(rule.caseSensitive)) });
  }
  const applyDictionary = compileDictionary(dictionary);
  const slow = new Set<string>();

  return {
    problems,
    apply(text) {
      let result = applyDictionary(text);
      for (const { rule, regex } of steps) {
        if (slow.has(rule.id)) continue;
        const started = performance.now();
        result = result.replace(regex, rule.replacement);
        if (performance.now() - started > SLOW_RULE_MS) {
          slow.add(rule.id);
          problems.push({
            ruleId: rule.id,
            label: rule.label,
            message: 'La regla tarda demasiado y se dejó de aplicar.',
          });
        }
      }
      // Lo que dejan las reglas: espacios dobles y espacios antes de la puntuación.
      result = result
        .replace(/\s+/g, ' ')
        .replace(/ ([,.;:!?…])/g, '$1')
        .trim();
      return SPOKEN.test(result) ? result : '';
    },
  };
}
