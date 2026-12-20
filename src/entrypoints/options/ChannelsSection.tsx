import type { Voice } from '@/lib/contracts';
import { formatSpeed, languageLabel, t } from '@/lib/i18n';
import { removeProfilePatch } from '@/lib/settings/profiles';
import type { ChannelProfile } from '@/lib/settings/schema';
import type { SectionProps } from './OptionsView';

/*
 * "Canales" (prompt 8): una tarjeta por perfil guardado. Los perfiles se crean desde el popup
 * («Recordar para este canal»); aquí se ven y se borran.
 */

interface Props extends SectionProps {
  voices: readonly Voice[] | null;
}

/** Resumen legible de un perfil: voces por idioma, velocidad y traducción. */
export function profileSummary(profile: ChannelProfile, voices: readonly Voice[] | null): string[] {
  const lines = Object.entries(profile.voiceByLang ?? {}).map(([lang, voiceId]) => {
    const name = voices?.find((v) => v.id === voiceId)?.name ?? voiceId;
    return t('channels.voice', { lang: languageLabel(lang), name });
  });
  if (profile.speed !== undefined) {
    lines.push(t('channels.speed', { speed: formatSpeed(profile.speed) }));
  }
  if (profile.translate?.enabled) {
    lines.push(t('channels.translate', { lang: languageLabel(profile.translate.target) }));
  }
  return lines;
}

export function ChannelsSection({ settings, voices, onUpdate }: Props) {
  const profiles = Object.entries(settings.channelProfiles).sort(
    ([, a], [, b]) => b.updatedAt - a.updatedAt,
  );
  return (
    <section class="opt-section" aria-labelledby="sec-canales">
      <h2 id="sec-canales">{t('options.channels')}</h2>
      <p class="opt-intro">{t('options.channels.intro')}</p>
      {profiles.length === 0 ? (
        <div class="vr-card opt-card">
          <p class="vr-hint">{t('channels.empty')}</p>
        </div>
      ) : (
        <ul class="opt-channels">
          {profiles.map(([channelId, profile]) => (
            <li key={channelId} class="vr-card opt-channel" data-testid={`channel-${channelId}`}>
              <h3>{profile.name}</h3>
              <ul class="opt-channel-summary">
                {profileSummary(profile, voices).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <button
                type="button"
                class="vr-btn vr-btn-soft vr-btn-sm"
                aria-label={t('channels.remove', { name: profile.name })}
                onClick={() => onUpdate(removeProfilePatch(settings, channelId))}
              >
                {t('channels.removeShort')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
