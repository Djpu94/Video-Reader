import { useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { t, UI_LOCALE } from '@/lib/i18n';
import { Toast, useToast } from '@/lib/ui/components';
import { useSettings } from '@/lib/ui/use-settings';
import { chosenVoiceId } from '@/lib/ui/voice/model';
import { playSample, useVoices } from '@/lib/ui/voice/use-voices';
import { type OnboardingStep, OnboardingView } from './OnboardingView';

const YOUTUBE_URL = 'https://www.youtube.com/';

/** Contenedor de la bienvenida: ajustes, voces del sistema, muestra y pestañas. */
export function OnboardingApp() {
  const { settings, update, flush } = useSettings();
  const voices = useVoices();
  const [step, setStep] = useState<OnboardingStep>('what');
  const toast = useToast();
  const lang = UI_LOCALE;

  const close = () =>
    void flush().then(() => {
      window.close();
    });

  return (
    <>
      <OnboardingView
        step={step}
        settings={settings}
        voices={voices}
        lang={lang}
        onStep={setStep}
        onUpdate={(patch, opts) => void update(patch, opts)}
        onSample={() => {
          if (!settings) return;
          playSample(lang, chosenVoiceId(settings, lang), settings).catch(() =>
            toast.show(t('voice.sampleError'), 'error'),
          );
        }}
        onOpenYouTube={() => void flush().then(() => browser.tabs.create({ url: YOUTUBE_URL }))}
        onFinish={close}
      />
      <Toast message={toast.message} />
    </>
  );
}
