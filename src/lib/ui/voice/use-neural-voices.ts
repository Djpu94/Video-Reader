import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Voice } from '../../contracts';
import { NEURAL_CATALOG, type NeuralCatalog, toNeuralVoice } from '../../speech/neural/catalog';
import { CorruptVoiceError, opfsFileStore, VoiceStore } from '../../speech/neural/voice-store';
import { isAbortError } from '../../util/async';

/*
 * Voces "Natural" vistas desde popup y opciones: cuáles están descargadas (OPFS del origen de la
 * extensión) y su descarga, con avance y cancelación. Cerrar la página cancela la descarga.
 */

export type DownloadState =
  { status: 'downloading'; progress: number } | { status: 'error'; reason: 'corrupt' | 'failed' };

/** Lo que la lista de voces necesita para descargar, cancelar y borrar voces naturales. */
export interface NeuralVoiceControls {
  downloads: ReadonlyMap<string, DownloadState>;
  onDownload: (voice: Voice) => void;
  onCancelDownload: (voice: Voice) => void;
  /** Solo en opciones. */
  onRemove?: (voice: Voice) => void;
}

export interface NeuralVoices {
  /** Catálogo con `installed` al día; vacío mientras se comprueba. */
  voices: readonly Voice[];
  controls: NeuralVoiceControls;
  remove: (voice: Voice) => Promise<void>;
}

let defaultStore: VoiceStore | undefined;
const getDefaultStore = () => {
  defaultStore ??= new VoiceStore({ files: opfsFileStore() });
  return defaultStore;
};

export function useNeuralVoices(
  store: VoiceStore = getDefaultStore(),
  catalog: NeuralCatalog = NEURAL_CATALOG,
): NeuralVoices {
  const [installed, setInstalled] = useState<ReadonlySet<string> | null>(null);
  const [downloads, setDownloads] = useState<ReadonlyMap<string, DownloadState>>(new Map());
  const controllers = useRef(new Map<string, AbortController>());

  const refresh = () =>
    store
      .installedIds()
      .catch(() => new Set<string>()) // sin OPFS (tests, contextos raros): ninguna instalada
      .then(setInstalled);

  useEffect(() => {
    void refresh();
    const running = controllers.current;
    return () => {
      for (const controller of running.values()) controller.abort();
    };
  }, []);

  const setDownload = (voiceId: string, state: DownloadState | undefined) =>
    setDownloads((current) => {
      const next = new Map(current);
      if (state) next.set(voiceId, state);
      else next.delete(voiceId);
      return next;
    });

  const download = (voice: Voice) => {
    if (controllers.current.has(voice.id)) return;
    const controller = new AbortController();
    controllers.current.set(voice.id, controller);
    let shownPercent = -1;
    setDownload(voice.id, { status: 'downloading', progress: 0 });
    store
      .install(voice.id, {
        signal: controller.signal,
        onProgress: (progress) => {
          const percent = Math.floor(progress * 100);
          if (percent === shownPercent) return; // un render por punto porcentual
          shownPercent = percent;
          setDownload(voice.id, { status: 'downloading', progress });
        },
      })
      .then(async () => {
        setDownload(voice.id, undefined);
        await refresh();
      })
      .catch((error: unknown) => {
        if (isAbortError(error) || controller.signal.aborted) setDownload(voice.id, undefined);
        else {
          const reason = error instanceof CorruptVoiceError ? 'corrupt' : 'failed';
          setDownload(voice.id, { status: 'error', reason });
        }
      })
      .finally(() => controllers.current.delete(voice.id));
  };

  const remove = async (voice: Voice) => {
    await store.remove(voice.id);
    await refresh();
  };

  const voices = useMemo(
    () =>
      installed ? catalog.voices.map((entry) => toNeuralVoice(entry, installed.has(entry.id))) : [],
    [installed, catalog],
  );

  return {
    voices,
    remove,
    controls: {
      downloads,
      onDownload: download,
      onCancelDownload: (voice) => controllers.current.get(voice.id)?.abort(),
      onRemove: (voice) => void remove(voice),
    },
  };
}
