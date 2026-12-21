import { useEffect, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import type { Voice } from '@/lib/contracts';
import { t, UI_LOCALE } from '@/lib/i18n';
import {
  type BackupError,
  backupFileName,
  createBackup,
  MAX_BACKUP_BYTES,
  parseBackup,
} from '@/lib/settings/backup';
import { getSettings, replaceSettings, resetSettings } from '@/lib/settings/store';
import { Toast, useToast } from '@/lib/ui/components';
import { downloadText, FileTooLargeError, readTextFile } from '@/lib/ui/files';
import { useSettings } from '@/lib/ui/use-settings';
import { DubbingSection } from '@/lib/ui/voice/DubbingSection';
import { chosenVoiceId, favoriteVoiceId } from '@/lib/ui/voice/model';
import { useNeuralVoices } from '@/lib/ui/voice/use-neural-voices';
import { playSample, useVoices } from '@/lib/ui/voice/use-voices';
import { isSection, OptionsView, type Section, type Shortcut } from './OptionsView';

const SHORTCUTS_PAGE = 'chrome://extensions/shortcuts';

/** Contenedor de la página de opciones: conecta ajustes, voces, atajos y la sección del hash. */
export function OptionsApp() {
  const { settings, update, flush, saveState } = useSettings();
  const [importError, setImportError] = useState<BackupError | 'too-big' | null>(null);
  const systemVoices = useVoices();
  const neural = useNeuralVoices();
  const voices = systemVoices && [...systemVoices, ...neural.voices];
  const shortcuts = useShortcuts();
  const section = useHashSection();
  const toast = useToast();

  const sample = (voice: Voice) => {
    if (!settings) return;
    playSample(voice.lang, voice.id, settings).catch(() =>
      toast.show(t('voice.sampleError'), 'error'),
    );
  };

  /** «Oír» del diccionario: con la voz que se usa para el idioma de la página. */
  const say = (text: string) => {
    if (!settings) return;
    const lang = UI_LOCALE;
    const voiceId = chosenVoiceId(settings, lang) ?? favoriteVoiceId(settings, lang);
    playSample(lang, voiceId, settings, text).catch(() =>
      toast.show(t('voice.sampleError'), 'error'),
    );
  };

  const data = {
    importError,
    onExport: () =>
      void flush()
        .then(() => getSettings())
        .then((saved) => downloadText(createBackup(saved), backupFileName(), 'application/json')),
    onImport: (file: File) =>
      void (async () => {
        setImportError(null);
        try {
          const result = parseBackup(await readTextFile(file, MAX_BACKUP_BYTES));
          if (!result.ok) {
            setImportError(result.error); // no se toca nada
            return;
          }
          await flush();
          await replaceSettings(result.settings);
          toast.show(t('data.imported'));
        } catch (error) {
          if (error instanceof FileTooLargeError) setImportError('too-big');
          else {
            console.warn('[Lee YouTube opciones] importar', error);
            toast.show(t('options.saveError'), 'error');
          }
        }
      })(),
    onReset: () =>
      void flush()
        .then(() => resetSettings())
        .then(() => toast.show(t('data.reset.done')))
        .catch((error: unknown) => {
          console.warn('[Lee YouTube opciones] restablecer', error);
          toast.show(t('options.saveError'), 'error');
        }),
  };

  return (
    <>
      <OptionsView
        section={section}
        settings={settings}
        voices={voices}
        neural={{
          ...neural.controls,
          onRemove: (voice) =>
            void neural
              .remove(voice)
              .then(() => toast.show(t('voice.removed', { name: voice.name }))),
        }}
        dubbing={
          settings && (
            <DubbingSection
              settings={settings}
              update={(patch) => void update(patch)}
              lang={settings.translate.target}
              neural={neural}
            />
          )
        }
        shortcuts={shortcuts}
        saveState={saveState}
        onUpdate={(patch, opts) => void update(patch, opts)}
        onSample={sample}
        onSay={say}
        data={data}
        onChangeShortcuts={() => void browser.tabs.create({ url: SHORTCUTS_PAGE })}
      />
      <Toast message={toast.message} />
    </>
  );
}

function sectionFromHash(): Section {
  const id = location.hash.slice(1);
  return isSection(id) ? id : 'voz';
}

/** Sección activa según `#voz`, `#sync` o `#traduccion` (los enlaces del popup llegan así). */
function useHashSection(): Section {
  const [section, setSection] = useState<Section>(sectionFromHash);
  useEffect(() => {
    const onHash = () => setSection(sectionFromHash());
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  return section;
}

/** Atajos registrados en Chrome (la persona puede haberlos cambiado). `null` mientras carga. */
function useShortcuts(): readonly Shortcut[] | null {
  const [shortcuts, setShortcuts] = useState<readonly Shortcut[] | null>(null);
  useEffect(() => {
    let active = true;
    // commands.getAll puede lanzar de forma síncrona en entornos sin la API (tests).
    Promise.resolve()
      .then(() => browser.commands.getAll())
      .then((all) => all.filter((c) => c.name && !c.name.startsWith('_')).map(toShortcut))
      .catch((): Shortcut[] => [])
      .then((list) => {
        if (active) setShortcuts(list);
      });
    return () => {
      active = false;
    };
  }, []);
  return shortcuts;
}

function toShortcut(command: { name?: string; description?: string; shortcut?: string }): Shortcut {
  return {
    name: command.name ?? '',
    description: command.description ?? '',
    shortcut: command.shortcut ?? '',
  };
}
