import type { ComponentChildren } from 'preact';
import type { Voice } from '@/lib/contracts';
import { type MessageKey, t } from '@/lib/i18n';
import type { Settings, SettingsPatch } from '@/lib/settings/schema';
import { Icon, Isotype } from '@/lib/ui/components';
import type { SaveState, UpdateOptions } from '@/lib/ui/use-settings';
import type { NeuralVoiceControls } from '@/lib/ui/voice/use-neural-voices';
import { ChannelsSection } from './ChannelsSection';
import { DataSection, type DataSectionProps, PrivacySection } from './DataSection';
import { SyncSection } from './SyncSection';
import { TextSection } from './TextSection';
import { TranslationOptions } from './TranslationOptions';
import { VoiceSection } from './VoiceSection';

const SECTIONS = [
  ['voz', 'options.voice'],
  ['sync', 'options.sync'],
  ['traduccion', 'options.translate'],
  ['texto', 'options.text'],
  ['canales', 'options.channels'],
  ['datos', 'options.data'],
  ['privacidad', 'options.privacy'],
] as const satisfies readonly (readonly [string, MessageKey])[];

export type Section = (typeof SECTIONS)[number][0];

export function isSection(id: string): id is Section {
  return SECTIONS.some(([section]) => section === id);
}

/** Un atajo de teclado tal como lo tiene registrado Chrome. */
export interface Shortcut {
  name: string;
  description: string;
  /** Vacío si la persona lo quitó. */
  shortcut: string;
}

export interface OptionsViewProps {
  section: Section;
  settings: Settings | null;
  voices: readonly Voice[] | null;
  /** Descarga y borrado de voces "Natural". */
  neural?: NeuralVoiceControls | undefined;
  /** "Doblar el vídeo" (prompt 11; lo conecta el contenedor). */
  dubbing?: ComponentChildren;
  shortcuts: readonly Shortcut[] | null;
  saveState: SaveState;
  onUpdate: (patch: SettingsPatch, opts?: UpdateOptions) => void;
  onSample: (voice: Voice) => void;
  /** Lee un texto con la voz elegida (diccionario). */
  onSay: (text: string) => void;
  onChangeShortcuts: () => void;
  /** Copia de los ajustes y restablecer. */
  data: DataSectionProps;
}

/** Lo que reciben todas las secciones. */
export interface SectionProps {
  settings: Settings;
  onUpdate: OptionsViewProps['onUpdate'];
}

/** Página de opciones sin efectos: navegación lateral, estado de guardado y la sección activa. */
export function OptionsView(props: OptionsViewProps) {
  return (
    <div class="opt-layout">
      <aside class="opt-side">
        <div class="opt-brand">
          <Isotype size={32} />
          <h1>{t('options.title')}</h1>
        </div>
        <nav aria-label={t('options.nav')}>
          <ul>
            {SECTIONS.map(([id, label]) => (
              <li key={id}>
                <a href={`#${id}`} aria-current={props.section === id ? 'page' : undefined}>
                  {t(label)}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </aside>
      <main class="opt-main">
        <header class="opt-header">
          <SaveIndicator state={props.saveState} />
        </header>
        {props.settings && <ActiveSection {...props} settings={props.settings} />}
      </main>
    </div>
  );
}

function ActiveSection(props: OptionsViewProps & { settings: Settings }) {
  const { settings, onUpdate } = props;
  switch (props.section) {
    case 'voz':
      return (
        <VoiceSection
          settings={settings}
          voices={props.voices}
          neural={props.neural}
          dubbing={props.dubbing}
          onUpdate={onUpdate}
          onSample={props.onSample}
        />
      );
    case 'sync':
      return (
        <SyncSection
          settings={settings}
          shortcuts={props.shortcuts}
          onUpdate={onUpdate}
          onChangeShortcuts={props.onChangeShortcuts}
        />
      );
    case 'traduccion':
      return <TranslationOptions settings={settings} onUpdate={onUpdate} />;
    case 'texto':
      return <TextSection settings={settings} onUpdate={onUpdate} onSay={props.onSay} />;
    case 'datos':
      return <DataSection {...props.data} />;
    case 'privacidad':
      return <PrivacySection />;
    case 'canales':
      return <ChannelsSection settings={settings} voices={props.voices} onUpdate={onUpdate} />;
  }
}

const SAVE_LABELS: Record<SaveState, MessageKey | null> = {
  idle: null,
  saving: 'options.saving',
  saved: 'options.saved',
  error: 'options.saveError',
};

function SaveIndicator({ state }: { state: SaveState }) {
  const label = SAVE_LABELS[state];
  return (
    <p class={`opt-save opt-save-${state}`} role="status" data-testid="save-state">
      {state === 'saved' && <Icon name="check" size={14} />}
      {label ? t(label) : ''}
    </p>
  );
}
