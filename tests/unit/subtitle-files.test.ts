import { describe, expect, it, vi } from 'vitest';
import type { SubtitleProvider } from '@/lib/contracts';
import {
  exportFileName,
  formatTimestamp,
  parseSubtitleFile,
  SubtitleFileError,
  type TimedText,
  toSrt,
  toTxt,
} from '@/lib/subtitles/formats';
import { SubtitleOrchestrator } from '@/lib/subtitles/orchestrator';
import {
  createFileProvider,
  FILE_PROVIDER_PRIORITY,
  SubtitleFileStore,
} from '@/lib/subtitles/providers/file';

const LINES: TimedText[] = [
  { startMs: 0, endMs: 1500, text: '[Music]' },
  {
    startMs: 1800,
    endMs: 4200,
    text: 'Hello there,\nhow are you?',
    translation: 'Hola, ¿qué tal?',
  },
  { startMs: 4300, endMs: 6000, text: "I'm fine, thanks.", translation: 'Bien, gracias.' },
  { startMs: 3_723_004, endMs: 3_725_000, text: 'Después de una hora & <más>' },
];

describe('exportar la transcripción', () => {
  it('tiempos SRT y VTT', () => {
    expect(formatTimestamp(0)).toBe('00:00:00,000');
    expect(formatTimestamp(3_723_004)).toBe('01:02:03,004');
    expect(formatTimestamp(61_500, '.')).toBe('00:01:01.500');
  });

  it('SRT numerado con el original', () => {
    expect(toSrt(LINES.slice(0, 2))).toBe(
      '1\n00:00:00,000 --> 00:00:01,500\n[Music]\n\n' +
        '2\n00:00:01,800 --> 00:00:04,200\nHello there,\nhow are you?\n',
    );
  });

  it('traducida (el original si aún no hay traducción) o ambas', () => {
    expect(toSrt(LINES.slice(1, 2), 'translated')).toContain('\nHola, ¿qué tal?\n');
    expect(toSrt(LINES.slice(0, 1), 'translated')).toContain('\n[Music]\n');
    expect(toSrt(LINES.slice(2, 3), 'both')).toContain("\nI'm fine, thanks.\nBien, gracias.\n");
  });

  it('TXT: una frase por línea; ambas, separadas por una línea en blanco', () => {
    expect(toTxt(LINES.slice(1, 3), 'translated')).toBe('Hola, ¿qué tal?\nBien, gracias.\n');
    expect(toTxt(LINES.slice(2, 3), 'both')).toBe("I'm fine, thanks.\nBien, gracias.\n");
    expect(toTxt([])).toBe('');
  });

  it('una línea en blanco dentro de la frase no rompe el bloque SRT', () => {
    const srt = toSrt([{ startMs: 0, endMs: 1000, text: 'uno\n\n dos ' }]);
    expect(srt).toBe('1\n00:00:00,000 --> 00:00:01,000\nuno\ndos\n');
  });

  it('nombre de archivo a partir del título', () => {
    expect(exportFileName('Receta: pan / casero?', 'srt')).toBe('Receta pan casero.srt');
    expect(exportFileName(undefined, 'txt')).toBe('transcripcion.txt');
  });
});

