import { cleanup, fireEvent, render, screen, within } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PanelView, type PanelViewProps } from '@/entrypoints/sidepanel/PanelView';
import {
  EMPTY_TRANSCRIPT,
  findInText,
  formatTimestamp,
  mergeTranscript,
  searchLines,
  segments,
} from '@/entrypoints/sidepanel/transcript-model';
import type { TranscriptLine } from '@/lib/contracts';
import { DEFAULT_SETTINGS } from '@/lib/settings/schema';
import { VirtualLayout } from '@/lib/ui/virtual-list';

afterEach(cleanup);

const line = (id: string, startMs: number, text: string, translation?: string): TranscriptLine => ({
  id,
  startMs,
  endMs: startMs + 1_000,
  text,
  ...(translation ? { translation } : {}),
});

const LINES = [
  line('c0', 0, 'Hello there', 'Hola, ¿qué tal?'),
  line('c1', 2_000, 'How are you?', 'Cómo estás'),
  line('c2', 4_000, 'Fine, thanks.', 'Bien, gracias.'),
];

describe('modelo del panel', () => {
  it('fusiona cambios por revisión: sustituye por id y ordena lo nuevo', () => {
    const base = mergeTranscript(EMPTY_TRANSCRIPT, {
      videoId: 'v',
      revision: 1,
      reset: true,
      lines: [LINES[0] as TranscriptLine, LINES[2] as TranscriptLine],
    });
    const next = mergeTranscript(base, {
      videoId: 'v',
      revision: 2,
      reset: false,
      lines: [{ ...(LINES[0] as TranscriptLine), translation: 'Hola' }, LINES[1] as TranscriptLine],
      translationLang: 'es',
    });

    expect(next.lines.map((l) => l.id)).toEqual(['c0', 'c1', 'c2']);
    expect(next.lines[0]?.translation).toBe('Hola');
    expect(next.translationLang).toBe('es');
  });

  it('busca sin distinguir mayúsculas ni tildes y devuelve posiciones del texto original', () => {
    expect(findInText('Cómo ESTÁS, como estas', 'como estás')).toEqual([
      { start: 0, end: 10 },
      { start: 12, end: 22 },
    ]);
    expect(searchLines(LINES, 'translated', 'que')).toEqual([{ lineIndex: 0, start: 7, end: 10 }]);
    expect(searchLines(LINES, 'original', '   ')).toEqual([]);
  });

  it('corta el texto en tramos de búsqueda y palabra que suena (solapados)', () => {
    const parts = segments('Hola mundo', [{ start: 0, end: 4 }], undefined, { start: 2, end: 10 });
    expect(parts.map((p) => [p.text, p.match, p.word])).toEqual([
      ['Ho', true, false],
      ['la', true, true],
      [' mundo', false, true],
    ]);
  });

  it('formatea los tiempos como en YouTube', () => {
    expect(formatTimestamp(83_000)).toBe('1:23');
    expect(formatTimestamp(3_723_000)).toBe('1:02:03');
  });
});

describe('VirtualLayout', () => {
  it('suma alturas medidas y estimadas y encuentra la fila de cada posición', () => {
    const layout = new VirtualLayout(50);
    layout.setKeys(['a', 'b', 'c', 'd']);
    layout.setHeight('b', 100);

    expect(layout.totalHeight).toBe(250);
    expect(layout.offsetOf(2)).toBe(150);
    expect(layout.indexAt(149)).toBe(1);
    expect(layout.indexAt(150)).toBe(2);
    expect(layout.range(60, 50, 0)).toEqual([1, 2]);
    expect(layout.setHeight('b', 100)).toBe(false); // sin cambios, sin volver a pintar
  });

  it('con 2.000 frases solo calcula lo visible', () => {
    const layout = new VirtualLayout(58);
    layout.setKeys(Array.from({ length: 2_000 }, (_, i) => `k${i}`));
    const [start, end] = layout.range(58 * 1_000, 600, 600);
    expect(end - start).toBeLessThan(40);
  });
});

function setup(over: Partial<PanelViewProps> = {}) {
  const props: PanelViewProps = {
    status: { kind: 'reading', pill: { tone: 'active', label: 'Leyendo ahora…' } },
    title: 'Vídeo de prueba',
    transcript: { videoId: 'v', lines: LINES, lang: 'en', translationLang: 'es' },
    currentId: 'c1',
    word: null,
    settings: DEFAULT_SETTINGS,
    paused: false,
    busy: false,
    onUpdate: vi.fn(),
    onTogglePause: vi.fn(),
    onSeek: vi.fn(),
    onEnableCc: vi.fn(),
    files: {
      canExport: true,
      hasTranslation: true,
      canLoad: true,
      onExport: vi.fn(),
      onLoadFile: vi.fn(),
      onClearFile: vi.fn(),
    },
    ...over,
  };
  render(<PanelView {...props} />);
  return props;
}

