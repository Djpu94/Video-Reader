import { useEffect, useId, useRef } from 'preact/hooks';
import type { Voice } from '@/lib/contracts';
import { formatSpeed, languageName, t } from '@/lib/i18n';
import { type Settings, type SettingsPatch, USER_RANGES } from '@/lib/settings/schema';
import { Icon, Isotype, Slider } from '@/lib/ui/components';
import { sliderHandlers, type UpdateOptions } from '@/lib/ui/use-settings';
import { chooseVoice, chosenVoiceId, voiceLanguage, voicesFor } from '@/lib/ui/voice/model';

/*
 * Bienvenida de 3 pasos: qué hace, voz y velocidad, todo listo. Se puede saltar en cualquier
 * momento. Vista pura: el contenedor guarda, suena y abre pestañas.
 */

export const ONBOARDING_STEPS = ['what', 'voice', 'try'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

const TITLES = {
  what: 'onboarding.what.title',
  voice: 'onboarding.voice.title',
  try: 'onboarding.try.title',
} as const;

/** Atajo para encender y apagar la lectura (el sugerido en el manifest). */
const TOGGLE_KEYS = ['Alt', 'Shift', 'L'] as const;

export interface OnboardingViewProps {
  step: OnboardingStep;
  settings: Settings | null;
  voices: readonly Voice[] | null;
  /** Idioma de la voz que se elige (el de la interfaz). */
  lang: string;
  onStep: (step: OnboardingStep) => void;
  onUpdate: (patch: SettingsPatch, opts?: UpdateOptions) => void;
  /** Muestra de una voz; sin id, la automática. */
  onSample: (voiceId: string | undefined) => void;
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
      <section class="ob-card" aria-labelledby="ob-title" data-step={props.step}>
        <header class="ob-top">
          {index > 0 ? (
            <button type="button" class="vr-link-btn" onClick={() => go(-1)}>
              {t('onboarding.back')}
            </button>
          ) : (
            <p class="ob-count">
              {t('onboarding.step', { current: index + 1, total: ONBOARDING_STEPS.length })}
            </p>
          )}
          <nav aria-label={t('onboarding.steps')}>
            <ol class="ob-steps">
              {ONBOARDING_STEPS.map((step, i) => (
                <li
                  key={step}
                  aria-current={step === props.step ? 'step' : undefined}
                  data-done={i <= index}
                >
                  <span class="vr-visually-hidden">
                    {t('onboarding.step', { current: i + 1, total: ONBOARDING_STEPS.length })}
                    {': '}
                    {t(TITLES[step])}
                  </span>
                </li>
              ))}
            </ol>
          </nav>
          {isLast ? (
            <span />
          ) : (
            <button type="button" class="vr-link-btn" onClick={props.onFinish}>
              {t('onboarding.skip')}
            </button>
          )}
        </header>

        <div class="ob-body">
          {props.step === 'what' && <Isotype size={72} />}
          {props.step === 'try' && <PlayerPreview />}
          <h1 id="ob-title" ref={heading} tabIndex={-1}>
            <span class="ob-num" aria-hidden="true">
              {index + 1}
            </span>
            {t(TITLES[props.step])}
          </h1>
          <StepBody {...props} />
        </div>

        <footer class="ob-footer">
          {props.step === 'what' && (
            <button type="button" class="vr-btn vr-btn-primary" onClick={() => go(1)}>
              {t('onboarding.start')}
            </button>
          )}
          {props.step === 'voice' && (
            <button type="button" class="vr-btn vr-btn-primary" onClick={() => go(1)}>
              {t('onboarding.next')}
            </button>
          )}
          {isLast && (
            <>
              <button type="button" class="vr-btn vr-btn-primary" onClick={props.onOpenYouTube}>
                {t('onboarding.try.open')}
              </button>
              <button type="button" class="vr-link-btn ob-later" onClick={props.onFinish}>
                {t('onboarding.finish')}
              </button>
            </>
          )}
        </footer>
      </section>
    </main>
  );
}

function StepBody(props: OnboardingViewProps) {
  switch (props.step) {
    case 'what':
      return <p class="ob-text">{t('onboarding.what.body')}</p>;
    case 'voice':
      return <VoiceStep {...props} />;
    case 'try':
      return (
        <p class="ob-text">
          {t('onboarding.try.body')}{' '}
          <span class="ob-keys">
            {TOGGLE_KEYS.map((key, i) => (
              <span key={key}>
                {i > 0 && ' + '}
                <kbd>{key}</kbd>
              </span>
            ))}
            .
          </span>
        </p>
      );
  }
}

/** El reproductor con el botón de Vozía junto a CC: dónde encontrarlo. */
function PlayerPreview() {
  return (
    <div class="ob-player" aria-hidden="true">
      <span class="ob-player-btn">
        <Icon name="logo" size={20} />
      </span>
    </div>
  );
}

function VoiceStep({ settings, voices, lang, onUpdate, onSample }: OnboardingViewProps) {
  const id = useId();
  if (!settings) return null;
  const installed = voicesFor(voices ?? [], lang).filter((voice) => voice.installed);
  const chosen = chosenVoiceId(settings, lang) ?? '';
  const choose = (voiceId: string) => {
    if (voiceId) onUpdate(chooseVoice(settings, lang, voiceId));
    else onUpdate({ voiceByLang: withoutLang(settings.voiceByLang, lang) });
  };
  const rows = [
    { id: '', name: t('onboarding.voice.auto'), detail: t('onboarding.voice.autoDetail') },
    ...installed.map((voice) => ({ id: voice.id, name: voice.name, detail: voiceLanguage(voice) })),
  ];
  return (
    <>
      <fieldset class="ob-voices">
        <legend class="vr-visually-hidden">
          {t('onboarding.voice.label', { lang: languageName(lang) })}
        </legend>
        {rows.map((row, i) => (
          <div key={row.id || 'auto'} class="ob-voice" data-selected={row.id === chosen}>
            <input
              id={`${id}-${i}`}
              type="radio"
              name={`${id}-voice`}
              checked={row.id === chosen}
              disabled={voices === null}
              onChange={() => choose(row.id)}
            />
            <label for={`${id}-${i}`}>
              <span class="ob-voice-name">{row.name}</span>
              <span class="vr-hint">{row.detail}</span>
            </label>
            <button
              type="button"
              class="vr-icon-btn ob-voice-play"
              aria-label={t('voice.listenLabel', { name: row.name })}
              onClick={() => onSample(row.id || undefined)}
            >
              <Icon name="play" size={14} />
            </button>
          </div>
        ))}
      </fieldset>
      <Slider
        label={t('speed.label')}
        value={settings.speed}
        {...USER_RANGES.speed}
        format={formatSpeed}
        {...sliderHandlers('speed', onUpdate)}
      />
      <p class="vr-hint">{t('onboarding.voice.body')}</p>
    </>
  );
}

function withoutLang(map: Record<string, string>, lang: string): Record<string, string> {
  const { [lang]: _removed, ...rest } = map;
  return rest;
}
