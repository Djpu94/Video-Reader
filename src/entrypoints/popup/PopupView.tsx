import type { ComponentChildren } from 'preact';
import { useId, useState } from 'preact/hooks';
import type { PlaybackState, SubtitlesState, Track, Voice } from '@/lib/contracts';
import {
  formatOffset,
  formatPercent,
  formatPitch,
  formatSpeed,
  type MessageKey,
  t,
  UI_LOCALE,
} from '@/lib/i18n';
import { type Settings, type SettingsPatch, USER_RANGES } from '@/lib/settings/schema';
import {
  Chip,
  Icon,
  type IconName,
  Isotype,
  Notice,
  Select,
  Slider,
  StatusPill,
  Switch,
} from '@/lib/ui/components';
import { deriveStatus } from '@/lib/ui/status';
import { sliderHandlers, type UpdateOptions } from '@/lib/ui/use-settings';
import { effectiveVoice, favoriteVoiceId } from '@/lib/ui/voice/model';
import { VoiceCard } from '@/lib/ui/voice/VoiceCard';

export type QuickLink = 'transcript' | 'voice' | 'sync' | 'shortcuts';

export interface PopupTab {
  videoId: string | null;
  title?: string | undefined;
  subtitles: SubtitlesState | null;
  playback: PlaybackState | null;
}

type OnUpdate = (patch: SettingsPatch, opts?: UpdateOptions) => void;

/** Perfil del canal del vídeo (prompt 8). */
export interface PopupProfile {
  channelName: string;
  /** El canal ya tiene perfil: lo que se cambia aquí se guarda en él. */
  active: boolean;
  /** Sin perfil, pero se cambió voz, velocidad o traducción: ofrecer recordarlo. */
  offer: boolean;
}

export interface PopupViewProps {
  settings: Settings | null;
  tab: PopupTab;
  voices: readonly Voice[] | null;
  autoVoiceId?: string | undefined;
  onUpdate: OnUpdate;
  onEnableCc: () => Promise<void>;
  onSelectTrack: (trackId: string) => void;
  onSample: (voice: Voice | undefined, lang: string) => void;
  onOpenVoicePicker: (lang: string) => void;
  /** URL de cada acceso rápido (se abren en una pestaña nueva con onOpenLink). */
  links: Record<QuickLink, string>;
  onOpenLink: (link: QuickLink) => void;
  /** Sección "Traducir a…" (con estado propio; el contenedor la conecta). */
  translate?: ComponentChildren;
  /** Sección "Doblar el vídeo" (prompt 11; la conecta el contenedor). */
  dubbing?: ComponentChildren;
  profile?: PopupProfile | undefined;
  onRememberProfile?: () => void;
  onForgetProfile?: () => void;
}

const LINK_ORDER: readonly [QuickLink, MessageKey, IconName | null][] = [
  ['sync', 'links.sync', null],
  ['shortcuts', 'links.shortcuts', null],
  ['transcript', 'links.transcript', 'transcript'],
  ['voice', 'links.settings', 'settings'],
];

/** En el popup el desfase es un ajuste rápido: rango más corto que en opciones. */
const QUICK_OFFSET = { ...USER_RANGES.offsetMs, min: -2_000, max: 2_000, ticks: undefined };

/** Idioma de la pista del vídeo, o `null` si no se sabe. */
export function trackLanguage(subtitles: SubtitlesState | null): string | null {
  const lang = subtitles?.track?.lang;
  return lang && lang !== 'und' ? lang : null;
}

/**
 * Idioma en el que se lee: con la traducción activada, el de la persona (prompt 11); si no, el
 * de los subtítulos del vídeo (o el de la interfaz si no se sabe).
 */
export function readingLang(
  subtitles: SubtitlesState | null,
  settings?: Pick<Settings, 'translate'> | null,
): string {
  if (settings?.translate.enabled) return settings.translate.target;
  return trackLanguage(subtitles) ?? UI_LOCALE;
}

