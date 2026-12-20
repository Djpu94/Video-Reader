import type { ComponentChildren } from 'preact';
import { useId, useState } from 'preact/hooks';
import type { PlaybackState, SubtitlesState, Voice } from '@/lib/contracts';
import {
  formatOffset,
  formatPercent,
  formatPitch,
  formatSpeed,
  type MessageKey,
  t,
} from '@/lib/i18n';
import type { Settings, SettingsPatch } from '@/lib/settings';
import { Chip, Notice, Select, Slider, StatusPill, Switch } from '@/lib/ui/components';
import { deriveStatus } from '@/lib/ui/status';
import type { UpdateOptions } from '@/lib/ui/use-settings';
import { effectiveVoice, favoriteVoiceId } from '@/lib/ui/voice/model';
import { VoiceCard } from '@/lib/ui/voice/VoiceCard';

export type QuickLink = 'voice' | 'sync' | 'shortcuts';

export interface PopupTab {
  videoId: string | null;
  title?: string | undefined;
  subtitles: SubtitlesState | null;
  playback: PlaybackState | null;
}

export interface PopupViewProps {
  settings: Settings | null;
  tab: PopupTab;
  voices: readonly Voice[] | null;
  autoVoiceId?: string | undefined;
  onUpdate: (patch: SettingsPatch, opts?: UpdateOptions) => void;
  onEnableCc: () => Promise<void>;
  onSelectTrack: (trackId: string) => void;
  onSample: (voice: Voice | undefined, lang: string) => void;
  onOpenVoicePicker: (lang: string) => void;
  /** URL de cada acceso rápido (se abren en una pestaña nueva con onOpenLink). */
  links: Record<QuickLink, string>;
  onOpenLink: (link: QuickLink) => void;
  /** Sección "Traducir a…" (con estado propio; el contenedor la conecta). */
  translate?: ComponentChildren;
}

const LINK_ORDER: [QuickLink, MessageKey][] = [
  ['voice', 'links.settings'],
  ['sync', 'links.sync'],
  ['shortcuts', 'links.shortcuts'],
];

export const SPEED = { min: 0.5, max: 3, step: 0.1, ticks: [0.5, 1, 1.5, 2, 2.5, 3] };
export const OFFSET = { min: -2_000, max: 2_000, step: 100 };
/** Escritura diferida de las barras: el cambio se oye en < 1 s y no agota la cuota de sync. */
const SLIDER_DEBOUNCE_MS = 200;

/** Idioma de la voz: el de los subtítulos del vídeo; si no se sabe, español. */
export function readingLang(subtitles: SubtitlesState | null): string {
  const lang = subtitles?.track?.lang;
  return lang && lang !== 'und' ? lang : 'es';
}

const quote = (text: string) => `«${text}»`;