const rows = () =>
  within(screen.getByRole('list', { name: 'Frases del vídeo' })).getAllByRole('button');

describe('PanelView', () => {
  it('marca la frase actual con aria-current y resalta la palabra que suena', () => {
    setup({ word: { cueId: 'c1', translated: true, charIndex: 5, charLength: 5 } });

    const current = screen.getByRole('button', { current: true });
    expect(current.textContent).toContain('Cómo estás');
    expect(current.querySelector('.tp-word')?.textContent).toBe('estás');
  });

  it('clic en una frase salta a su momento', () => {
    const props = setup();
    fireEvent.click(rows()[2] as HTMLElement);
    expect(props.onSeek).toHaveBeenCalledWith(LINES[2]);
  });

  it('alterna entre la traducción y el original', () => {
    setup();
    expect(rows()[0]?.textContent).toContain('Hola, ¿qué tal?');

    fireEvent.click(screen.getByRole('button', { name: 'Original (inglés)' }));

    expect(rows()[0]?.textContent).toContain('Hello there');
    expect(
      screen.getByRole('button', { name: 'Original (inglés)' }).getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('búsqueda: cuenta resultados y recorre con Intro / Mayús+Intro', () => {
    setup();
    const search = screen.getByRole('searchbox', { name: 'Buscar en la transcripción' });

    // En la traducción, "AS" sin tildes aparece en "estás" y en "gracias".
    fireEvent.input(search, { target: { value: 'ÁS' } });
    expect(screen.getByText('1 de 2')).toBeTruthy();
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(screen.getByText('2 de 2')).toBeTruthy();
    fireEvent.keyDown(search, { key: 'Enter', shiftKey: true });
    expect(screen.getByText('1 de 2')).toBeTruthy();

    fireEvent.input(search, { target: { value: 'zzz' } });
    expect(screen.getByText('Sin resultados')).toBeTruthy();
  });

  it('teclado: una parada de tabulación y las flechas mueven el foco entre frases', () => {
    setup({ currentId: null });
    const [first, second] = rows();
    expect(first?.tabIndex).toBe(0);
    expect(second?.tabIndex).toBe(-1);

    first?.focus();
    fireEvent.keyDown(first as HTMLElement, { key: 'ArrowDown' });

    expect(document.activeElement).toBe(rows()[1]);
    expect(rows()[1]?.tabIndex).toBe(0);
  });

  it('si la frase actual queda fuera de la vista aparece "Volver a la frase actual"', () => {
    const many = Array.from({ length: 200 }, (_, i) => line(`c${i}`, i * 2_000, `Frase ${i}`));
    setup({ transcript: { videoId: 'v', lines: many, lang: 'es' }, currentId: 'c150' });
    expect(screen.queryByRole('button', { name: 'Volver a la frase actual' })).toBeNull();

    fireEvent.keyDown(rows()[0] as HTMLElement, { key: 'Home' });
    fireEvent.click(screen.getByRole('button', { name: 'Volver a la frase actual' }));

    expect(screen.queryByRole('button', { name: 'Volver a la frase actual' })).toBeNull();
  });

  it('controles rápidos: pausa, velocidad y desfase por pasos', () => {
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Más rápido' }));
    fireEvent.click(screen.getByRole('button', { name: 'Voz antes' }));

    expect(props.onTogglePause).toHaveBeenCalled();
    expect(props.onUpdate).toHaveBeenCalledWith({ speed: 1.1 });
    expect(props.onUpdate).toHaveBeenCalledWith({ offsetMs: -100 });
  });

  it('anuncio o error: el aviso se ve dentro del panel', () => {
    setup({
      status: {
        kind: 'capture-failed',
        pill: { tone: 'warning', label: 'Sin acceso a subtítulos' },
        notice: { tone: 'error', title: 'No pude obtener los subtítulos', action: 'enable-cc' },
      },
    });
    expect(screen.getByText('No pude obtener los subtítulos')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Activar CC por mí' })).toBeTruthy();
  });

  it('con 2.000 frases solo pinta unas pocas filas', () => {
    const many = Array.from({ length: 2_000 }, (_, i) =>
      line(`c${i}`, i * 2_000, `Frase número ${i}`),
    );
    setup({ transcript: { videoId: 'v', lines: many, lang: 'es' }, currentId: 'c1500' });

    const shown = rows();
    expect(shown.length).toBeLessThan(80);
    expect(shown[0]?.closest('li')?.getAttribute('aria-setsize')).toBe('2000');
  });
});
