import type { Settings, SettingsPatch } from '../../settings/schema';
import { TranslateControl } from './TranslateControl';
import { useTranslationStatus } from './use-translation';

export interface TranslateSectionProps {
  settings: Settings;
  update: (patch: SettingsPatch) => void;
  /** Idioma de los subtítulos (null = desconocido / sin vídeo). */
  from: string | null;
}

/** "Traducir a…" conectado a los ajustes y al estado del paquete de idioma (popup y opciones). */
export function TranslateSection({ settings, update, from }: TranslateSectionProps) {
  const { enabled, target } = settings.translate;
  const { status, prepare } = useTranslationStatus(from, target);
  return (
    <TranslateControl
      enabled={enabled}
      target={target}
      from={from}
      status={status}
      onToggle={(next) => {
        update({ translate: { enabled: next } });
        // Dentro del clic: la Translator API solo descarga con un gesto del usuario.
        if (next && (status.kind === 'downloadable' || status.kind === 'error')) prepare();
      }}
      onTarget={(lang) => update({ translate: { target: lang } })}
      onDownload={prepare}
    />
  );
}
