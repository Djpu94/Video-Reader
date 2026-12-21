import { useEffect, useState } from 'preact/hooks';
import type { Voice } from '../../contracts';
import { sampleText } from '../../i18n';
import { isNeuralVoiceId } from '../../speech/neural/catalog';
import { runTtsJobOffscreen } from '../../speech/neural/neural-speech';
import { SystemSpeechProvider } from '../../speech/system-speech';
import { isAbortError } from '../../util/async';

/*
 * Voces del sistema vistas desde la página de la extensión: son las mismas que usa el content
 * script (speechSynthesis local), así que la muestra suena igual que la lectura.
 */

let provider: SystemSpeechProvider | null | undefined;
function getProvider(): SystemSpeechProvider | null {
  provider ??= typeof speechSynthesis === 'undefined' ? null : new SystemSpeechProvider();
  return provider;
}

/** Voces locales instaladas; null mientras cargan. */
export function useVoices(): Voice[] | null {
  const [voices, setVoices] = useState<Voice[] | null>(null);
  useEffect(() => {
    const p = getProvider();
    if (!p) {
      setVoices([]);
      return;
    }
    let alive = true;
    const load = () =>
      p
        .listVoices()
        .then((v) => alive && setVoices(v))
        .catch(() => alive && setVoices([]));
    void load();
    speechSynthesis.addEventListener('voiceschanged', load);
    return () => {
      alive = false;
      speechSynthesis.removeEventListener('voiceschanged', load);
    };
  }, []);
  return voices;
}

/** La voz que el sistema escogería para `lang` sin preferencia. */
export function autoVoiceId(lang: string): string | undefined {
  return getProvider()?.resolveVoiceId(lang);
}

let current: AbortController | undefined;

/** Dice la frase de muestra del idioma. Una nueva muestra corta la anterior. */
export async function playSample(
  lang: string,
  voiceId: string | undefined,
  opts: { speed: number; pitch: number; volume: number },
): Promise<void> {
  current?.abort();
  const controller = new AbortController();
  current = controller;
  if (isNeuralVoiceId(voiceId)) {
    // Voz natural: suena en el documento offscreen, igual que durante la lectura.
    const payload = {
      op: 'speak',
      voiceId,
      text: sampleText(lang),
      rate: opts.speed,
      volume: opts.volume,
    } as const;
    return runTtsJobOffscreen(payload, () => undefined, controller.signal).catch(
      (error: unknown) => {
        if (!controller.signal.aborted) throw error;
      },
    );
  }
  const p = getProvider();
  if (!p) throw new Error('speechSynthesis no disponible');
  try {
    await p.speak(
      {
        text: sampleText(lang),
        lang,
        ...(voiceId ? { voiceId } : {}),
        rate: opts.speed,
        pitch: opts.pitch,
        volume: opts.volume,
      },
      controller.signal,
    );
  } catch (error) {
    if (!isAbortError(error)) throw error;
  }
}
