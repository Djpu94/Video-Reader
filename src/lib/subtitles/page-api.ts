import type { Cue, SubtitlesState, Track } from '../contracts';
import type { CapturedTimedText, TimedTextCapture } from './capture-store';
import type { SubtitleOrchestrator } from './orchestrator';

/** API de depuración en `window.__leeyt` (consola de DevTools, contexto "top"). */
export interface LeeYtPageApi {
  state(): SubtitlesState;
  tracks(): Track[];
  cues(): Cue[];
  /** Imprime las frases con sus tiempos y las devuelve. */
  dump(): Cue[];
  selectTrack(trackId: string): Promise<SubtitlesState>;
  reload(): Promise<SubtitlesState>;
  /** Respuestas timedtext capturadas (sin el cuerpo). */
  captured(): Omit<CapturedTimedText, 'body'>[];
  /** Cuerpo json3 de la captura `index` (0 = la más reciente), p. ej. para guardar fixtures. */
  rawJson3(index?: number): string | undefined;
}

export function formatTime(ms: number): string {
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = String(total % 60).padStart(2, '0');
  const cs = String(Math.floor((ms % 1000) / 10)).padStart(2, '0');
  return `${m}:${s}.${cs}`;
}

export function createPageApi(orch: SubtitleOrchestrator, capture: TimedTextCapture): LeeYtPageApi {
  return {
    state: () => orch.state,
    tracks: () => orch.listTracks(),
    cues: () => [...orch.cues],
    dump() {
      const cues = [...orch.cues];
      const { track, source } = orch.state;
      console.info(
        `Lee YouTube · ${cues.length} frases · ${track?.lang ?? '?'} · ${track?.kind ?? '?'} · fuente: ${source ?? '?'}\n` +
          cues
            .map((c) => `${formatTime(c.startMs)} → ${formatTime(c.endMs)}  ${c.text}`)
            .join('\n'),
      );
      return cues;
    },
    selectTrack: (trackId) => orch.selectTrack(trackId),
    reload: () => orch.reload(),
    captured: () => capture.list().map(({ body: _body, ...rest }) => rest),
    rawJson3: (index = 0) => capture.list()[index]?.body,
  };
}
