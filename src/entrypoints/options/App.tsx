import { useEffect, useId, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import type { Voice } from '@/lib/contracts';
import {
  formatMs,
  formatOffset,
  formatPercent,
  formatPitch,
  formatSpeed,
  languageName,
  type MessageKey,
  t,
} from '@/lib/i18n';
import type { FitPolicy, Settings, SettingsPatch } from '@/lib/settings';
import { TARGET_LANGS } from '@/lib/translation/langs';
import { Select, Slider, Switch, Toast, useToast } from '@/lib/ui/components';
import { TranslateSection } from '@/lib/ui/translation/TranslateSection';
import { type SaveState, type UpdateOptions, useSettings } from '@/lib/ui/use-settings';
import { chooseVoice, chosenVoiceId, favoriteVoiceId, toggleFavorite } from '@/lib/ui/voice/model';
import { playSample, useVoices } from '@/lib/ui/voice/use-voices';
import { VoiceList } from '@/lib/ui/voice/VoiceList';

export type Section = 'voz' | 'sync' | 'traduccion';
const SECTIONS: [Section, MessageKey][] = [
  ['voz', 'options.voice'],
  ['sync', 'options.sync'],
  ['traduccion', 'options.translate'],
];
const DEBOUNCE = { debounceMs: 300 };

function sectionFromHash(): Section {
  const id = location.hash.slice(1);
  return SECTIONS.some(([s]) => s === id) ? (id as Section) : 'voz';
}

export function OptionsApp() {
  const { settings, update, saveState } = useSettings();
  const voices = useVoices();
  const toast = useToast();
  const [section, setSection] = useState<Section>(sectionFromHash);

  useEffect(() => {
    const onHash = () => setSection(sectionFromHash());
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  const sample = (voice: Voice) => {
    if (!settings) return;
    playSample(voice.lang, voice.id, settings).catch(() =>
      toast.show(t('voice.sampleError'), 'error'),
    );
  };

  return (
    <>
      <OptionsView
        section={section}
        settings={settings}
        voices={voices}
        saveState={saveState}
        onUpdate={(patch, opts) => void update(patch, opts)}
        onSample={sample}
      />
      <Toast message={toast.message} />
    </>
  );
}

export interface OptionsViewProps {
  section: Section;
  settings: Settings | null;
  voices: readonly Voice[] | null;
  saveState: SaveState;
  onUpdate: (patch: SettingsPatch, opts?: UpdateOptions) => void;
  onSample: (voice: Voice) => void;
}

export function OptionsView({
  section,
  settings,
  voices,
  saveState,
  onUpdate,
  onSample,
}: OptionsViewProps) {
  return (
    <div class="opt-layout">
      <aside class="opt-side">
        <p class="opt-brand">{t('app.name')}</p>
        <nav aria-label={t('options.nav')}>
          <ul>
            {SECTIONS.map(([id, label]) => (
              <li key={id}>
                <a href={`#${id}`} aria-current={section === id ? 'page' : undefined}>
                  {t(label)}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </aside>
      <main class="opt-main">
        <header class="opt-header">
          <h1>{t('options.title')}</h1>
          <SaveIndicator state={saveState} />
        </header>
        {settings &&
          (section === 'voz' ? (
            <VoiceSection
              settings={settings}
              voices={voices}
              onUpdate={onUpdate}
              onSample={onSample}
            />
          ) : section === 'sync' ? (
            <SyncSection settings={settings} onUpdate={onUpdate} />
          ) : (
            <TranslationOptions settings={settings} onUpdate={onUpdate} />
          ))}
      </main>
    </div>
  );
}

function SaveIndicator({ state }: { state: SaveState }) {
  const text =
    state === 'saving'
      ? t('options.saving')
      : state === 'saved'
        ? t('options.saved')
        : state === 'error'
          ? t('options.saveError')
          : '';
  return (
    <p class={`opt-save opt-save-${state}`} role="status" data-testid="save-state">
      {state === 'saved' && <span aria-hidden="true">✓ </span>}
      {text}
    </p>
  );
}

interface SectionProps {
  settings: Settings;
  onUpdate: OptionsViewProps['onUpdate'];
}

function VoiceSection({
  settings,
  voices,
  onUpdate,
  onSample,
}: SectionProps & { voices: readonly Voice[] | null; onSample: (v: Voice) => void }) {
  const [lang, setLang] = useState('es');
  const slider = (key: 'speed' | 'pitch' | 'volume') => ({
    onInput: (value: number) => onUpdate({ [key]: value }, DEBOUNCE),
    onCommit: (value: number) => onUpdate({ [key]: value }),
  });
  return (
    <section class="opt-section" aria-labelledby="sec-voz">
      <h2 id="sec-voz">{t('options.voice')}</h2>
      <p class="opt-intro">{t('options.voice.intro')}</p>

      <div class="vr-card opt-card">
        <h3>{t('options.voices')}</h3>
        {voices === null ? (
          <p class="vr-voice-empty">{t('voice.loading')}</p>
        ) : (
          <VoiceList
            voices={voices}
            lang={lang}
            onLangChange={setLang}
            chosenId={chosenVoiceId(settings, lang) ?? favoriteVoiceId(settings, lang)}
            favoriteId={favoriteVoiceId(settings, lang)}
            onChoose={(v) => onUpdate(chooseVoice(settings, lang, v.id))}
            onToggleFavorite={(v) => onUpdate(toggleFavorite(settings, lang, v.id))}
            onSample={onSample}
          />
        )}
      </div>

      <div class="vr-card opt-card">
        <h3>{t('options.reading')}</h3>
        <Slider
          label={t('speed.label')}
          value={settings.speed}
          min={0.5}
          max={3}
          step={0.1}
          ticks={[0.5, 1, 1.5, 2, 2.5, 3]}
          format={formatSpeed}
          {...slider('speed')}
        />
        <Slider
          label={t('pitch.label')}
          value={settings.pitch}
          min={0.5}
          max={1.5}
          step={0.1}
          format={formatPitch}
          {...slider('pitch')}
        />
        <Slider
          label={t('volume.label')}
          value={settings.volume}
          min={0}
          max={1}
          step={0.05}
          format={formatPercent}
          {...slider('volume')}
        />
        <Switch
          label={t('ducking.label')}
          description={t('ducking.hint')}
          checked={settings.ducking}
          onChange={(ducking) => onUpdate({ ducking })}
        />
        <Switch
          label={t('dubbing.label')}
          description={t('dubbing.hint')}
          checked={settings.dubbing}
          onChange={(dubbing) => onUpdate({ dubbing })}
        />
      </div>
    </section>
  );
}

const FIT: [FitPolicy, MessageKey, MessageKey][] = [
  ['speedup', 'fit.speedup', 'fit.speedup.hint'],
  ['pause', 'fit.pause', 'fit.pause.hint'],
  ['skip', 'fit.skip', 'fit.skip.hint'],
];

function SyncSection({ settings, onUpdate }: SectionProps) {
  const id = useId();
  return (
    <section class="opt-section" aria-labelledby="sec-sync">
      <h2 id="sec-sync">{t('options.sync')}</h2>
      <p class="opt-intro">{t('options.sync.intro')}</p>

      <div class="vr-card opt-card">
        <Slider
          label={t('offset.label')}
          value={settings.offsetMs}
          min={-5_000}
          max={5_000}
          step={100}
          ticks={[-5_000, -2_500, 0, 2_500, 5_000]}
          format={formatOffset}
          hint={t('offset.hint')}
          onInput={(offsetMs) => onUpdate({ offsetMs }, DEBOUNCE)}
          onCommit={(offsetMs) => onUpdate({ offsetMs })}
        />
        <Slider
          label={t('lead.label')}
          value={settings.leadMs}
          min={0}
          max={1_000}
          step={50}
          format={formatMs}
          hint={t('lead.hint')}
          onInput={(leadMs) => onUpdate({ leadMs }, DEBOUNCE)}
          onCommit={(leadMs) => onUpdate({ leadMs })}
        />
        <fieldset class="opt-radios">
          <legend>{t('fit.label')}</legend>
          {FIT.map(([value, label, hint]) => (
            <div key={value} class="opt-radio">
              <input
                id={`${id}-${value}`}
                type="radio"
                name={`${id}-fit`}
                value={value}
                checked={settings.fitPolicy === value}
                aria-describedby={`${id}-${value}-hint`}
                onChange={() => onUpdate({ fitPolicy: value })}
              />
              <label for={`${id}-${value}`}>{t(label)}</label>
              <p id={`${id}-${value}-hint`} class="vr-hint">
                {t(hint)}
              </p>
            </div>
          ))}
        </fieldset>
      </div>

      <Shortcuts />
    </section>
  );
}

function TranslationOptions({ settings, onUpdate }: SectionProps) {
  const [from, setFrom] = useState('en');
  return (
    <section class="opt-section" aria-labelledby="sec-translate">
      <h2 id="sec-translate">{t('options.translate')}</h2>
      <p class="opt-intro">{t('options.translate.intro')}</p>
      <div class="vr-card opt-card">
        <Select
          label={t('translate.source')}
          value={from}
          options={TARGET_LANGS.map((l) => ({ value: l, label: cap(languageName(l)) }))}
          onChange={setFrom}
          testId="translate-source"
        />
        <TranslateSection settings={settings} update={(patch) => onUpdate(patch)} from={from} />
      </div>
    </section>
  );
}

const cap = (s: string) => s.replace(/^./, (c) => c.toLocaleUpperCase('es'));

interface Shortcut {
  name: string;
  description: string;
  shortcut: string;
}

function Shortcuts() {
  const [list, setList] = useState<Shortcut[] | null>(null);
  useEffect(() => {
    Promise.resolve()
      .then(() => browser.commands.getAll())
      .then((all) =>
        setList(
          all
            .filter((c) => c.name && !c.name.startsWith('_'))
            .map((c) => ({
              name: c.name ?? '',
              description: c.description ?? '',
              shortcut: c.shortcut ?? '',
            })),
        ),
      )
      .catch(() => setList([]));
  }, []);
  if (!list?.length) return null;
  return (
    <div class="vr-card opt-card" id="atajos">
      <h3>{t('shortcuts.title')}</h3>
      <dl class="opt-shortcuts">
        {list.map((c) => (
          <div key={c.name}>
            <dt>{c.description}</dt>
            <dd>{c.shortcut ? <kbd>{c.shortcut}</kbd> : t('shortcuts.unset')}</dd>
          </div>
        ))}
      </dl>
      <button
        type="button"
        class="vr-btn vr-btn-soft"
        onClick={() => void browser.tabs.create({ url: 'chrome://extensions/shortcuts' })}
      >
        {t('shortcuts.change')}
      </button>
    </div>
  );
}
