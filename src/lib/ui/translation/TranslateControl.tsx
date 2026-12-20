import { hasMessage, languageName, t } from '../../i18n';
import { TARGET_LANGS } from '../../translation/langs';
import { Select } from '../components/Select';
import { Switch } from '../components/Switch';
import type { TranslationStatus } from './use-translation';

export interface TranslateControlProps {
  enabled: boolean;
  target: string;
  /** Idioma de los subtítulos (null = no hay vídeo). */
  from: string | null;
  status: TranslationStatus;
  onToggle: (next: boolean) => void;
  onTarget: (lang: string) => void;
  onDownload: () => void;
}

const cap = (s: string) => s.replace(/^./, (c) => c.toLocaleUpperCase('es'));

function providerName(id: string): string {
  const key = `translate.provider.${id}`;
  return hasMessage(key) ? t(key) : id;
}

/** Interruptor "Traducir a…", idioma destino y estado/avance del paquete de idioma. */
export function TranslateControl(props: TranslateControlProps) {
  const { enabled, target, from, status } = props;
  const names = { from: languageName(from ?? ''), to: languageName(target) };
  return (
    <div class="vr-translate" data-testid="translate">
      <Switch
        label={t('translate.label', { lang: languageName(target) })}
        description={t('translate.hint')}
        checked={enabled}
        onChange={props.onToggle}
        testId="toggle-translate"
      />
      <Select
        label={t('translate.target')}
        value={target}
        options={TARGET_LANGS.map((l) => ({ value: l, label: cap(languageName(l)) }))}
        onChange={props.onTarget}
        testId="translate-target"
      />
      <TranslateStatusLine
        status={status}
        names={names}
        enabled={enabled}
        onDownload={props.onDownload}
      />
    </div>
  );
}

function TranslateStatusLine({
  status,
  names,
  enabled,
  onDownload,
}: {
  status: TranslationStatus;
  names: { from: string; to: string };
  enabled: boolean;
  onDownload: () => void;
}) {
  const body = (() => {
    switch (status.kind) {
      case 'idle':
        return <p class="vr-hint">{t('translate.noVideo')}</p>;
      case 'same':
        return <p class="vr-hint">{t('translate.same', { lang: names.to })}</p>;
      case 'checking':
        return <p class="vr-hint">{t('translate.checking')}</p>;
      case 'ready':
        return (
          <p class="vr-translate-ok">
            <span aria-hidden="true">✓ </span>
            {t('translate.ready', { provider: providerName(status.providerId) })}
          </p>
        );
      case 'downloadable':
        return (
          <>
            <p class="vr-hint">{t('translate.downloadable', names)}</p>
            {enabled && (
              <button type="button" class="vr-btn vr-btn-soft vr-btn-sm" onClick={onDownload}>
                {t('translate.download')}
              </button>
            )}
          </>
        );
      case 'downloading': {
        const pct = Math.round(status.progress * 100);
        return (
          <>
            <p class="vr-hint">
              {t('translate.downloading', names)} {pct} %
            </p>
            <div
              class="vr-progress"
              role="progressbar"
              aria-label={t('translate.progressLabel', names)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
            >
              <span style={{ width: `${pct}%` }} />
            </div>
          </>
        );
      }
      case 'unsupported':
        return <p class="vr-hint">{t('translate.unsupported', names)}</p>;
      case 'error':
        return (
          <>
            <p class="vr-translate-error">{t('translate.error')}</p>
            <button type="button" class="vr-btn vr-btn-soft vr-btn-sm" onClick={onDownload}>
              {t('translate.retry')}
            </button>
          </>
        );
    }
  })();
  return (
    <div
      class="vr-translate-status"
      aria-live="polite"
      data-testid="translate-status"
      data-kind={status.kind}
    >
      {body}
    </div>
  );
}
