import { abortError } from '../../util/async';
import type { SynthesizedAudio } from './engine';

/*
 * Reproducción en el documento offscreen. Se usa <audio> con `preservesPitch`: así el ajuste de
 * velocidad del planificador (vídeo a 1,25×, política "acelerar") no cambia el tono de la voz.
 */

export interface PlayOptions {
  /** Multiplicador sobre la velocidad a la que se sintetizó. */
  playbackRate: number;
  /** 0..1 */
  volume: number;
  signal: AbortSignal;
}

export interface AudioOutput {
  /** Resuelve al terminar; rechaza con AbortError si se cancela. */
  play(audio: SynthesizedAudio, options: PlayOptions): Promise<void>;
}

/** WAV PCM de 16 bits mono. */
export function encodeWav({ samples, sampleRate }: SynthesizedAudio): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeText = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeText(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true); // tamaño del bloque fmt
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // bytes por segundo
  view.setUint16(32, 2, true); // bytes por muestra
  view.setUint16(34, 16, true); // bits por muestra
  writeText(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(44 + i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  return buffer;
}

/** Salida real: un <audio> por locución, con su URL liberada al acabar. */
export function htmlAudioOutput(doc: Document): AudioOutput {
  return {
    play(audio, { playbackRate, volume, signal }) {
      if (signal.aborted) return Promise.reject(abortError());
      const url = URL.createObjectURL(new Blob([encodeWav(audio)], { type: 'audio/wav' }));
      const element = doc.createElement('audio');
      element.preservesPitch = true;
      element.src = url;
      element.volume = Math.min(1, Math.max(0, volume));
      return new Promise<void>((resolve, reject) => {
        const finish = (error?: Error) => {
          signal.removeEventListener('abort', onAbort);
          element.pause();
          element.removeAttribute('src');
          URL.revokeObjectURL(url);
          if (error) reject(error);
          else resolve();
        };
        const onAbort = () => finish(abortError());
        signal.addEventListener('abort', onAbort, { once: true });
        element.onended = () => finish();
        element.onerror = () => finish(new Error('No se pudo reproducir la voz neuronal'));
        // playbackRate tras fijar src: algunos navegadores lo reinician al cargar.
        element.playbackRate = Math.min(4, Math.max(0.25, playbackRate));
        element
          .play()
          .catch((error: unknown) =>
            finish(error instanceof Error ? error : new Error(String(error))),
          );
      });
    },
  };
}
