/*
 * Archivos de subtítulos (prompt 9): exportar la transcripción a SRT o TXT y leer SRT o VTT
 * que trae la persona. Funciones puras, sin DOM.
 */

/** Una frase con tiempos, tal como se guarda o se lee de un archivo. */
export interface TimedText {
  startMs: number;
  endMs: number;
  text: string;
  /** Traducción (solo al exportar). */
  translation?: string | undefined;
}

export type ExportContent = 'original' | 'translated' | 'both';
export type ExportFormat = 'srt' | 'txt';

const pad = (n: number, size = 2) => String(n).padStart(size, '0');

/** 3723004 → "01:02:03,004" (SRT) o "01:02:03.004" (VTT). */
export function formatTimestamp(ms: number, separator: ',' | '.' = ','): string {
  const total = Math.max(0, Math.round(ms));
  const hours = Math.floor(total / 3_600_000);
  const minutes = Math.floor((total % 3_600_000) / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}${separator}${pad(total % 1000, 3)}`;
}

/** Una línea en blanco cortaría el bloque SRT: se quitan y se recortan los bordes. */
function tidy(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}

/** Texto de la frase según lo que se exporta; sin traducción aún, el original. */
export function exportText(line: TimedText, content: ExportContent): string {
  const original = tidy(line.text);
  const translated = line.translation === undefined ? undefined : tidy(line.translation);
  if (content === 'original' || translated === undefined) return original;
  if (content === 'translated') return translated;
  return translated === original ? original : `${original}\n${translated}`;
}

export function toSrt(lines: readonly TimedText[], content: ExportContent = 'original'): string {
  const blocks = lines
    .map((line) => ({ line, text: exportText(line, content) }))
    .filter(({ text }) => text)
    .map(
      ({ line, text }, i) =>
        `${i + 1}\n${formatTimestamp(line.startMs)} --> ${formatTimestamp(line.endMs)}\n${text}`,
    );
  return blocks.length ? `${blocks.join('\n\n')}\n` : '';
}

/** Texto corrido: una frase por línea (con su traducción debajo si se piden ambas). */
export function toTxt(lines: readonly TimedText[], content: ExportContent = 'original'): string {
  const separator = content === 'both' ? '\n\n' : '\n';
  const parts = lines.map((line) => exportText(line, content)).filter(Boolean);
  return parts.length ? `${parts.join(separator)}\n` : '';
}

export function exportTranscript(
  lines: readonly TimedText[],
  format: ExportFormat,
  content: ExportContent,
): string {
  return format === 'srt' ? toSrt(lines, content) : toTxt(lines, content);
}

/** Nombre de archivo seguro a partir del título del vídeo. */
export function exportFileName(title: string | undefined, format: ExportFormat): string {
  const base =
    (title ?? '')
      .normalize('NFC')
      .replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'transcripcion';
  return `${base}.${format}`;
}

// ------------------------------ Lectura ------------------------------

export interface ParsedSubtitles {
  format: 'srt' | 'vtt';
  cues: TimedText[];
  /** Bloques que no se pudieron leer (se saltan). */
  skipped: number;
}

export class SubtitleFileError extends Error {
  override readonly name = 'SubtitleFileError';
}

/** Tamaño máximo aceptado: un SRT de varias horas ocupa menos de 1 MB. */
export const MAX_SUBTITLE_FILE_BYTES = 5_000_000;

const TIME = String.raw`(?:(\d{1,3}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})`;
const TIMING = new RegExp(String.raw`^\s*${TIME}\s*-->\s*${TIME}`);

function toMs(h: string | undefined, m: string, s: string, frac: string): number {
  const ms = Number(frac.padEnd(3, '0'));
  return ((Number(h ?? 0) * 60 + Number(m)) * 60 + Number(s)) * 1000 + ms;
}

/** Quita etiquetas (<i>, <c.color>, <00:00:01.000>) y órdenes de posición ({\an8}). */
function stripMarkup(text: string): string {
  return text
    .replace(/<\/?(?:i|b|u|s|font|c|v|ruby|rt|lang)(?:[.\s][^>]*)?>/gi, '')
    .replace(/<\d{1,2}:\d{2}(?::\d{2})?\.\d{3}>/g, '')
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/** Lee un SRT o un VTT. Lanza SubtitleFileError si no hay ninguna frase. */
export function parseSubtitleFile(content: string, fileName = ''): ParsedSubtitles {
  const text = content.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const format = /^WEBVTT\b/.test(text) || /\.vtt$/i.test(fileName) ? 'vtt' : 'srt';
  const cues: TimedText[] = [];
  let skipped = 0;

  for (const block of text.split(/\n{2,}/)) {
    const rows = block.split('\n').filter((row) => row.trim() !== '');
    const timingIndex = rows.findIndex((row) => TIMING.test(row));
    if (timingIndex === -1) {
      // Cabecera WEBVTT, NOTE, STYLE, REGION o basura: no son frases.
      if (rows.length && !/^(WEBVTT|NOTE|STYLE|REGION)\b/.test(rows[0] ?? '')) skipped++;
      continue;
    }
    const match = TIMING.exec(rows[timingIndex] ?? '');
    if (!match) continue;
    const [, h1, m1, s1, f1, h2, m2, s2, f2] = match;
    if (!m1 || !s1 || !f1 || !m2 || !s2 || !f2) continue;
    const startMs = toMs(h1, m1, s1, f1);
    const endMs = toMs(h2, m2, s2, f2);
    const body = tidy(stripMarkup(rows.slice(timingIndex + 1).join('\n')));
    if (!body || endMs < startMs) {
      skipped++;
      continue;
    }
    cues.push({ startMs, endMs, text: body });
  }

  if (!cues.length) throw new SubtitleFileError('El archivo no tiene frases con tiempos.');
  cues.sort((a, b) => a.startMs - b.startMs);
  return { format, cues, skipped };
}
