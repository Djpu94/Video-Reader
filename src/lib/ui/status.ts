import type { PlaybackState, SubtitlesState } from '../contracts';
import { formatCount, languageName, type MessageKey, t } from '../i18n';
import type { IconName } from './components/Icon';

/*
 * Qué ve la persona según el interruptor, `subtitles:state` y `playback:state`.
 * Una sola función decide la pastilla de estado y el aviso: popup y tests la comparten.
 */

export type StatusKind =
  | 'no-video'
  | 'off'
  | 'loading'
  | 'no-subtitles'
  | 'capture-failed'
  | 'ad'
  | 'reading'
  | 'paused'
  | 'ready';

/** active: verde con pulso · neutral: gris · warning: error · off: apagado. */
export type PillTone = 'active' | 'neutral' | 'warning' | 'off';
/** quiet: discreto (una línea) · info: aviso · error: con acción para arreglarlo. */
export type NoticeTone = 'quiet' | 'info' | 'error';

export interface Notice {
  tone: NoticeTone;
  /** Icono del estado vacío (los avisos discretos no llevan). */
  icon?: IconName;
  title: string;
  body?: string;
  action?: 'enable-cc';
}

export interface StatusView {
  kind: StatusKind;
  pill: { tone: PillTone; label: string };
  notice?: Notice;
}

export interface StatusInput {
  enabled: boolean;
  /** El vídeo de la pestaña; null = la pestaña no es un vídeo de YouTube. */
  videoId: string | null;
  subtitles: SubtitlesState | null;
  playback: PlaybackState | null;
}

const PILL: Record<StatusKind, [PillTone, MessageKey]> = {
  'no-video': ['neutral', 'status.noVideo'],
  off: ['off', 'status.off'],
  loading: ['neutral', 'status.loading'],
  'no-subtitles': ['neutral', 'status.noSubtitles'],
  'capture-failed': ['warning', 'status.captureFailed'],
  ad: ['neutral', 'status.ad'],
  reading: ['active', 'status.reading'],
  paused: ['neutral', 'status.paused'],
  ready: ['neutral', 'status.ready'],
};

function subtitlesKind({ subtitles, playback }: StatusInput): StatusKind {
  switch (subtitles?.status) {
    case undefined:
    case 'loading':
      return 'loading';
    case 'off':
      return 'off';
    case 'no-subtitles':
      return 'no-subtitles';
    case 'capture-failed':
      return 'capture-failed';
    case 'ready':
      switch (playback?.status) {
        case 'ad':
          return 'ad';
        case 'reading':
          return 'reading';
        case 'paused':
          return 'paused';
        default:
          return 'ready';
      }
  }
}

function noticeFor(kind: StatusKind, input: StatusInput): Notice | undefined {
  switch (kind) {
    case 'no-video':
      return {
        tone: 'info',
        icon: 'subtitles',
        title: t('notice.noVideo.title'),
        body: t('notice.noVideo.body'),
      };
    case 'no-subtitles':
      return {
        tone: 'info',
        icon: 'noSubtitles',
        title: t('notice.noSubtitles.title'),
        body: t('notice.noSubtitles.body'),
      };
    case 'capture-failed':
      return {
        tone: 'error',
        icon: 'warning',
        title: t('notice.captureFailed.title'),
        body: t('notice.captureFailed.body'),
        action: 'enable-cc',
      };
    case 'ad':
      return { tone: 'info', icon: 'ad', title: t('notice.ad.title'), body: t('notice.ad.body') };
    case 'loading':
      return { tone: 'quiet', title: t('notice.loading') };
    case 'paused':
    case 'ready': {
      const s = input.subtitles;
      const parts = [formatCount(s?.cueCount ?? 0)];
      if (s?.track) parts.push(languageName(s.track.lang));
      return { tone: 'quiet', title: t('notice.ready', { count: parts.join(' · ') }) };
    }
    default:
      return undefined;
  }
}

export function deriveStatus(input: StatusInput): StatusView {
  if (!input.videoId) return build('no-video', input);
  const kind = subtitlesKind(input);
  if (input.enabled) return build(kind, input);
  // Apagado: la pastilla lo dice, pero los problemas con los subtítulos se siguen avisando.
  const notice =
    kind === 'no-subtitles' || kind === 'capture-failed' ? noticeFor(kind, input) : undefined;
  const [tone, label] = PILL.off;
  return { kind: 'off', pill: { tone, label: t(label) }, ...(notice ? { notice } : {}) };
}

function build(kind: StatusKind, input: StatusInput): StatusView {
  const [tone, label] = PILL[kind];
  const notice = noticeFor(kind, input);
  return { kind, pill: { tone, label: t(label) }, ...(notice ? { notice } : {}) };
}
