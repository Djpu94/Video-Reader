import { useId } from 'preact/hooks';
import type { Voice } from '../../contracts';
import { languageName, t } from '../../i18n';
import { Select } from '../components/Select';
import { baseLang, languagesOf, voiceLanguage, voicesFor } from './model';

export interface VoiceListProps {
  voices: readonly Voice[];
  lang: string;
  onLangChange: (lang: string) => void;
  chosenId: string | undefined;
  favoriteId: string | undefined;
  onChoose: (voice: Voice) => void;
  onToggleFavorite: (voice: Voice) => void;
  onSample: (voice: Voice) => void;
}

const capitalize = (s: string) => s.replace(/^./, (c) => c.toLocaleUpperCase('es'));

/**
 * Lista de voces con filtro de idioma: elegir (radio), oír una muestra y marcar favorita.
 * La usan el selector de voz del popup y la página de opciones.
 */
export function VoiceList({
  voices,
  lang,
  onLangChange,
  chosenId,
  favoriteId,
  onChoose,
  onToggleFavorite,
  onSample,
}: VoiceListProps) {
  const id = useId();
  const list = voicesFor(voices, lang);
  // La favorita primero.
  list.sort((a, b) => Number(b.id === favoriteId) - Number(a.id === favoriteId));
  const languages = languagesOf(voices, lang);

  return (
    <div class="vr-voice-list-wrap">
      <Select
        label={t('voice.picker.language')}
        value={baseLang(lang)}
        options={languages.map((l) => ({ value: l, label: capitalize(languageName(l)) }))}
        onChange={onLangChange}
        testId="voice-language"
      />
      <fieldset class="vr-voice-fieldset">
        <legend>{t('voice.picker.list', { lang: languageName(lang) })}</legend>
        {list.length === 0 ? (
          <p class="vr-voice-empty">{t('voice.none', { lang: languageName(lang) })}</p>
        ) : (
          <ul class="vr-voice-list">
            {list.map((v, i) => {
              const fav = v.id === favoriteId;
              const chosen = v.id === chosenId;
              const inputId = `${id}-${i}`;
              return (
                <li key={v.id} class="vr-voice-item" data-selected={chosen}>
                  <input
                    id={inputId}
                    type="radio"
                    name={`${id}-voice`}
                    value={v.id}
                    checked={chosen}
                    onChange={() => onChoose(v)}
                  />
                  <label for={inputId}>
                    <span class="vr-voice-name">{v.name}</span>
                    <span class="vr-voice-detail">{voiceLanguage(v)}</span>
                  </label>
                  <button
                    type="button"
                    class="vr-btn vr-btn-soft vr-btn-sm"
                    aria-label={t('voice.listenLabel', { name: v.name })}
                    onClick={() => onSample(v)}
                  >
                    <span aria-hidden="true">▶ </span>
                    {t('voice.listen')}
                  </button>
                  <button
                    type="button"
                    class="vr-icon-btn vr-star"
                    aria-pressed={fav}
                    aria-label={
                      fav
                        ? t('voice.unmarkFavorite', { name: v.name })
                        : t('voice.markFavorite', { name: v.name })
                    }
                    onClick={() => onToggleFavorite(v)}
                  >
                    <span aria-hidden="true">{fav ? '★' : '☆'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </fieldset>
    </div>
  );
}
