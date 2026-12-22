import { useId } from 'preact/hooks';
import type { Voice } from '../../contracts';
import { formatBytes, formatPercent, languageLabel, languageName, t } from '../../i18n';
import { Chip } from '../components/Chip';
import { Icon } from '../components/Icon';
import { ProgressBar } from '../components/ProgressBar';
import { Select } from '../components/Select';
import { baseLang, languagesOf, voiceLanguage, voicesFor } from './model';
import type { DownloadState, NeuralVoiceControls } from './use-neural-voices';

export interface VoiceListProps {
  voices: readonly Voice[];
  lang: string;
  onLangChange: (lang: string) => void;
  chosenId: string | undefined;
  favoriteId: string | undefined;
  onChoose: (voice: Voice) => void;
  onToggleFavorite: (voice: Voice) => void;
  onSample: (voice: Voice) => void;
  /** Descarga y borrado de voces "Natural" (sin esto no se ofrecen acciones de descarga). */
  neural?: NeuralVoiceControls | undefined;
}

/**
 * Lista de voces con filtro de idioma: elegir (radio), oír una muestra y marcar favorita.
 * Las voces "Natural" se descargan aquí antes de poder elegirlas.
 * La usan el selector de voz del popup y la página de opciones.
 */
export function VoiceList(props: VoiceListProps) {
  const { voices, lang, favoriteId } = props;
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
        options={languages.map((l) => ({ value: l, label: languageLabel(l) }))}
        onChange={props.onLangChange}
        testId="voice-language"
      />
      <fieldset class="vr-voice-fieldset">
        <legend>{t('voice.picker.list', { lang: languageName(lang) })}</legend>
        {list.length === 0 ? (
          <p class="vr-voice-empty">{t('voice.none', { lang: languageName(lang) })}</p>
        ) : (
          <ul class="vr-voice-list">
            {list.map((voice, index) => (
              <VoiceRow
                key={voice.id}
                {...props}
                voice={voice}
                inputId={`${id}-${index}`}
                groupName={`${id}-voice`}
              />
            ))}
          </ul>
        )}
      </fieldset>
      {props.neural && (
        <p class="vr-voice-note">
          <Icon name="shield" size={16} />
          {t('voice.picker.note')}
        </p>
      )}
    </div>
  );
}

interface VoiceRowProps extends VoiceListProps {
  voice: Voice;
  inputId: string;
  groupName: string;
}

function VoiceRow(props: VoiceRowProps) {
  const { voice, neural } = props;
  const isFavorite = voice.id === props.favoriteId;
  const isChosen = voice.id === props.chosenId;
  const isNatural = voice.quality === 'neural';
  const download = neural?.downloads.get(voice.id);
  const hintId = `${props.inputId}-hint`;

  return (
    <li class="vr-voice-item" data-selected={isChosen} data-testid={`voice-${voice.id}`}>
      <input
        id={props.inputId}
        type="radio"
        name={props.groupName}
        value={voice.id}
        checked={isChosen}
        disabled={!voice.installed}
        aria-describedby={voice.installed ? undefined : hintId}
        onChange={() => props.onChoose(voice)}
      />
      <label for={props.inputId}>
        <span class="vr-voice-name">
          {voice.name} {isNatural ? <Chip tone="accent">{t('voice.natural')}</Chip> : null}
        </span>
        <span class="vr-voice-detail">
          {voiceLanguage(voice)}
          {isNatural && voice.installed && ` · ${t('voice.offlineReady')}`}
          {isNatural && !voice.installed && ` · ${formatBytes(voice.sizeBytes ?? 0)}`}
        </span>
        {!voice.installed && (
          <span id={hintId} class="vr-visually-hidden">
            {t('voice.needsDownload')}
          </span>
        )}
      </label>
      {voice.installed ? (
        <InstalledActions {...props} isFavorite={isFavorite} />
      ) : (
        neural && <DownloadActions voice={voice} download={download} controls={neural} />
      )}
    </li>
  );
}

function InstalledActions(props: VoiceRowProps & { isFavorite: boolean }) {
  const { voice, isFavorite } = props;
  const onRemove = voice.quality === 'neural' ? props.neural?.onRemove : undefined;
  const size = formatBytes(voice.sizeBytes ?? 0);
  return (
    <>
      <button
        type="button"
        class="vr-icon-btn vr-play-btn"
        aria-label={t('voice.listenLabel', { name: voice.name })}
        onClick={() => props.onSample(voice)}
      >
        <Icon name="play" size={14} />
      </button>
      <button
        type="button"
        class="vr-icon-btn vr-star"
        aria-pressed={isFavorite}
        aria-label={
          isFavorite
            ? t('voice.unmarkFavorite', { name: voice.name })
            : t('voice.markFavorite', { name: voice.name })
        }
        onClick={() => props.onToggleFavorite(voice)}
      >
        <Icon name="star" size={18} filled={isFavorite} />
      </button>
      {onRemove && (
        <button
          type="button"
          class="vr-btn vr-btn-soft vr-btn-sm"
          aria-label={t('voice.removeLabel', { name: voice.name, size })}
          onClick={() => onRemove(voice)}
        >
          {t('voice.remove')}
        </button>
      )}
    </>
  );
}

function DownloadActions(props: {
  voice: Voice;
  download: DownloadState | undefined;
  controls: NeuralVoiceControls;
}) {
  const { voice, download, controls } = props;
  const size = formatBytes(voice.sizeBytes ?? 0);

  if (download?.status === 'downloading') {
    const percent = formatPercent(download.progress);
    return (
      <div class="vr-voice-download" aria-live="polite">
        <p class="vr-hint">{t('voice.downloading', { percent })}</p>
        <ProgressBar value={download.progress} label={t('voice.downloading', { percent })} />
        <button
          type="button"
          class="vr-btn vr-btn-soft vr-btn-sm"
          aria-label={t('voice.downloadCancelLabel', { name: voice.name })}
          onClick={() => controls.onCancelDownload(voice)}
        >
          {t('voice.downloadCancel')}
        </button>
      </div>
    );
  }

  return (
    <div class="vr-voice-download">
      {download?.status === 'error' && (
        <p class="vr-voice-error" role="alert">
          {download.reason === 'corrupt'
            ? t('voice.downloadCorrupt', { name: voice.name })
            : t('voice.downloadError', { name: voice.name })}
        </p>
      )}
      <button
        type="button"
        class="vr-btn vr-btn-soft vr-btn-sm"
        aria-label={t('voice.downloadLabel', { name: voice.name, size })}
        onClick={() => controls.onDownload(voice)}
      >
        {t('voice.download', { size })}
      </button>
    </div>
  );
}
