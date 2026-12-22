import type { Voice } from '../../contracts';
import { languageName, t } from '../../i18n';
import { Icon } from '../components/Icon';
import { voiceLanguage } from './model';

export interface VoiceCardProps {
  voice: Voice | undefined;
  lang: string;
  auto: boolean;
  favorite: boolean;
  loading?: boolean;
  onSample: () => void;
}

/** Tarjeta de la voz que sonará: nombre, favorita, idioma y botón "Oír". */
export function VoiceCard({ voice, lang, auto, favorite, loading, onSample }: VoiceCardProps) {
  if (loading) return <p class="vr-voice-empty">{t('voice.loading')}</p>;
  if (!voice) {
    return (
      <div class="vr-voice-empty" data-testid="voice-none">
        <p>{t('voice.none', { lang: languageName(lang) })}</p>
        <p class="vr-hint">{t('voice.noneHint')}</p>
      </div>
    );
  }
  return (
    <div class="vr-voice-card" data-testid="voice-card">
      <span class="vr-avatar" aria-hidden="true">
        {voice.name.trim().charAt(0).toUpperCase()}
      </span>
      <div class="vr-voice-meta">
        <p class="vr-voice-name">
          {voice.name}
          {auto && <span class="vr-voice-auto"> ({t('voice.auto')})</span>}
          {favorite && (
            <span class="vr-fav-badge">
              <Icon name="star" size={12} filled />
              {t('voice.favorite')}
            </span>
          )}
        </p>
        <p class="vr-voice-detail">
          {voice.quality === 'neural'
            ? t('voice.detailNatural', { lang: voiceLanguage(voice) })
            : t('voice.detail', { lang: voiceLanguage(voice) })}
        </p>
      </div>
      <button
        type="button"
        class="vr-icon-btn vr-play-btn"
        aria-label={t('voice.listenLabel', { name: voice.name })}
        onClick={onSample}
      >
        <Icon name="play" size={16} />
      </button>
    </div>
  );
}
