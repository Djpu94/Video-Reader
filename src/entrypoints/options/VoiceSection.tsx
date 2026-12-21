import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { Voice } from '@/lib/contracts';
import { formatPercent, formatPitch, formatSpeed, t, UI_LOCALE } from '@/lib/i18n';
import { USER_RANGES } from '@/lib/settings/schema';
import { Slider, Switch } from '@/lib/ui/components';
import { sliderHandlers } from '@/lib/ui/use-settings';
import { chooseVoice, chosenVoiceId, favoriteVoiceId, toggleFavorite } from '@/lib/ui/voice/model';
import type { NeuralVoiceControls } from '@/lib/ui/voice/use-neural-voices';
import { VoiceList } from '@/lib/ui/voice/VoiceList';
import type { SectionProps } from './OptionsView';

interface Props extends SectionProps {
  voices: readonly Voice[] | null;
  neural?: NeuralVoiceControls | undefined;
  dubbing?: ComponentChildren;
  onSample: (voice: Voice) => void;
}

/** "Voz y lectura": voces por idioma, doblaje, velocidad, tono, volumen y ducking. */
export function VoiceSection({ settings, voices, neural, dubbing, onUpdate, onSample }: Props) {
  const [lang, setLang] = useState<string>(UI_LOCALE);
  const favoriteId = favoriteVoiceId(settings, lang);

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
            chosenId={chosenVoiceId(settings, lang) ?? favoriteId}
            favoriteId={favoriteId}
            onChoose={(voice) => onUpdate(chooseVoice(settings, lang, voice.id))}
            onToggleFavorite={(voice) => onUpdate(toggleFavorite(settings, lang, voice.id))}
            onSample={onSample}
            neural={neural}
          />
        )}
      </div>

      {dubbing && (
        <div class="vr-card opt-card">
          <h3>{t('dubbing.section')}</h3>
          {dubbing}
        </div>
      )}

      <div class="vr-card opt-card">
        <h3>{t('options.reading')}</h3>
        <div class="opt-grid">
          <Slider
            label={t('speed.label')}
            value={settings.speed}
            {...USER_RANGES.speed}
            format={formatSpeed}
            {...sliderHandlers('speed', onUpdate)}
          />
          <Slider
            label={t('pitch.label')}
            value={settings.pitch}
            {...USER_RANGES.pitch}
            format={formatPitch}
            {...sliderHandlers('pitch', onUpdate)}
          />
          <Slider
            label={t('volume.label')}
            value={settings.volume}
            {...USER_RANGES.volume}
            format={formatPercent}
            {...sliderHandlers('volume', onUpdate)}
          />
        </div>
        <div class="opt-tiles">
          <Switch
            label={t('ducking.label')}
            description={t('ducking.hint')}
            checked={settings.ducking}
            onChange={(ducking) => onUpdate({ ducking })}
          />
          <Switch
            label={t('ccOnly.label')}
            description={t('ccOnly.hint')}
            checked={settings.ccOnly}
            onChange={(ccOnly) => onUpdate({ ccOnly })}
          />
          <Switch
            label={t('audioOnly.label')}
            description={t('audioOnly.hint')}
            checked={settings.audioOnly}
            onChange={(audioOnly) => onUpdate({ audioOnly })}
          />
        </div>
      </div>
    </section>
  );
}
