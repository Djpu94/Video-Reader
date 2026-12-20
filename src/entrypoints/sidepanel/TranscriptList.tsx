import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { SpeechWord, TranscriptLine } from '@/lib/contracts';
import { t } from '@/lib/i18n';
import { Icon } from '@/lib/ui/components/Icon';
import { useVirtualList } from '@/lib/ui/virtual-list';
import {
  formatTimestamp,
  lineText,
  type SearchMatch,
  type Segment,
  segments,
  showsSpokenText,
  type TextRange,
  type TranscriptView,
} from './transcript-model';

export interface TextLangs {
  original?: string | undefined;
  translated?: string | undefined;
}

export interface TranscriptListProps {
  lines: readonly TranscriptLine[];
  view: TranscriptView;
  /** Idiomas del original y de la traducción (atributo lang, para el lector de pantalla). */
  langs: TextLangs;
  /** Índice de la frase que suena (o la última que sonó); -1 si ninguna. */
  currentIndex: number;
  word: SpeechWord | null;
  matchesByLine: ReadonlyMap<number, TextRange[]>;
  activeMatch: SearchMatch | undefined;
  /** La lista sigue a la frase actual hasta que la persona se desplaza por su cuenta. */
  following: boolean;
  onFollowingChange: (following: boolean) => void;
  onSeek: (line: TranscriptLine) => void;
}

/** Altura media de una frase de dos líneas; se corrige al medir. */
const ESTIMATE_PX = 58;
const PAGE_ROWS = 10;
const NO_MATCHES: TextRange[] = [];

const KEY_STEPS: Record<string, (index: number, last: number) => number> = {
  ArrowDown: (i) => i + 1,
  ArrowUp: (i) => i - 1,
  PageDown: (i) => i + PAGE_ROWS,
  PageUp: (i) => i - PAGE_ROWS,
  Home: () => 0,
  End: (_i, last) => last,
};

/**
 * Frases virtualizadas. Teclado: una sola parada de tabulación (la fila con foco) y flechas,
 * Re Pág/Av Pág, Inicio y Fin para moverse; Intro o espacio saltan el vídeo a esa frase.
 */
export function TranscriptList(props: TranscriptListProps) {
  const { lines, view, currentIndex, following, onFollowingChange } = props;
  const keys = useMemo(() => lines.map((line) => `${view}:${line.id}`), [lines, view]);
  const list = useVirtualList({ keys, estimatePx: ESTIMATE_PX });
  const [focusIndex, setFocusIndex] = useState(0);
  /** Fila a la que mover el foco cuando esté pintada (tras desplazarse con el teclado). */
  const [focusRequest, setFocusRequest] = useState<{ index: number } | null>(null);
  const hasFocus = useRef(false);

  // Seguir a la frase que suena.
  useEffect(() => {
    if (following && currentIndex >= 0) list.scrollToIndex(currentIndex, 'center');
  }, [following, currentIndex, list.scrollToIndex]);

  // Ir a la aparición elegida en la búsqueda.
  const activeLine = props.activeMatch?.lineIndex;
  useEffect(() => {
    if (activeLine !== undefined) list.scrollToIndex(activeLine, 'center');
  }, [activeLine, list.scrollToIndex]);

  // La parada de tabulación siempre en una fila pintada: si quedó fuera, la primera visible.
  const { start, end } = list;
  useEffect(() => {
    if (hasFocus.current || (focusIndex >= start && focusIndex < end)) return;
    setFocusIndex(Math.min(Math.max(currentIndex, start), Math.max(end - 1, 0)));
  }, [start, end, focusIndex, currentIndex]);

  const onKeyDown = (event: KeyboardEvent) => {
    const step = KEY_STEPS[event.key];
    if (!step || !lines.length) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(step(focusIndex, lines.length - 1), lines.length - 1));
    onFollowingChange(false);
    setFocusIndex(next);
    setFocusRequest({ index: next });
    list.scrollToIndex(next, 'nearest');
  };

  const stopFollowing = () => {
    if (following) onFollowingChange(false);
  };

  const rows = [];
  for (let index = start; index < end; index++) {
    const line = lines[index] as TranscriptLine;
    const key = keys[index] as string;
    rows.push(
      <Row
        key={key}
        rowRef={list.measure(key)}
        line={line}
        index={index}
        count={lines.length}
        view={view}
        langs={props.langs}
        current={index === currentIndex}
        word={index === currentIndex ? props.word : null}
        matches={props.matchesByLine.get(index) ?? NO_MATCHES}
        activeMatch={activeLine === index ? props.activeMatch : undefined}
        tabbable={index === focusIndex}
        focusNow={focusRequest?.index === index ? focusRequest : null}
        onFocus={() => setFocusIndex(index)}
        onSeek={props.onSeek}
      />,
    );
  }

  return (
    <div class="tp-list-wrap">
      <div
        ref={list.scrollerRef}
        class="tp-scroller"
        onWheel={stopFollowing}
        onTouchStart={stopFollowing}
        // Arrastrar la barra de desplazamiento (el clic cae en el propio contenedor).
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) stopFollowing();
        }}
      >
        <ol
          class="tp-list"
          aria-label={t('panel.listLabel')}
          style={{ paddingTop: `${list.paddingTop}px`, paddingBottom: `${list.paddingBottom}px` }}
          onKeyDown={onKeyDown}
          onFocusIn={() => {
            hasFocus.current = true;
          }}
          onFocusOut={() => {
            hasFocus.current = false;
          }}
        >
          {rows}
        </ol>
      </div>
      {!following && currentIndex >= 0 && !list.isVisible(currentIndex) && (
        <button
          type="button"
          class="vr-btn vr-btn-primary tp-back"
          onClick={() => onFollowingChange(true)}
        >
          <Icon name="arrowDown" size={16} />
          {t('panel.backToCurrent')}
        </button>
      )}
    </div>
  );
}

