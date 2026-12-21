import { useMemo, useState } from 'preact/hooks';
import type { SpeechWord, TranscriptLine } from '@/lib/contracts';
import { formatOffset, formatSpeed, languageName, t } from '@/lib/i18n';
import {
  type Settings,
  type SettingsPatch,
  USER_RANGES,
  type UserRange,
} from '@/lib/settings/schema';
import { Notice } from '@/lib/ui/components/Notice';
import { StatusPill } from '@/lib/ui/components/StatusPill';
import type { StatusView } from '@/lib/ui/status';
import { FileTools, type FileToolsProps } from './FileTools';
import { TranscriptList } from './TranscriptList';
import {
  searchLines,
  type TextRange,
  type TranscriptData,
  type TranscriptView,
} from './transcript-model';

export interface PanelViewProps {
  status: StatusView;
  title?: string | undefined;
  transcript: TranscriptData;
  /** Frase que suena (o la última que sonó). */
  currentId: string | null;
  word: SpeechWord | null;
  settings: Settings | null;
  /** null: no se sabe (la lectura está apagada). */
  paused: boolean | null;
  busy: boolean;
  onUpdate: (patch: SettingsPatch) => void;
  onTogglePause: () => void;
  onSeek: (line: TranscriptLine) => void;
  onEnableCc: () => void;
  /** Exportar la transcripción y cargar un archivo de subtítulos. */
  files: FileToolsProps;
}

/** Panel lateral: estado, controles rápidos, búsqueda y la transcripción navegable. */
export function PanelView(props: PanelViewProps) {
  const { transcript, status } = props;
  const [chosenView, setView] = useState<TranscriptView>('translated');
  const [query, setQuery] = useState('');
  const [matchIndex, setMatchIndex] = useState(0);
  const [following, setFollowing] = useState(true);

  const hasTranslation = Boolean(transcript.translationLang);
  const view: TranscriptView = hasTranslation ? chosenView : 'original';
  const matches = useMemo(
    () => searchLines(transcript.lines, view, query),
    [transcript.lines, view, query],
  );
  const matchesByLine = useMemo(() => {
    const byLine = new Map<number, TextRange[]>();
    for (const match of matches) {
      const ranges = byLine.get(match.lineIndex) ?? [];
      ranges.push(match);
      byLine.set(match.lineIndex, ranges);
    }
    return byLine;
  }, [matches]);
  const activeMatch = query && matches.length ? matches[matchIndex % matches.length] : undefined;
  const currentIndex = useMemo(
    () => transcript.lines.findIndex((line) => line.id === props.currentId),
    [transcript.lines, props.currentId],
  );

  const moveMatch = (delta: number) => {
    if (!matches.length) return;
    setFollowing(false);
    setMatchIndex((i) => (i + delta + matches.length) % matches.length);
  };

  return (
    <main class="tp">
      <header class="tp-header">
        <div class="tp-heading">
          <h1>{t('panel.title')}</h1>
          {props.title && <p class="tp-video-title">{props.title}</p>}
        </div>
        <StatusPill tone={status.pill.tone} label={status.pill.label} />
      </header>

      {status.notice && status.notice.tone !== 'quiet' && (
        <Notice
          notice={status.notice}
          actionLabel={t('notice.captureFailed.action')}
          busy={props.busy}
          onAction={props.onEnableCc}
        />
      )}

      {props.settings && (
        <QuickControls
          settings={props.settings}
          paused={props.paused}
          onUpdate={props.onUpdate}
          onTogglePause={props.onTogglePause}
        />
      )}

      <FileTools {...props.files} />

      {transcript.lines.length > 0 && (
        <>
          <SearchBar
            query={query}
            count={matches.length}
            position={activeMatch ? (matchIndex % matches.length) + 1 : 0}
            onQuery={(next) => {
              setQuery(next);
              setMatchIndex(0);
              if (next) setFollowing(false);
            }}
            onMove={moveMatch}
          />
          {hasTranslation && (
            <ViewToggle
              view={view}
              lang={transcript.lang}
              translationLang={transcript.translationLang}
              onChange={setView}
            />
          )}
          <TranscriptList
            lines={transcript.lines}
            view={view}
            langs={{ original: transcript.lang, translated: transcript.translationLang }}
            currentIndex={currentIndex}
            word={props.word}
            matchesByLine={matchesByLine}
            activeMatch={activeMatch}
            following={following}
            onFollowingChange={setFollowing}
            onSeek={(line) => {
              setFollowing(true);
              props.onSeek(line);
            }}
          />
        </>
      )}

      {transcript.lines.length === 0 && status.notice?.tone === 'quiet' && (
        <p class="tp-empty">{status.notice.title}</p>
      )}
    </main>
  );
}