/** Popup sin efectos: todo entra por props (los tests lo pintan en cada estado). */
export function PopupView(props: PopupViewProps) {
  const { settings, tab } = props;
  const enabled = settings?.enabled ?? false;
  const status = deriveStatus({
    enabled,
    videoId: tab.videoId,
    subtitles: tab.subtitles,
    playback: tab.playback,
  });
  const hasSubtitles = tab.subtitles?.status === 'ready' && Boolean(tab.videoId);
  const lang = readingLang(tab.subtitles, settings);

  return (
    <main class="popup" data-status={status.kind}>
      <header class="popup-header">
        <Brand />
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
          onChange={(next) => props.onUpdate({ enabled: next })}
        />
      </section>

      {status.notice && <EnableCcNotice notice={status.notice} onEnableCc={props.onEnableCc} />}

      {props.profile && <ProfileBar {...props} profile={props.profile} />}

      {hasSubtitles && enabled && <NowPlaying tab={tab} />}

      {settings && (
        <>
          {hasSubtitles && (
            <TrackChoice subtitles={tab.subtitles} onSelectTrack={props.onSelectTrack} />
          )}
          {props.translate && (
            <section class="popup-section" aria-labelledby="translate-title">
              <h2 id="translate-title">{t('translate.section')}</h2>
              {props.translate}
            </section>
          )}
          <VoiceSummary {...props} settings={settings} lang={lang} />
          {props.dubbing && (
            <section class="popup-section" aria-labelledby="dubbing-title">
              <h2 id="dubbing-title">{t('dubbing.section')}</h2>
              {props.dubbing}
            </section>
          )}
          <section class="popup-section">
            <Slider
              label={t('speed.label')}
              value={settings.speed}
              {...USER_RANGES.speed}
              format={formatSpeed}
              testId="speed"
              {...sliderHandlers('speed', props.onUpdate)}
            />
          </section>
          <MoreSettings settings={settings} onUpdate={props.onUpdate} />
        </>
      )}

      <QuickLinks links={props.links} onOpenLink={props.onOpenLink} />
    </main>
  );
}

function Brand() {
  return (
    <div class="popup-brand">
      <Isotype size={28} />
      <h1>{t('app.name')}</h1>
    </div>
  );
}

function ProfileBar(props: PopupViewProps & { profile: PopupProfile }) {
  const { profile } = props;
  if (profile.active) {
    return (
      <section class="popup-profile" data-testid="profile-bar">
        <Chip tone="accent">{t('profile.active', { name: profile.channelName })}</Chip>
        <button type="button" class="vr-link-btn" onClick={props.onForgetProfile}>
          {t('profile.forget')}
        </button>
      </section>
    );
  }
  if (!profile.offer) return null;
  return (
    <section class="vr-notice vr-notice-info popup-profile-offer" data-testid="profile-offer">
      <p class="vr-notice-body">{t('profile.rememberHint', { name: profile.channelName })}</p>
      <button type="button" class="vr-btn vr-btn-soft vr-btn-sm" onClick={props.onRememberProfile}>
        {t('profile.remember')}
      </button>
    </section>
  );
}

type StatusNotice = NonNullable<ReturnType<typeof deriveStatus>['notice']>;

