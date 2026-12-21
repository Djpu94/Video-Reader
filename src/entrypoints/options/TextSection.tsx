import { useId, useMemo, useState } from 'preact/hooks';
import { t } from '@/lib/i18n';
import { compileTextTransform, validatePattern } from '@/lib/playback/text-transform';
import type { DictionaryEntry, FilterRule } from '@/lib/settings/schema';
import type { SectionProps } from './OptionsView';

/*
 * "Texto que se lee" (prompt 8): reglas de filtrado (expresiones regulares) y diccionario de
 * pronunciación, con una vista previa que aplica lo mismo que la lectura.
 */

const EDIT_DEBOUNCE_MS = 300;
const MAX_RULES = 100;
const MAX_ENTRIES = 500;

interface Props extends SectionProps {
  /** Lee en voz alta un texto (botón «Oír» del diccionario). */
  onSay: (text: string) => void;
}

export function newId(prefix: string, now = Date.now()): string {
  return `${prefix}-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Mueve el elemento `index` una posición (`delta` = -1 arriba, 1 abajo). */
export function moveItem<T>(items: readonly T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  const moved = items[index];
  if (moved === undefined || target < 0 || target >= items.length) return [...items];
  const next = items.filter((_, i) => i !== index);
  next.splice(target, 0, moved);
  return next;
}

export function TextSection({ settings, onUpdate, onSay }: Props) {
  const saveFilters = (filters: FilterRule[], debounce = false) =>
    onUpdate({ filters }, debounce ? { debounceMs: EDIT_DEBOUNCE_MS } : {});
  const saveDictionary = (dictionary: DictionaryEntry[], debounce = false) =>
    onUpdate({ dictionary }, debounce ? { debounceMs: EDIT_DEBOUNCE_MS } : {});

  return (
    <section class="opt-section" aria-labelledby="sec-texto">
      <h2 id="sec-texto">{t('options.text')}</h2>
      <p class="opt-intro">{t('options.text.intro')}</p>
      <Preview filters={settings.filters} dictionary={settings.dictionary} />
      <FilterEditor filters={settings.filters} onChange={saveFilters} />
      <DictionaryEditor entries={settings.dictionary} onChange={saveDictionary} onSay={onSay} />
    </section>
  );
}

function Preview({
  filters,
  dictionary,
}: {
  filters: FilterRule[];
  dictionary: DictionaryEntry[];
}) {
  const [sample, setSample] = useState(() => t('text.preview.sample'));
  const transform = useMemo(
    () => compileTextTransform({ filters, dictionary }),
    [filters, dictionary],
  );
  const output = transform.apply(sample);
  const id = useId();
  return (
    <div class="vr-card opt-card">
      <h3>{t('text.preview')}</h3>
      <div class="opt-field">
        <label for={id}>{t('text.preview.input')}</label>
        <textarea
          id={id}
          rows={2}
          value={sample}
          onInput={(e) => setSample(e.currentTarget.value)}
        />
      </div>
      <div class="opt-preview" aria-live="polite" data-testid="text-preview">
        <span class="vr-hint">{t('text.preview.output')}</span>
        <p>{output || t('text.preview.silent')}</p>
      </div>
    </div>
  );
}

// ------------------------------ Reglas ------------------------------

function FilterEditor({
  filters,
  onChange,
}: {
  filters: FilterRule[];
  onChange: (filters: FilterRule[], debounce?: boolean) => void;
}) {
  const replace = (index: number, rule: FilterRule, debounce = false) =>
    onChange(
      filters.map((r, i) => (i === index ? rule : r)),
      debounce,
    );
  const add = () =>
    onChange([
      ...filters,
      {
        id: newId('regla'),
        label: t('text.rule.newLabel'),
        pattern: '',
        replacement: '',
        enabled: false, // se activa cuando la expresión es válida
        caseSensitive: false,
      },
    ]);

  return (
    <div class="vr-card opt-card">
      <h3>{t('text.rules')}</h3>
      <p class="vr-hint">{t('text.rules.hint')}</p>
      <ol class="opt-rules">
        {filters.map((rule, index) => (
          <RuleRow
            key={rule.id}
            rule={rule}
            first={index === 0}
            last={index === filters.length - 1}
            onChange={(next, debounce) => replace(index, next, debounce)}
            onMove={(delta) => onChange(moveItem(filters, index, delta))}
            onRemove={() => onChange(filters.filter((_, i) => i !== index))}
          />
        ))}
      </ol>
      <button
        type="button"
        class="vr-btn vr-btn-soft vr-btn-sm opt-add"
        onClick={add}
        disabled={filters.length >= MAX_RULES}
      >
        {t('text.rule.add')}
      </button>
    </div>
  );
}

interface RuleRowProps {
  rule: FilterRule;
  first: boolean;
  last: boolean;
  onChange: (rule: FilterRule, debounce?: boolean) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
}

function RuleRow({ rule, first, last, onChange, onMove, onRemove }: RuleRowProps) {
  const id = useId();
  // Lo escrito se ve siempre; solo se guarda cuando la expresión es válida.
  const [pattern, setPattern] = useState(rule.pattern);
  const error = validatePattern(pattern, rule.caseSensitive);
  const builtin = rule.builtin !== undefined;
  const label = rule.label || t('text.rule.untitled');

  const editPattern = (value: string) => {
    setPattern(value);
    if (validatePattern(value, rule.caseSensitive)) return;
    const wasEmpty = !rule.pattern;
    onChange({ ...rule, pattern: value, ...(wasEmpty ? { enabled: true } : {}) }, true);
  };

  return (
    <li class="opt-rule" data-testid={`rule-${rule.id}`}>
      <div class="opt-rule-head">
        <input
          id={`${id}-on`}
          type="checkbox"
          checked={rule.enabled}
          disabled={Boolean(error)}
          onChange={(e) => onChange({ ...rule, enabled: e.currentTarget.checked })}
        />
        {builtin ? (
          <label for={`${id}-on`} class="opt-rule-title">
            {label}
          </label>
        ) : (
          <>
            <label for={`${id}-on`} class="vr-visually-hidden">
              {t('text.rule.enable', { label })}
            </label>
            <input
              class="opt-rule-name"
              aria-label={t('text.rule.name')}
              value={rule.label}
              maxLength={80}
              onInput={(e) => onChange({ ...rule, label: e.currentTarget.value }, true)}
            />
          </>
        )}
        <span class="opt-rule-actions">
          <button
            type="button"
            class="vr-icon-btn"
            aria-label={t('text.rule.up', { label })}
            disabled={first}
            onClick={() => onMove(-1)}
          >
            ↑
          </button>
          <button
            type="button"
            class="vr-icon-btn"
            aria-label={t('text.rule.down', { label })}
            disabled={last}
            onClick={() => onMove(1)}
          >
            ↓
          </button>
          {!builtin && (
            <button
              type="button"
              class="vr-icon-btn"
              aria-label={t('text.rule.remove', { label })}
              onClick={onRemove}
            >
              ✕
            </button>
          )}
        </span>
      </div>
      {!builtin && (
        <div class="opt-rule-fields">
          <div class="opt-field">
            <label for={`${id}-pattern`}>{t('text.rule.pattern')}</label>
            <input
              id={`${id}-pattern`}
              class="opt-mono"
              value={pattern}
              maxLength={500}
              spellcheck={false}
              aria-invalid={error ? 'true' : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              onInput={(e) => editPattern(e.currentTarget.value)}
            />
            {error && (
              <p id={`${id}-error`} class="opt-error">
                {error}
              </p>
            )}
          </div>
          <div class="opt-field">
            <label for={`${id}-replacement`}>{t('text.rule.replacement')}</label>
            <input
              id={`${id}-replacement`}
              class="opt-mono"
              value={rule.replacement}
              maxLength={200}
              spellcheck={false}
              onInput={(e) => onChange({ ...rule, replacement: e.currentTarget.value }, true)}
            />
          </div>
          <label class="opt-check">
            <input
              type="checkbox"
              checked={rule.caseSensitive}
              onChange={(e) => onChange({ ...rule, caseSensitive: e.currentTarget.checked })}
            />
            {t('text.caseSensitive')}
          </label>
        </div>
      )}
    </li>
  );
}

// ------------------------------ Diccionario ------------------------------

function DictionaryEditor({
  entries,
  onChange,
  onSay,
}: {
  entries: DictionaryEntry[];
  onChange: (entries: DictionaryEntry[], debounce?: boolean) => void;
  onSay: (text: string) => void;
}) {
  const [word, setWord] = useState('');
  const [say, setSay] = useState('');
  const id = useId();
  const duplicate = entries.some((e) => e.word.toLowerCase() === word.trim().toLowerCase());
  const canAdd = word.trim().length > 0 && !duplicate && entries.length < MAX_ENTRIES;

  const add = (event: Event) => {
    event.preventDefault();
    if (!canAdd) return;
    onChange([
      ...entries,
      { id: newId('palabra'), word: word.trim(), say: say.trim(), caseSensitive: false },
    ]);
    setWord('');
    setSay('');
  };
  const replace = (index: number, entry: DictionaryEntry, debounce = false) =>
    onChange(
      entries.map((e, i) => (i === index ? entry : e)),
      debounce,
    );

  return (
    <div class="vr-card opt-card">
      <h3>{t('text.dictionary')}</h3>
      <p class="vr-hint">{t('text.dictionary.hint')}</p>
      {entries.length === 0 ? (
        <p class="vr-hint">{t('text.dictionary.empty')}</p>
      ) : (
        <ul class="opt-dict">
          {entries.map((entry, index) => (
            <li key={entry.id} class="opt-dict-row" data-testid={`dict-${entry.id}`}>
              <span class="opt-dict-word">{entry.word}</span>
              <span aria-hidden="true">→</span>
              <input
                aria-label={t('text.dictionary.sayFor', { word: entry.word })}
                value={entry.say}
                maxLength={200}
                onInput={(e) => replace(index, { ...entry, say: e.currentTarget.value }, true)}
              />
              <label class="opt-check">
                <input
                  type="checkbox"
                  checked={entry.caseSensitive}
                  onChange={(e) =>
                    replace(index, { ...entry, caseSensitive: e.currentTarget.checked })
                  }
                />
                {t('text.caseShort')}
              </label>
              <button
                type="button"
                class="vr-btn vr-btn-soft vr-btn-sm"
                aria-label={t('text.dictionary.listen', { word: entry.word })}
                onClick={() => onSay(entry.say || entry.word)}
              >
                {t('text.dictionary.listenShort')}
              </button>
              <button
                type="button"
                class="vr-icon-btn"
                aria-label={t('text.dictionary.remove', { word: entry.word })}
                onClick={() => onChange(entries.filter((_, i) => i !== index))}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      <form class="opt-dict-add" onSubmit={add}>
        <div class="opt-field">
          <label for={`${id}-word`}>{t('text.dictionary.word')}</label>
          <input
            id={`${id}-word`}
            value={word}
            maxLength={80}
            aria-invalid={duplicate ? 'true' : undefined}
            aria-describedby={duplicate ? `${id}-dup` : undefined}
            onInput={(e) => setWord(e.currentTarget.value)}
          />
        </div>
        <div class="opt-field">
          <label for={`${id}-say`}>{t('text.dictionary.say')}</label>
          <input
            id={`${id}-say`}
            value={say}
            maxLength={200}
            onInput={(e) => setSay(e.currentTarget.value)}
          />
        </div>
        <button type="submit" class="vr-btn vr-btn-primary vr-btn-sm" disabled={!canAdd}>
          {t('text.dictionary.add')}
        </button>
        {duplicate && (
          <p id={`${id}-dup`} class="opt-error">
            {t('text.dictionary.duplicate')}
          </p>
        )}
      </form>
    </div>
  );
}
