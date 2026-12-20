import { useId, useState } from 'preact/hooks';
import { t } from '@/lib/i18n';
import type { ExportContent, ExportFormat } from '@/lib/subtitles/formats';
import { Select } from '@/lib/ui/components';

/*
 * "Archivos" del panel (prompt 9): exportar la transcripción (SRT o TXT; original, traducida o
 * ambas) y cargar un SRT/VTT propio para este vídeo. Vista pura: el contenedor lee y descarga.
 */

export interface FileToolsProps {
  /** Hay frases que exportar. */
  canExport: boolean;
  hasTranslation: boolean;
  /** Hay vídeo en la pestaña (para cargar un archivo). */
  canLoad: boolean;
  /** Nombre del archivo en uso, si los subtítulos salen de uno. */
  activeFile?: string | undefined;
  /** Error al leer el último archivo (mensaje para la persona). */
  error?: string | undefined;
  onExport: (format: ExportFormat, content: ExportContent) => void;
  onLoadFile: (file: File) => void;
  onClearFile: () => void;
}

export function FileTools(props: FileToolsProps) {
  const [isOpen, setOpen] = useState(false);
  const [format, setFormat] = useState<ExportFormat>('srt');
  const [content, setContent] = useState<ExportContent>('original');
  const bodyId = useId();
  const inputId = useId();
  const chosenContent = props.hasTranslation ? content : 'original';

  return (
    <section class="tp-files">
      <button
        type="button"
        class="vr-disclosure"
        aria-expanded={isOpen}
        aria-controls={bodyId}
        onClick={() => setOpen((open) => !open)}
      >
        <span>{t('files.toggle')}</span>
        <span class="vr-disclosure-icon" aria-hidden="true" />
      </button>
      <div id={bodyId} hidden={!isOpen} class="tp-files-body">
        <div class="tp-files-row">
          <Select
            label={t('files.format')}
            value={format}
            options={[
              { value: 'srt', label: t('files.format.srt') },
              { value: 'txt', label: t('files.format.txt') },
            ]}
            onChange={(value) => setFormat(value === 'txt' ? 'txt' : 'srt')}
          />
          {props.hasTranslation && (
            <Select
              label={t('files.content')}
              value={chosenContent}
              options={[
                { value: 'original', label: t('files.content.original') },
                { value: 'translated', label: t('files.content.translated') },
                { value: 'both', label: t('files.content.both') },
              ]}
              onChange={(value) => setContent(toContent(value))}
            />
          )}
        </div>
        <button
          type="button"
          class="vr-btn vr-btn-soft vr-btn-sm"
          disabled={!props.canExport}
          onClick={() => props.onExport(format, chosenContent)}
        >
          {t('files.export')}
        </button>

        <div class="tp-files-load">
          {props.activeFile ? (
            <p class="tp-files-active">
              <span>{t('files.active', { name: props.activeFile })}</span>
              <button type="button" class="vr-link-btn" onClick={props.onClearFile}>
                {t('files.clear')}
              </button>
            </p>
          ) : null}
          <label for={inputId} class="tp-files-label">
            {t('files.load')}
          </label>
          <span class="vr-hint">{t('files.load.hint')}</span>
          <input
            id={inputId}
            type="file"
            accept=".srt,.vtt,text/vtt,application/x-subrip"
            disabled={!props.canLoad}
            aria-describedby={props.error ? `${inputId}-error` : undefined}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              if (file) props.onLoadFile(file);
              e.currentTarget.value = ''; // permite volver a elegir el mismo archivo
            }}
          />
          {props.error && (
            <p id={`${inputId}-error`} class="tp-files-error" role="alert">
              {props.error}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function toContent(value: string): ExportContent {
  if (value === 'translated' || value === 'both') return value;
  return 'original';
}
