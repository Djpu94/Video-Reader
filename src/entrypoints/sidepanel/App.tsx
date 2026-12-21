import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { SpeechWord, TranscriptLine } from '@/lib/contracts';
import { t } from '@/lib/i18n';
import { sendToTab } from '@/lib/messaging/bus';
import {
  exportFileName,
  exportTranscript,
  MAX_SUBTITLE_FILE_BYTES,
  parseSubtitleFile,
  SubtitleFileError,
} from '@/lib/subtitles/formats';
import { downloadText, FileTooLargeError, readTextFile } from '@/lib/ui/files';
import { deriveStatus } from '@/lib/ui/status';
import { onUiMessage } from '@/lib/ui/ui-events';
import { SLIDER_DEBOUNCE_MS, useSettings } from '@/lib/ui/use-settings';
import { useTabState } from '@/lib/ui/use-tab-state';
import { PanelView } from './PanelView';
import { EMPTY_TRANSCRIPT, mergeTranscript, type TranscriptData } from './transcript-model';

/**
 * Contenedor del panel lateral. Solo habla por el bus con el content script de la pestaña
 * activa (estado, frases, palabra que suena); nunca toca la página.
 */
export function App() {
  const tab = useTabState();
  const { settings, update } = useSettings();
  const transcript = useTranscript(tab.tabId);
  const word = useSpeechWord(tab.tabId);
  const currentId = useLastCueId(tab.playback?.currentCueId ?? null, transcript.videoId);
  const [paused, setPaused] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [fileError, setFileError] = useState<string | undefined>(undefined);

  const playbackStatus = tab.playback?.status;
  useEffect(() => {
    if (playbackStatus === 'paused') setPaused(true);
    else if (playbackStatus === 'reading') setPaused(false);
  }, [playbackStatus]);

  const status = deriveStatus({
    enabled: settings?.enabled ?? true,
    videoId: tab.videoId,
    subtitles: tab.subtitles,
    playback: tab.playback,
  });
  const tabId = tab.tabId;
  const activeFile = tab.subtitles?.source === 'file' ? tab.subtitles.track?.label : undefined;

  const loadFile = async (file: File) => {
    if (tabId == null) return;
    setFileError(undefined);
    try {
      const text = await readTextFile(file, MAX_SUBTITLE_FILE_BYTES);
      const { cues } = parseSubtitleFile(text, file.name);
      const name = file.name.slice(0, 200) || 'subtitulos.srt';
      const result = await sendToTab(tabId, {
        type: 'content/load-subtitle-file',
        file: { name, cues },
      });
      if (!result.loaded) setFileError(t('files.error.noVideo'));
    } catch (error) {
      setFileError(fileErrorMessage(error));
    }
  };

  return (
    <PanelView
      status={status}
      title={tab.title}
      transcript={transcript}
      currentId={currentId}
      word={word?.cueId === currentId ? word : null}
      settings={settings}
      paused={paused}
      busy={busy}
      // Clics seguidos en −/+ se guardan juntos (cuota de storage.sync).
      onUpdate={(patch) => void update(patch, { debounceMs: SLIDER_DEBOUNCE_MS })}
      onTogglePause={() => {
        if (tabId == null) return;
        void sendToTab(tabId, { type: 'content/toggle-pause' })
          .then((result) => setPaused(result.paused))
          .catch((error: unknown) => console.warn('[Lee YouTube panel] pausa', error));
      }}
      onSeek={(line: TranscriptLine) => {
        if (tabId == null) return;
        void sendToTab(tabId, { type: 'content/seek', timeMs: line.startMs }).catch(
          (error: unknown) => console.warn('[Lee YouTube panel] salto', error),
        );
      }}
      files={{
        canExport: transcript.lines.length > 0,
        hasTranslation: Boolean(transcript.translationLang),
        canLoad: tabId != null && Boolean(tab.videoId),
        activeFile,
        error: fileError,
        onExport: (format, content) =>
          downloadText(
            exportTranscript(transcript.lines, format, content),
            exportFileName(tab.title, format),
            format === 'srt' ? 'application/x-subrip' : 'text/plain',
          ),
        onLoadFile: (file) => void loadFile(file),
        onClearFile: () => {
          if (tabId == null) return;
          setFileError(undefined);
          void sendToTab(tabId, { type: 'content/clear-subtitle-file' }).catch((error: unknown) =>
            console.warn('[Lee YouTube panel] quitar archivo', error),
          );
        },
      }}
      onEnableCc={() => {
        if (tabId == null) return;
        setBusy(true);
        void sendToTab(tabId, { type: 'content/enable-cc' })
          .catch((error: unknown) => console.warn('[Lee YouTube panel] activar CC', error))
          .finally(() => setBusy(false));
      }}
    />
  );
}

/** Mensaje claro para la persona según por qué no se pudo usar el archivo. */
function fileErrorMessage(error: unknown): string {
  if (error instanceof SubtitleFileError) return t('files.error.empty');
  if (error instanceof FileTooLargeError) return t('files.error.tooBig');
  console.warn('[Lee YouTube panel] archivo de subtítulos', error);
  return t('files.error.read');
}

/** Transcripción de la pestaña: completa la primera vez y después solo los cambios. */
function useTranscript(tabId: number | null | undefined): TranscriptData {
  const [transcript, setTranscript] = useState(EMPTY_TRANSCRIPT);
  const revision = useRef<number | undefined>(undefined);
  const inFlight = useRef(false);
  const again = useRef(false);

  const pull = useCallback(async () => {
    if (tabId == null) return;
    // Un aviso durante una petición se atiende al terminarla (una sola a la vez).
    if (inFlight.current) {
      again.current = true;
      return;
    }
    inFlight.current = true;
    try {
      do {
        again.current = false;
        const since = revision.current;
        const update = await sendToTab(tabId, {
          type: 'content/get-transcript',
          ...(since === undefined ? {} : { sinceRevision: since }),
        });
        revision.current = update.revision;
        setTranscript((previous) => mergeTranscript(previous, update));
      } while (again.current);
    } catch {
      // La pestaña no es YouTube (o el content script se recargó): sin transcripción.
      revision.current = undefined;
      setTranscript(EMPTY_TRANSCRIPT);
    } finally {
      inFlight.current = false;
    }
  }, [tabId]);

  useEffect(() => {
    revision.current = undefined;
    setTranscript(EMPTY_TRANSCRIPT);
    void pull();
    const stops = [
      onUiMessage('ui/transcript-changed', ({ tabId: from }) => {
        if (from === tabId) void pull();
      }),
      onUiMessage('ui/tab-video-changed', ({ tabId: from }) => {
        if (from === tabId) void pull();
      }),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, [tabId, pull]);

  return transcript;
}

/** La palabra que suena en la pestaña. */
function useSpeechWord(tabId: number | null | undefined): SpeechWord | null {
  const [word, setWord] = useState<SpeechWord | null>(null);
  useEffect(() => {
    setWord(null);
    return onUiMessage('ui/speech-word', ({ tabId: from, word: next }) => {
      if (from === tabId) setWord(next);
    });
  }, [tabId]);
  return word;
}

/** Entre frases no suena ninguna: se sigue marcando la última (hasta cambiar de vídeo). */
function useLastCueId(cueId: string | null, videoId: string | null): string | null {
  const last = useRef<{ videoId: string | null; cueId: string | null }>({ videoId, cueId });
  if (last.current.videoId !== videoId) last.current = { videoId, cueId: null };
  if (cueId) last.current.cueId = cueId;
  return last.current.cueId;
}
