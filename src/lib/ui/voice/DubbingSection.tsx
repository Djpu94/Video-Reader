import { useEffect, useState } from 'preact/hooks';
import type { Voice } from '../../contracts';
import type { Settings, SettingsPatch } from '../../settings/schema';
import { isKokoroVoiceId } from '../../speech/neural/catalog';
import { DubbingControl } from './DubbingControl';
import { chooseVoice, chosenVoiceId, voicesFor } from './model';
import type { NeuralVoices } from './use-neural-voices';

export interface DubbingSectionProps {
  settings: Settings;
  update: (patch: SettingsPatch) => void;
  /** Idioma en el que se lee. */
  lang: string;
  neural: Pick<NeuralVoices, 'voices' | 'controls'>;
}

/**
 * Voz Kokoro para `lang`: la ya elegida si es Kokoro; si no, la primera descargada; si no, la
 * primera del catálogo (la mejor valorada). null mientras se comprueba qué hay descargado.
 */
export function kokoroFor(
  voices: readonly Voice[],
  lang: string,
  chosenId: string | undefined,
): Voice | undefined | null {
  if (!voices.length) return null;
  const kokoro = voicesFor(voices, lang).filter((v) => isKokoroVoiceId(v.id));
  const byCatalog = voices.filter((v) => kokoro.includes(v)); // orden del catálogo
  return (
    byCatalog.find((v) => v.id === chosenId) ?? byCatalog.find((v) => v.installed) ?? byCatalog[0]
  );
}

/** "Doblar el vídeo" conectado a los ajustes y a la descarga de la voz (popup y opciones). */
export function DubbingSection({ settings, update, lang, neural }: DubbingSectionProps) {
  const chosenId = chosenVoiceId(settings, lang);
  const kokoro = kokoroFor(neural.voices, lang, chosenId);
  /** Voz que se elegirá en cuanto termine su descarga. */
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    if (!pending || kokoro?.id !== pending || !kokoro.installed) return;
    setPending(null);
    update(chooseVoice(settings, lang, pending));
  }, [pending, kokoro?.id, kokoro?.installed]);

  const prepare = () => {
    if (!kokoro) return;
    if (kokoro.installed) {
      if (chosenId !== kokoro.id) update(chooseVoice(settings, lang, kokoro.id));
      return;
    }
    setPending(kokoro.id);
    neural.controls.onDownload(kokoro);
  };

  return (
    <DubbingControl
      dubbing={settings.dubbing}
      lang={lang}
      kokoro={kokoro}
      usingKokoro={Boolean(kokoro && chosenId === kokoro.id)}
      download={kokoro ? neural.controls.downloads.get(kokoro.id) : undefined}
      onToggle={(next) => {
        update({ dubbing: next });
        if (next) prepare();
      }}
      onDownload={prepare}
      onUse={prepare}
    />
  );
}
