import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cue } from '@/lib/contracts';
import type { CuesUpdate } from '@/lib/playback/controller';
import { TranscriptFeed } from '@/lib/playback/transcript-feed';
import { cue } from './playback-fakes';

const VIDEO = 'dQw4w9WgXcQ';
const CUES = [cue('c0', 0, 1_000, 'Hello'), cue('c1', 1_000, 2_000, 'World')];
const list = (cues: Cue[], append = false): CuesUpdate => ({
  videoId: VIDEO,
  mode: append ? 'live' : 'complete',
  append,
  cues,
});
const translated = (c: Cue, text: string): Cue => ({
  ...c,
  text,
  lang: 'es',
  source: 'translated',
});

describe('TranscriptFeed (content script → panel)', () => {
  it('la primera vez da la lista completa y después solo lo que cambió', () => {
    const feed = new TranscriptFeed();
    feed.setOriginal(list(CUES));
    const first = feed.snapshot();
    expect(first).toMatchObject({ videoId: VIDEO, reset: true, lang: 'en' });
    expect(first.lines.map((l) => l.text)).toEqual(['Hello', 'World']);

    feed.setRead([translated(CUES[1] as Cue, 'Mundo')], false);
    const delta = feed.snapshot(first.revision);

    expect(delta).toMatchObject({ reset: false, translationLang: 'es' });
    expect(delta.lines).toEqual([
      { id: 'c1', startMs: 1_000, endMs: 2_000, text: 'World', translation: 'Mundo' },
    ]);
    expect(feed.snapshot(delta.revision).lines).toEqual([]);
  });

  it('una traducción aún en camino (texto vacío) no se muestra', () => {
    const feed = new TranscriptFeed();
    feed.setOriginal(list(CUES));
    feed.setRead(
      CUES.map((c) => translated(c, '')),
      true,
    );

    const snapshot = feed.snapshot();
    expect(snapshot.translationLang).toBe('es');
    expect(snapshot.lines.every((l) => l.translation === undefined)).toBe(true);
  });

  it('dejar de traducir (lista nueva sin traducciones) quita las traducciones', () => {
    const feed = new TranscriptFeed();
    feed.setOriginal(list(CUES));
    feed.setRead(
      CUES.map((c) => translated(c, `es ${c.text}`)),
      true,
    );
    const before = feed.snapshot().revision;

    feed.setRead(CUES, true);

    const delta = feed.snapshot(before);
    expect(delta.translationLang).toBeUndefined();
    expect(delta.lines.map((l) => l.translation)).toEqual([undefined, undefined]);
  });

  it('en vivo: los lotes nuevos llegan como cambios; si vienen desordenados, lista completa', () => {
    const feed = new TranscriptFeed();
    feed.setOriginal(list([CUES[0] as Cue], true));
    const after = feed.snapshot().revision;

    feed.setOriginal(list([CUES[1] as Cue], true));
    expect(feed.snapshot(after)).toMatchObject({ reset: false, lines: [{ id: 'c1' }] });

    const late = feed.snapshot().revision;
    feed.setOriginal(list([cue('c-1', 500, 900, 'Late')], true));
    const resorted = feed.snapshot(late);
    expect(resorted.reset).toBe(true);
    expect(resorted.lines.map((l) => l.id)).toEqual(['c0', 'c-1', 'c1']);
  });

  it('otro vídeo o sin subtítulos: lista completa (vacía)', () => {
    const feed = new TranscriptFeed();
    feed.setOriginal(list(CUES));
    const revision = feed.snapshot().revision;

    feed.clear('otroVideo00');

    expect(feed.snapshot(revision)).toMatchObject({
      videoId: 'otroVideo00',
      reset: true,
      lines: [],
    });
  });

  describe('avisos', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('agrupa cambios seguidos en un solo aviso con la última revisión', () => {
      const onChange = vi.fn();
      const feed = new TranscriptFeed({ onChange, notifyDelayMs: 100 });
      feed.setOriginal(list(CUES));
      feed.setRead([translated(CUES[0] as Cue, 'Hola')], false);
      feed.setRead([translated(CUES[1] as Cue, 'Mundo')], false);

      vi.advanceTimersByTime(100);

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith(VIDEO, feed.revision);
    });
  });
});
