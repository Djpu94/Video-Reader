import { useState } from 'preact/hooks';
import { languageLabel, t } from '@/lib/i18n';
import { TARGET_LANGS } from '@/lib/translation/langs';
import { Select } from '@/lib/ui/components';
import { TranslateSection } from '@/lib/ui/translation/TranslateSection';
import type { SectionProps } from './OptionsView';

const SOURCE_OPTIONS = TARGET_LANGS.map((lang) => ({ value: lang, label: languageLabel(lang) }));

/** "Traducción": idioma de origen para preparar descargas y el control "Traducir a…". */
export function TranslationOptions({ settings, onUpdate }: SectionProps) {
  const [from, setFrom] = useState('en');
  return (
    <section class="opt-section" aria-labelledby="sec-translate">
      <h2 id="sec-translate">{t('options.translate')}</h2>
      <p class="opt-intro">{t('options.translate.intro')}</p>
      <div class="vr-card opt-card">
        <Select
          label={t('translate.source')}
          value={from}
          options={SOURCE_OPTIONS}
          onChange={setFrom}
          testId="translate-source"
        />
        <TranslateSection settings={settings} update={(patch) => onUpdate(patch)} from={from} />
      </div>
    </section>
  );
}
