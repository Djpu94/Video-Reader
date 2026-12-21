import { useId } from 'preact/hooks';
import { formatMs, formatOffset, type MessageKey, t } from '@/lib/i18n';
import { type FitPolicy, USER_RANGES } from '@/lib/settings/schema';
import { Slider } from '@/lib/ui/components';
import { sliderHandlers } from '@/lib/ui/use-settings';
import type { SectionProps, Shortcut } from './OptionsView';

interface Props extends SectionProps {
  shortcuts: readonly Shortcut[] | null;
  onChangeShortcuts: () => void;
}

const FIT_OPTIONS: readonly [FitPolicy, MessageKey, MessageKey][] = [
  ['speedup', 'fit.speedup', 'fit.speedup.hint'],
  ['pause', 'fit.pause', 'fit.pause.hint'],
  ['skip', 'fit.skip', 'fit.skip.hint'],
];

/** "Sincronización": desfase, anticipación, qué hacer si la frase no cabe y atajos. */
export function SyncSection({ settings, shortcuts, onUpdate, onChangeShortcuts }: Props) {
  return (
    <section class="opt-section" aria-labelledby="sec-sync">
      <h2 id="sec-sync">{t('options.sync')}</h2>
      <p class="opt-intro">{t('options.sync.intro')}</p>

      <div class="vr-card opt-card">
        <Slider
          label={t('offset.label')}
          value={settings.offsetMs}
          {...USER_RANGES.offsetMs}
          format={formatOffset}
          hint={t('offset.hint')}
          {...sliderHandlers('offsetMs', onUpdate)}
        />
        <Slider
          label={t('lead.label')}
          value={settings.leadMs}
          {...USER_RANGES.leadMs}
          format={formatMs}
          hint={t('lead.hint')}
          {...sliderHandlers('leadMs', onUpdate)}
        />
        <FitPolicyChoice
          value={settings.fitPolicy}
          onChange={(fitPolicy) => onUpdate({ fitPolicy })}
        />
      </div>

      {shortcuts && shortcuts.length > 0 && (
        <ShortcutList shortcuts={shortcuts} onChange={onChangeShortcuts} />
      )}
    </section>
  );
}

function FitPolicyChoice(props: { value: FitPolicy; onChange: (value: FitPolicy) => void }) {
  const id = useId();
  return (
    <fieldset class="opt-radios">
      <legend>{t('fit.label')}</legend>
      {FIT_OPTIONS.map(([value, label, hint]) => (
        <div key={value} class="opt-radio">
          <input
            id={`${id}-${value}`}
            type="radio"
            name={`${id}-fit`}
            value={value}
            checked={props.value === value}
            aria-describedby={`${id}-${value}-hint`}
            onChange={() => props.onChange(value)}
          />
          <label for={`${id}-${value}`}>{t(label)}</label>
          <p id={`${id}-${value}-hint`} class="vr-hint">
            {t(hint)}
          </p>
        </div>
      ))}
    </fieldset>
  );
}

function ShortcutList(props: { shortcuts: readonly Shortcut[]; onChange: () => void }) {
  return (
    <div class="vr-card opt-card" id="atajos">
      <h3>{t('shortcuts.title')}</h3>
      <dl class="opt-shortcuts">
        {props.shortcuts.map((command) => (
          <div key={command.name}>
            <dt>{command.description}</dt>
            <dd>{command.shortcut ? <kbd>{command.shortcut}</kbd> : t('shortcuts.unset')}</dd>
          </div>
        ))}
      </dl>
      <button type="button" class="vr-btn vr-btn-soft" onClick={props.onChange}>
        {t('shortcuts.change')}
      </button>
    </div>
  );
}