interface RowProps {
  rowRef: (el: HTMLElement | null) => void;
  line: TranscriptLine;
  index: number;
  count: number;
  view: TranscriptView;
  langs: TextLangs;
  current: boolean;
  word: SpeechWord | null;
  matches: readonly TextRange[];
  activeMatch: TextRange | undefined;
  tabbable: boolean;
  focusNow: { index: number } | null;
  onFocus: () => void;
  onSeek: (line: TranscriptLine) => void;
}

function Row(props: RowProps) {
  const { line, view, word } = props;
  const button = useRef<HTMLButtonElement>(null);
  const text = lineText(line, view);
  const pending = view === 'translated' && line.translation === undefined;
  const shownLang =
    view === 'translated' && !pending ? props.langs.translated : props.langs.original;
  const spoken =
    word && showsSpokenText(line, view, word)
      ? { start: word.charIndex, end: word.charIndex + word.charLength }
      : undefined;

  useLayoutEffect(() => {
    if (props.focusNow) button.current?.focus();
  }, [props.focusNow]);

  return (
    <li
      ref={props.rowRef}
      class="tp-line"
      data-current={props.current}
      aria-posinset={props.index + 1}
      aria-setsize={props.count}
    >
      <button
        ref={button}
        type="button"
        class="tp-line-btn"
        tabIndex={props.tabbable ? 0 : -1}
        aria-current={props.current ? 'true' : undefined}
        onFocus={props.onFocus}
        onClick={() => props.onSeek(line)}
      >
        <span class="tp-time">{formatTimestamp(line.startMs)}</span>
        <span class="tp-text" lang={shownLang} data-pending={pending}>
          {segments(text, props.matches, props.activeMatch, spoken).map(renderSegment)}
          {pending && <span class="vr-visually-hidden"> ({t('panel.pendingTranslation')})</span>}
        </span>
      </button>
    </li>
  );
}

/** Un tramo del texto: normal, aparición de la búsqueda (<mark>) y/o palabra que suena. */
function renderSegment(segment: Segment, index: number) {
  if (!segment.match && !segment.word) return segment.text;
  const classes = [
    segment.match && 'tp-match',
    segment.activeMatch && 'tp-match-active',
    segment.word && 'tp-word',
  ].filter(Boolean);
  const Tag = segment.match ? 'mark' : 'span';
  return (
    <Tag key={index} class={classes.join(' ')}>
      {segment.text}
    </Tag>
  );
}
