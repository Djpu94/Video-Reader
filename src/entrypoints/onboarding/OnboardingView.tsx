import { useEffect, useRef } from 'preact/hooks';
import type { Voice } from '@/lib/contracts';
import { formatSpeed, languageName, t } from '@/lib/i18n';
import { type Settings, type SettingsPatch, USER_RANGES } from '@/lib/settings/schema';
import { Select, Slider } from '@/lib/ui/components';
import { sliderHandlers, type UpdateOptions } from '@/lib/ui/use-settings';
import { chooseVoice, chosenVoiceId, voicesFor } from '@/lib/ui/voice/model';

/*
 * Bienvenida de 3 pasos (prompt 9): qué hace, voz y velocidad, probar. Se puede saltar en
 * cualquier momento. Vista pura: el contenedor guarda, suena y abre pestañas.
 */

export const ONBOARDING_STEPS = ['what', 'voice', 'try'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

const TITLES = {
  what: 'onboarding.what.title',
  voice: 'onboarding.voice.title',
  try: 'onboarding.try.title',
} as const;

export interface OnboardingViewProps {
  step: OnboardingStep;
  settings: Settings | null;
  voices: readonly Voice[] | null;
  /** Idioma de la voz que se elige (el de la interfaz). */
  lang: string;
  onStep: (step: OnboardingStep) => void;
  onUpdate: (patch: SettingsPatch, opts?: UpdateOptions) => void;
  onSample: () => void;
  onOpenYouTube: () => void;
  /** Saltar o terminar: cierra la bienvenida. */
  onFinish: () => void;
}

export function OnboardingView(props: OnboardingViewProps) {
  const index = ONBOARDING_STEPS.indexOf(props.step);
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  // Al cambiar de paso, el foco va al título (los lectores de pantalla lo anuncian).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus();
  }, [props.step]);

  const go = (delta: number) => {
    const next = ONBOARDING_STEPS[index + delta];
    if (next) props.onStep(next);
  };
  const isLast = index === ONBOARDING_STEPS.length - 1;

  return (
    <main class="ob">
      <header class="ob-header">
        <p class="ob-brand">{t('app.name')}</p>
        <button type="button" class="vr-link-btn" onClick={props.onFinish}>
          {t('onboarding.skip')}
        </button>
      </header>

      <nav aria-label={t('onboarding.steps')}>
        <ol class="ob-steps">
          {ONBOARDING_STEPS.map((step, i) => (
            <li key={step} aria-current={step === props.step ? 'step' : undefined}>
              <span class="ob-step-num" aria-hidden="true">
                {i + 1}
              </span>
              {t(TITLES[step])}
            </li>
          ))}
        </ol>
      </nav>

      <section class="vr-card ob-card" aria-labelledby="ob-title">
        <p class="vr-hint">
          {t('onboarding.step', { current: index + 1, total: ONBOARDING_STEPS.length })}
        </p>
        <h1 id="ob-title" ref={heading} tabIndex={-1}>
          {t(TITLES[props.step])}
        </h1>
        <StepBody {...props} />
      </section>

      <footer class="ob-footer">
        {index > 0 ? (
          <button type="button" class="vr-btn vr-btn-soft" onClick={() => go(-1)}>
            {t('onboarding.back')}
          </button>
        ) : (
          <span />
        )}
        <button
          type="button"
          class="vr-btn vr-btn-primary"
          onClick={() => (isLast ? props.onFinish() : go(1))}
        >
          {isLast ? t('onboarding.finish') : t('onboarding.next')}
        </button>
      </footer>
    </main>
  );
}

function StepBody(props: OnboardingViewProps) {
  switch (props.step) {
    case 'what':
      return (
        <>
          <p>{t('onboarding.what.body')}</p>
          <ul class="ob-points">
            <li>{t('onboarding.what.point1')}</li>
            <li>{t('onboarding.what.point2')}</li>
          </ul>
        </>
      );
    case 'voice':
      return <VoiceStep {...props} />;
    case 'try':
      return (
        <>
          <p>{t('onboarding.try.body')}</p>
          <div class="ob-actions">
            <button type="button" class="vr-btn vr-btn-soft" onClick={props.onSample}>
              {t('onboarding.try.listen')}
            </button>
            <button type="button" class="vr-btn vr-btn-primary" onClick={props.onOpenYouTube}>
              {t('onboarding.try.open')}
            </button>
          </div>
        </>
      );
  }
}

function VoiceStep({ settings, voices, lang, onUpdate, onSample }: OnboardingViewProps) {
  if (!settings) return null;
  const installed = voicesFor(voices ?? [], lang).filter((voice) => voice.installed);
  const options = [
    { value: '', label: t('onboarding.voice.auto') },
    ...installed.map((voice) => ({ value: voice.id, label: voice.name })),
  ];
  return (
    <>
      <p>{t('onboarding.voice.body')}</p>
      <Select
        label={t('onboarding.voice.label', { lang: languageName(lang) })}
        value={chosenVoiceId(settings, lang) ?? ''}
        options={options}
        disabled={voices === null}
        onChange={(id) => {
          if (id) onUpdate(chooseVoice(settings, lang, id));
          else onUpdate({ voiceByLang: withoutLang(settings.voiceByLang, lang) });
        }}
      />
      <Slider
        label={t('speed.label')}
        value={settings.speed}
        {...USER_RANGES.speed}
        format={formatSpeed}
        {...sliderHandlers('speed', onUpdate)}
      />
      <button type="button" class="vr-btn vr-btn-soft vr-btn-sm ob-sample" onClick={onSample}>
        {t('onboarding.try.listen')}
      </button>
    </>
  );
}

function withoutLang(map: Record<string, string>, lang: string): Record<string, string> {
  const { [lang]: _removed, ...rest } = map;
  return rest;
}