describe('leer SRT y VTT', () => {
  it('exportar y volver a importar un SRT da las mismas frases', () => {
    const parsed = parseSubtitleFile(toSrt(LINES), 'video.srt');
    expect(parsed.format).toBe('srt');
    expect(parsed.skipped).toBe(0);
    expect(parsed.cues).toEqual(
      LINES.map(({ startMs, endMs, text }) => ({ startMs, endMs, text })),
    );
  });

  it('ida y vuelta con la traducción', () => {
    const parsed = parseSubtitleFile(toSrt(LINES, 'translated'));
    expect(parsed.cues.map((c) => c.text)).toEqual([
      '[Music]',
      'Hola, ¿qué tal?',
      'Bien, gracias.',
      'Después de una hora & <más>',
    ]);
  });

  it('VTT con cabecera, NOTE, STYLE, ajustes de posición y etiquetas', () => {
    const vtt = [
      'WEBVTT - prueba',
      '',
      'NOTE esto no es una frase',
      '',
      'STYLE',
      '::cue { color: red }',
      '',
      'intro',
      '00:01.000 --> 00:02.500 align:start position:10%',
      '<v Ana><i>Hola</i> &amp; adiós',
      '',
      '00:00:03.000 --> 00:00:04.000',
      '<c.yellow>Segunda</c> <00:00:03.500>frase',
    ].join('\r\n');
    const parsed = parseSubtitleFile(`﻿${vtt}`, 'x.vtt');
    expect(parsed.format).toBe('vtt');
    expect(parsed.cues).toEqual([
      { startMs: 1000, endMs: 2500, text: 'Hola & adiós' },
      { startMs: 3000, endMs: 4000, text: 'Segunda frase' },
    ]);
  });

  it('salta bloques rotos y ordena por tiempo', () => {
    const srt = [
      '1',
      '00:00:05,000 --> 00:00:06,000',
      'B',
      '',
      'basura sin tiempos',
      '',
      '2',
      '00:00:01,000 --> 00:00:02,000',
      'A',
      '',
      '3',
      '00:00:09,000 --> 00:00:08,000',
      'al revés',
      '',
      '4',
      '00:00:10,000 --> 00:00:11,000',
      '{\\an8}',
    ].join('\n');
    const parsed = parseSubtitleFile(srt);
    expect(parsed.cues.map((c) => c.text)).toEqual(['A', 'B']);
    expect(parsed.skipped).toBe(3);
  });

  it('sin ninguna frase: error claro', () => {
    expect(() => parseSubtitleFile('hola\n\nadiós')).toThrow(SubtitleFileError);
    expect(() => parseSubtitleFile('')).toThrow('El archivo no tiene frases con tiempos.');
  });
});

describe('FileSubtitleProvider', () => {
  const other = (cues = 2): SubtitleProvider => ({
    id: 'capture',
    priority: 30,
    isAvailable: vi.fn(async () => true),
    listTracks: vi.fn(async () => [
      { id: 'en', lang: 'en', label: 'English', kind: 'manual' as const, isTranslatable: true },
    ]),
    load: vi.fn(async () => ({
      mode: 'complete' as const,
      cues: Array.from({ length: cues }, (_, i) => ({
        id: `c${i}`,
        startMs: i * 1000,
        endMs: i * 1000 + 900,
        text: `youtube ${i}`,
        lang: 'en',
        source: 'manual' as const,
      })),
    })),
  });

  it('cumple el contrato y va antes que los demás cuando hay archivo', async () => {
    const store = new SubtitleFileStore();
    const youtube = other();
    const orchestrator = new SubtitleOrchestrator({
      providers: [youtube, createFileProvider(store)],
      logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
      detectLanguage: async () => 'es',
    });
    expect(FILE_PROVIDER_PRIORITY).toBeGreaterThan(youtube.priority);

    const first = await orchestrator.load('vid');
    expect(first.source).toBe('capture');

    store.set('vid', { name: 'mio.srt', cues: [{ startMs: 0, endMs: 1000, text: 'Hola' }] });
    const withFile = await orchestrator.load('vid');
    expect(withFile).toMatchObject({ status: 'ready', source: 'file', cueCount: 1 });
    expect(withFile.track).toMatchObject({ id: 'file:mio.srt', label: 'mio.srt', lang: 'es' });
    expect(orchestrator.cues[0]).toMatchObject({ text: 'Hola', lang: 'es', source: 'file' });

    // Solo para ese vídeo; al quitarlo vuelven los de YouTube.
    expect((await orchestrator.load('otro')).source).toBe('capture');
    store.delete('vid');
    expect((await orchestrator.load('vid')).source).toBe('capture');
  });
});