/** Aviso de estado; su acción (activar subtítulos) muestra "trabajando" mientras dura. */
function EnableCcNotice(props: { notice: StatusNotice; onEnableCc: () => Promise<void> }) {
  const [isBusy, setBusy] = useState(false);
  const enableCc = async () => {
    setBusy(true);
    try {
      await props.onEnableCc();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Notice
      notice={props.notice}
      actionLabel={isBusy ? t('notice.captureFailed.working') : t('notice.captureFailed.action')}
      busy={isBusy}
      onAction={() => void enableCc()}
    />
  );
}

function NowPlaying({ tab }: { tab: PopupTab }) {
  const phrase = tab.playback?.currentText;
  return (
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
          {phrase ? `«${phrase}»` : t('now.waiting')}
        </p>
      </div>
    </section>
  );
}

function VoiceSummary(props: PopupViewProps & { settings: Settings; lang: string }) {
  const { settings, voices, lang } = props;
  const voice = voices ? effectiveVoice(voices, settings, lang, props.autoVoiceId) : null;
  const isFavorite = Boolean(voice?.voice) && favoriteVoiceId(settings, lang) === voice?.voice?.id;
  return (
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
        favorite={isFavorite}
        loading={voices === null}
        onSample={() => props.onSample(voice?.voice, lang)}
      />
    </section>
  );
}

function trackOptions(tracks: readonly Track[], current: Track | undefined) {
  if (tracks.length) return tracks.map((track) => ({ value: track.id, label: track.label }));
  return [{ value: current?.id ?? '', label: current?.label ?? t('lang.noTracks') }];
}

function TrackChoice(props: {
  subtitles: SubtitlesState | null;
  onSelectTrack: (trackId: string) => void;
}) {
  const tracks = props.subtitles?.tracks ?? [];
  const track = props.subtitles?.track;
  return (
    <section class="popup-section" aria-labelledby="lang-title">
      <h2 id="lang-title">{t('lang.section')}</h2>
      <Select
        label={t('lang.track')}
        value={track?.id ?? ''}
        options={trackOptions(tracks, track)}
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
  );
}

/** "Más ajustes": tono, volumen y desfase, plegados para que el popup quede corto. */
function MoreSettings({ settings, onUpdate }: { settings: Settings; onUpdate: OnUpdate }) {
  const [isOpen, setOpen] = useState(false);
  const bodyId = useId();
  return (
    <section class="popup-section popup-more">
      <button
        type="button"
        class="vr-disclosure"
        aria-expanded={isOpen}
        aria-controls={bodyId}
        onClick={() => setOpen((open) => !open)}
      >
        <span>{t('more.toggle')}</span>
        <span class="vr-disclosure-icon" aria-hidden="true" />
      </button>
      <div id={bodyId} hidden={!isOpen} class="popup-more-body">
        <Slider
          label={t('pitch.label')}
          value={settings.pitch}
          {...USER_RANGES.pitch}
          format={formatPitch}
          {...sliderHandlers('pitch', onUpdate)}
        />
        <Slider
          label={t('volume.label')}
          value={settings.volume}
          {...USER_RANGES.volume}
          format={formatPercent}
          {...sliderHandlers('volume', onUpdate)}
        />
        <Slider
          label={t('offset.label')}
          value={settings.offsetMs}
          {...QUICK_OFFSET}
          format={formatOffset}
          hint={t('offset.hint')}
          {...sliderHandlers('offsetMs', onUpdate)}
        />
      </div>
    </section>
  );
}

/** Pie: atajos de texto a la izquierda; transcripción y ajustes como botones de icono. */
function QuickLinks(props: Pick<PopupViewProps, 'links' | 'onOpenLink'>) {
  const textLinks = LINK_ORDER.filter(([, , icon]) => !icon);
  const iconLinks = LINK_ORDER.filter(([, , icon]) => icon);
  const linkProps = (link: QuickLink) => ({
    target: '_blank',
    rel: 'noreferrer',
    onClick: (e: MouseEvent) => {
      e.preventDefault();
      props.onOpenLink(link);
    },
  });
  return (
    <nav class="popup-links" aria-label={t('links.title')}>
      {textLinks.map(([link, label]) => (
        <a key={link} href={props.links[link]} {...linkProps(link)}>
          {t(label)}
        </a>
      ))}
      {iconLinks.map(([link, label, icon]) => (
        <a
          key={link}
          href={props.links[link]}
          class="vr-icon-btn popup-link-icon"
          aria-label={t(label)}
          title={t(label)}
          {...linkProps(link)}
        >
          {icon && <Icon name={icon} size={20} />}
        </a>
      ))}
    </nav>
  );
}