interface QuickControlsProps {
  settings: Settings;
  paused: boolean | null;
  onUpdate: (patch: SettingsPatch) => void;
  onTogglePause: () => void;
}

function QuickControls({ settings, paused, onUpdate, onTogglePause }: QuickControlsProps) {
  return (
    <section class="tp-controls" aria-label={t('panel.controls')}>
      <button type="button" class="vr-btn vr-btn-soft vr-btn-sm" onClick={onTogglePause}>
        {paused ? t('panel.resume') : t('panel.pause')}
      </button>
      <Stepper
        label={t('panel.speed')}
        value={settings.speed}
        range={USER_RANGES.speed}
        format={formatSpeed}
        lessLabel={t('panel.slower')}
        moreLabel={t('panel.faster')}
        onChange={(speed) => onUpdate({ speed })}
      />
      <Stepper
        label={t('panel.offset')}
        value={settings.offsetMs}
        range={USER_RANGES.offsetMs}
        format={formatOffset}
        lessLabel={t('panel.earlier')}
        moreLabel={t('panel.later')}
        onChange={(offsetMs) => onUpdate({ offsetMs })}
      />
    </section>
  );
}

interface StepperProps {
  label: string;
  value: number;
  range: UserRange;
  format: (value: number) => string;
  lessLabel: string;
  moreLabel: string;
  onChange: (value: number) => void;
}

/** − valor + : un paso del rango del ajuste por clic. */
function Stepper(props: StepperProps) {
  const { value, range } = props;
  // Redondeo al paso: evita 1.2000000000000002 al sumar décimas.
  const step = (direction: number) => {
    const next = Math.round((value + direction * range.step) / range.step) * range.step;
    props.onChange(Math.min(range.max, Math.max(range.min, Number(next.toFixed(3)))));
  };
  return (
    <div class="tp-stepper">
      <span class="tp-stepper-label">{props.label}</span>
      <button
        type="button"
        class="vr-icon-btn"
        aria-label={props.lessLabel}
        disabled={value <= range.min}
        onClick={() => step(-1)}
      >
        −
      </button>
      <output class="tp-stepper-value" aria-live="polite">
        {props.format(value)}
      </output>
      <button
        type="button"
        class="vr-icon-btn"
        aria-label={props.moreLabel}
        disabled={value >= range.max}
        onClick={() => step(1)}
      >
        +
      </button>
    </div>
  );
}

interface SearchBarProps {
  query: string;
  count: number;
  /** Posición (1..count) de la aparición elegida; 0 sin búsqueda. */
  position: number;
  onQuery: (query: string) => void;
  onMove: (delta: number) => void;
}

function SearchBar({ query, count, position, onQuery, onMove }: SearchBarProps) {
  const summary = count
    ? t('panel.searchCount', { current: position, total: count })
    : t('panel.searchNone');
  return (
    <search class="tp-search">
      <label class="vr-visually-hidden" for="tp-search-input">
        {t('panel.search')}
      </label>
      <input
        id="tp-search-input"
        type="search"
        class="tp-search-input"
        placeholder={t('panel.searchPlaceholder')}
        value={query}
        onInput={(e) => onQuery(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          onMove(e.shiftKey ? -1 : 1);
        }}
      />
      <span class="tp-search-count" aria-live="polite">
        {query.trim() ? summary : ''}
      </span>
      <button
        type="button"
        class="vr-icon-btn"
        aria-label={t('panel.searchPrev')}
        disabled={!count}
        onClick={() => onMove(-1)}
      >
        ↑
      </button>
      <button
        type="button"
        class="vr-icon-btn"
        aria-label={t('panel.searchNext')}
        disabled={!count}
        onClick={() => onMove(1)}
      >
        ↓
      </button>
    </search>
  );
}

interface ViewToggleProps {
  view: TranscriptView;
  lang: string | undefined;
  translationLang: string | undefined;
  onChange: (view: TranscriptView) => void;
}

function ViewToggle({ view, lang, translationLang, onChange }: ViewToggleProps) {
  const options: readonly [TranscriptView, string][] = [
    ['original', t('panel.viewOriginal', { lang: languageName(lang) })],
    ['translated', t('panel.viewTranslated', { lang: languageName(translationLang) })],
  ];
  return (
    <fieldset class="tp-view">
      <legend class="vr-visually-hidden">{t('panel.view')}</legend>
      {options.map(([value, label]) => (
        <button
          key={value}
          type="button"
          class="tp-view-btn"
          aria-pressed={view === value}
          onClick={() => onChange(value)}
        >
          {label}
        </button>
      ))}
    </fieldset>
  );
}
