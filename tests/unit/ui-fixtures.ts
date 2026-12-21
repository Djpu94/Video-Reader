import type { PlaybackState, SubtitlesState, Track, Voice } from '@/lib/contracts';
import { DEFAULT_SETTINGS, type Settings } from '@/lib/settings/schema';

export const VIDEO = 'dQw4w9WgXcQ';

export const TRACK_AUTO: Track = {
  id: 'a.en',
  lang: 'en',
  label: 'English (auto-generated)',
  kind: 'auto',
  isTranslatable: true,
};
export const TRACK_ES: Track = {
  id: '.es',
  lang: 'es',
  label: 'Español',
  kind: 'manual',
  isTranslatable: true,
};

export const SUBTITLES: Record<SubtitlesState['status'], SubtitlesState> = {
  off: { status: 'off', videoId: VIDEO },
  loading: { status: 'loading', videoId: VIDEO },
  ready: {
    status: 'ready',
    videoId: VIDEO,
    track: TRACK_AUTO,
    tracks: [TRACK_AUTO, TRACK_ES],
    source: 'capture',
    cueCount: 142,
    mode: 'complete',
  },
  'no-subtitles': { status: 'no-subtitles', videoId: VIDEO },
  'capture-failed': { status: 'capture-failed', videoId: VIDEO },
};

export const PLAYBACK: Record<PlaybackState['status'], PlaybackState> = {
  reading: { status: 'reading', currentCueId: 'c3', videoId: VIDEO, currentText: 'Hello there' },
  paused: { status: 'paused', currentCueId: null, videoId: VIDEO },
  ad: { status: 'ad', currentCueId: null, videoId: VIDEO },
  idle: { status: 'idle', currentCueId: null, videoId: VIDEO },
};

const voice = (id: string, name: string, lang: string): Voice => ({
  id,
  name,
  lang,
  providerId: 'system',
  quality: 'system',
  installed: true,
});

export const VOICES: Voice[] = [
  voice('v-elena', 'Elena', 'es-ES'),
  voice('v-jorge', 'Jorge', 'es-MX'),
  voice('v-sam', 'Samantha', 'en-US'),
  voice('v-dan', 'Daniel', 'en-GB'),
];

export const settings = (patch: Partial<Settings> = {}): Settings => ({
  ...DEFAULT_SETTINGS,
  ...patch,
});
