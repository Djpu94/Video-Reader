import { useId, useState } from 'preact/hooks';
import { t } from '@/lib/i18n';
import type { BackupError } from '@/lib/settings/backup';
import { Modal } from '@/lib/ui/components';

/*
 * "Copia y restablecer" y "Privacidad" (prompt 9). Vistas puras: el contenedor lee el archivo,
 * guarda y descarga.
 */

export const PRIVACY_POLICY_URL = 'https://github.com/Djpu94/Video-Reader/blob/main/PRIVACY.md';

export interface DataSectionProps {
  /** Último error al importar (null si no hubo). */
  importError: BackupError | 'too-big' | null;
  onExport: () => void;
  onImport: (file: File) => void;
  onReset: () => void;
}

/** Mensaje claro para cada motivo de rechazo de una copia. */
export function importErrorMessage(error: BackupError | 'too-big'): string {
  const reason = (() => {
    if (error === 'too-big') return t('data.import.tooBig');
    switch (error.code) {
      case 'not-json':
        return t('data.import.notJson');
      case 'not-ours':
        return t('data.import.notOurs');
      case 'newer':
        return t('data.import.newer');
      case 'invalid':
        return t('data.import.invalid', { field: error.field });
    }
  })();
  return t('data.import.error', { reason });
}

export function DataSection({ importError, onExport, onImport, onReset }: DataSectionProps) {
  const [confirming, setConfirming] = useState(false);
  const id = useId();
  return (
    <section class="opt-section" aria-labelledby="sec-datos">
      <h2 id="sec-datos">{t('options.data')}</h2>
      <p class="opt-intro">{t('options.data.intro')}</p>

      <div class="vr-card opt-card">
        <div class="opt-action">
          <div>
            <h3>{t('data.export')}</h3>
            <p class="vr-hint">{t('data.export.hint')}</p>
          </div>
          <button type="button" class="vr-btn vr-btn-soft vr-btn-sm" onClick={onExport}>
            {t('data.export')}
          </button>
        </div>
        <div class="opt-action">
          <div class="opt-field">
            <label for={`${id}-import`} class="opt-action-title">
              {t('data.import')}
            </label>
            <p class="vr-hint" id={`${id}-import-hint`}>
              {t('data.import.hint')}
            </p>
            <input
              id={`${id}-import`}
              type="file"
              accept="application/json,.json"
              aria-describedby={`${id}-import-hint${importError ? ` ${id}-import-error` : ''}`}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                if (file) onImport(file);
                e.currentTarget.value = '';
              }}
            />
            {importError && (
              <p id={`${id}-import-error`} class="opt-error" role="alert">
                {importErrorMessage(importError)}
              </p>
            )}
          </div>
        </div>
        <div class="opt-action">
          <div>
            <h3>{t('data.reset')}</h3>
            <p class="vr-hint">{t('data.reset.hint')}</p>
          </div>
          <button
            type="button"
            class="vr-btn vr-btn-soft vr-btn-sm opt-danger"
            onClick={() => setConfirming(true)}
          >
            {t('data.reset')}
          </button>
        </div>
      </div>

      <Modal
        open={confirming}
        title={t('data.reset.title')}
        onClose={() => setConfirming(false)}
        testId="reset-dialog"
      >
        <p>{t('data.reset.body')}</p>
        <div class="opt-dialog-actions">
          <button type="button" class="vr-btn vr-btn-soft" onClick={() => setConfirming(false)}>
            {t('data.reset.cancel')}
          </button>
          <button
            type="button"
            class="vr-btn vr-btn-primary"
            onClick={() => {
              setConfirming(false);
              onReset();
            }}
          >
            {t('data.reset.confirm')}
          </button>
        </div>
      </Modal>
    </section>
  );
}

const PERMISSIONS = [
  'privacy.perm.youtube',
  'privacy.perm.storage',
  'privacy.perm.offscreen',
  'privacy.perm.sidePanel',
  'privacy.perm.models',
] as const;

export function PrivacySection() {
  return (
    <section class="opt-section" aria-labelledby="sec-privacidad">
      <h2 id="sec-privacidad">{t('options.privacy')}</h2>
      <p class="opt-intro">{t('options.privacy.intro')}</p>
      <div class="vr-card opt-card">
        <ul class="opt-list">
          <li>{t('privacy.noTelemetry')}</li>
          <li>{t('privacy.local')}</li>
          <li>{t('privacy.storage')}</li>
          <li>{t('privacy.network')}</li>
        </ul>
      </div>
      <div class="vr-card opt-card">
        <h3>{t('privacy.permissions')}</h3>
        <ul class="opt-list">
          {PERMISSIONS.map((key) => (
            <li key={key}>{t(key)}</li>
          ))}
        </ul>
        <a href={PRIVACY_POLICY_URL} target="_blank" rel="noopener noreferrer">
          {t('privacy.policy')}
        </a>
      </div>
    </section>
  );
}