/** Popup sin efectos: todo entra por props (los tests lo pintan en cada estado). */
export function PopupView(props: PopupViewProps) {
  const { settings, tab, voices, onUpdate } = props;
  const [moreOpen, setMoreOpen] = useState(false);
  const [ccBusy, setCcBusy] = useState(false);
  const moreId = useId();

  const enabled = settings?.enabled ?? false;
  const status = deriveStatus({
    enabled,
    videoId: tab.videoId,
    subtitles: tab.subtitles,
    playback: tab.playback,
  });
  const lang = readingLang(tab.subtitles);
  const ready = tab.subtitles?.status === 'ready' && !!tab.videoId;
  const tracks = tab.subtitles?.tracks ?? [];
  const track = tab.subtitles?.track;
  const slider = (key: 'speed' | 'pitch' | 'volume' | 'offsetMs') => ({
    onInput: (value: number) => onUpdate({ [key]: value }, { debounceMs: SLIDER_DEBOUNCE_MS }),
    onCommit: (value: number) => onUpdate({ [key]: value }),
  });

  const enableCc = async () => {
    setCcBusy(true);
    try {
      await props.onEnableCc();
    } finally {
      setCcBusy(false);
    }
  };

  const voice =
    settings && voices ? effectiveVoice(voices, settings, lang, props.autoVoiceId) : null;

  return (
    <main class="popup" data-status={status.kind}>
      <header class="popup-header">
        <div class="popup-brand">
          <span class="popup-logo" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path
                fill="currentColor"
                d="M4 9v6h4l5 4V5L8 9H4zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z"
              />
            </svg>
          </span>
          <h1>{t('app.name')}</h1>
        </div>
        <StatusPill tone={status.pill.tone} label={status.pill.label} />
      </header>

      <section class={`vr-card popup-main ${enabled ? 'is-on' : ''}`}>
        <Switch
          size="lg"
          label={t('main.label')}
          description={enabled ? t('main.on') : t('main.off')}
          checked={enabled}
          disabled={!settings}
          testId="toggle-enabled"
          onChange={(next) => onUpdate({ enabled: next })}
        />
      </section>

      {status.notice && (
        <Notice
          notice={status.notice}
          actionLabel={
            ccBusy ? t('notice.captureFailed.working') : t('notice.captureFailed.action')
          }
          busy={ccBusy}
          onAction={() => void enableCc()}
        />
      )}

      {ready && enabled && (
        <section class="vr-card popup-now" aria-labelledby="now-title">
          {tab.videoId && (
            <img
              class="popup-thumb"
              src={`https://i.ytimg.com/vi/${tab.videoId}/mqdefault.jpg`}
              alt=""
              width={96}
              height={54}
              onError={(e) => {
                e.currentTarget.hidden = true;
              }}
            />
          )}
          <div class="popup-now-text">
            <p class="popup-eyebrow">{t('now.label')}</p>
            <p id="now-title" class="popup-now-title">
              {tab.title || t('now.untitled')}
            </p>
            <p class="popup-now-phrase" data-testid="current-phrase">
              {tab.playback?.currentText ? quote(tab.playback.currentText) : t('now.waiting')}
            </p>
          </div>
        </section>
      )}

      {settings && (
        <>
          <section class="popup-section" aria-labelledby="voice-title">
            <div class="popup-section-head">
              <h2 id="voice-title">{t('voice.section')}</h2>
              <button
                type="button"
                class="vr-link-btn"
                data-testid="change-voice"
                onClick={() => props.onOpenVoicePicker(lang)}
              >
                {t('voice.change')}
              </button>
            </div>
            <VoiceCard
              voice={voice?.voice}
              lang={lang}
              auto={voice?.auto ?? true}
              favorite={!!voice?.voice && favoriteVoiceId(settings, lang) === voice.voice.id}
              loading={voices === null}
              onSample={() => props.onSample(voice?.voice, lang)}
            />
          </section>

          <section class="popup-section">
            <Slider
              label={t('speed.label')}
              value={settings.speed}
              min={SPEED.min}
              max={SPEED.max}
              step={SPEED.step}
              ticks={SPEED.ticks}
              format={formatSpeed}
              testId="speed"
              {...slider('speed')}
            />
          </section>

          {ready && (
            <section class="popup-section" aria-labelledby="lang-title">
              <h2 id="lang-title">{t('lang.section')}</h2>
              <Select
                label={t('lang.track')}
                value={track?.id ?? ''}
                options={
                  tracks.length
                    ? tracks.map((tr) => ({ value: tr.id, label: tr.label }))
                    : [{ value: track?.id ?? '', label: track?.label ?? t('lang.noTracks') }]
                }
                disabled={tracks.length < 2}
                onChange={props.onSelectTrack}
                testId="track-select"
                aside={
                  track && (
                    <Chip testId="track-kind">
                      {track.kind === 'auto' ? t('chip.auto') : t('chip.manual')}
                    </Chip>
                  )
                }
              />
            </section>
          )}

          {props.translate && (
            <section class="popup-section" aria-labelledby="translate-title">
              <h2 id="translate-title">{t('translate.section')}</h2>
              {props.translate}
            </section>
          )}

          <section class="popup-section popup-more">
            <button
              type="button"
              class="vr-disclosure"
              aria-expanded={moreOpen}
              aria-controls={moreId}
              onClick={() => setMoreOpen((o) => !o)}
            >
              <span>{t('more.toggle')}</span>
              <span class="vr-disclosure-icon" aria-hidden="true" />
            </button>
            <div id={moreId} hidden={!moreOpen} class="popup-more-body">
              <Slider
                label={t('pitch.label')}
                value={settings.pitch}
                min={0.5}
                max={1.5}
                step={0.1}
                format={formatPitch}
                {...slider('pitch')}
              />
              <Slider
                label={t('volume.label')}
                value={settings.volume}
                min={0}
                max={1}
                step={0.05}
                format={formatPercent}
                {...slider('volume')}
              />
              <Slider
                label={t('offset.label')}
                value={settings.offsetMs}
                min={OFFSET.min}
                max={OFFSET.max}
                step={OFFSET.step}
                format={formatOffset}
                hint={t('offset.hint')}
                {...slider('offsetMs')}
              />
            </div>
          </section>
        </>
      )}

      <nav class="popup-links" aria-label={t('links.title')}>
        {LINK_ORDER.map(([link, label]) => (
          <a
            key={link}
            href={props.links[link]}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => {
              e.preventDefault();
              props.onOpenLink(link);
            }}
          >
            {t(label)}
          </a>
        ))}
      </nav>
    </main>
  );
}
