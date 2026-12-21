import type { Voice } from '../../contracts';
import { formatBytes, languageName, t } from '../../i18n';
import { Icon } from '../components/Icon';
import { ProgressBar } from '../components/ProgressBar';
import { Switch } from '../components/Switch';
import type { DownloadState } from './use-neural-voices';

export interface DubbingControlProps {
  dubbing: boolean;
  /** Idioma en el que se lee (el de la persona). */
  lang: string;
  /** Voz Kokoro para ese idioma; undefined si Kokoro no habla ese idioma; null si se comprueba. */
  kokoro: Voice | undefined | null;
  /** La voz elegida para el idioma ya es la de Kokoro. */
  usingKokoro: boolean;
  download: DownloadState | undefined;
  onToggle: (next: boolean) => void;
  /** Descargar la voz Kokoro (y elegirla al terminar). */
  onDownload: () => void;
  /** Elegir la voz Kokoro ya descargada. */
  onUse: () => void;
}

/**
 * "Doblar el vídeo" (prompt 11): silencia el audio original y lee los subtítulos en el idioma de
 * la persona con la voz natural Kokoro-82M (código abierto, sin coste ni límite, sin conexión).
 */
export function DubbingControl(props: DubbingControlProps) {
  const lang = languageName(props.lang);
  return (
    <div class="vr-dubbing" data-testid="dubbing">
      <Switch
        label={t('dubbing.label')}
        description={t('dubbing.hint', { lang })}
        checked={props.dubbing}
        onChange={props.onToggle}
        testId="toggle-dubbing"
      />
      <div class="vr-dubbing-status" aria-live="polite" data-testid="dubbing-status">
        <DubbingStatus {...props} langName={lang} />
      </div>
    </div>
  );
}

function DubbingStatus(props: DubbingControlProps & { langName: string }) {
  const { kokoro, download } = props;
  if (kokoro === null) return null;
  if (!kokoro) return <p class="vr-hint">{t('dubbing.noKokoro', { lang: props.langName })}</p>;
  if (download?.status === 'downloading') {
    const pct = Math.round(download.progress * 100);
    return (
      <>
        <p class="vr-hint">
          {t('dubbing.downloading')} {pct} %
        </p>
        <ProgressBar value={download.progress} label={t('dubbing.progressLabel')} />
      </>
    );
  }
  if (download?.status === 'error') {
    return (
      <>
        <p class="vr-translate-error">{t('dubbing.error')}</p>
        <button type="button" class="vr-btn vr-btn-soft vr-btn-sm" onClick={props.onDownload}>
          {t('dubbing.retry')}
        </button>
      </>
    );
  }
  if (!kokoro.installed) {
    return (
      <>
        <p class="vr-hint">
          {t('dubbing.needsDownload', { size: formatBytes(kokoro.sizeBytes ?? 0) })}
        </p>
        <button type="button" class="vr-btn vr-btn-soft vr-btn-sm" onClick={props.onDownload}>
          {t('dubbing.download')}
        </button>
      </>
    );
  }
  if (!props.usingKokoro) {
    return (
      <button type="button" class="vr-btn vr-btn-soft vr-btn-sm" onClick={props.onUse}>
        {t('dubbing.use', { name: kokoro.name })}
      </button>
    );
  }
  return (
    <p class="vr-translate-ok">
      <Icon name="check" size={16} />
      {t('dubbing.ready', { name: kokoro.name })}
    </p>
  );
}
