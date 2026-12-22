import { useEffect, useState } from 'preact/hooks';
import type { Voice } from '../../contracts';
import { t } from '../../i18n';
import type { Settings } from '../../settings/schema';
import { Modal } from '../components/Modal';
import { chosenVoiceId, favoriteVoiceId } from './model';
import type { NeuralVoiceControls } from './use-neural-voices';
import { VoiceList } from './VoiceList';

export interface VoicePickerProps {
  open: boolean;
  onClose: () => void;
  settings: Settings;
  voices: readonly Voice[];
  /** Idioma inicial del filtro (el de los subtítulos). */
  lang: string;
  onChoose: (lang: string, voice: Voice) => void;
  onToggleFavorite: (lang: string, voice: Voice) => void;
  onSample: (voice: Voice) => void;
  neural?: NeuralVoiceControls;
}

/** Selector de voz en un modal: filtro de idioma, muestra y favorita. */
export function VoicePicker({
  open,
  onClose,
  settings,
  voices,
  lang: initialLang,
  onChoose,
  onToggleFavorite,
  onSample,
  neural,
}: VoicePickerProps) {
  const [lang, setLang] = useState(initialLang);
  useEffect(() => {
    if (open) setLang(initialLang);
  }, [open, initialLang]);

  return (
    <Modal
      open={open}
      title={t('voice.picker.title')}
      subtitle={t('voice.picker.subtitle')}
      onClose={onClose}
      testId="voice-picker"
    >
      <VoiceList
        voices={voices}
        lang={lang}
        onLangChange={setLang}
        chosenId={chosenVoiceId(settings, lang) ?? favoriteVoiceId(settings, lang)}
        favoriteId={favoriteVoiceId(settings, lang)}
        onChoose={(v) => onChoose(lang, v)}
        onToggleFavorite={(v) => onToggleFavorite(lang, v)}
        onSample={onSample}
        neural={neural}
      />
    </Modal>
  );
}
