import { describe, expect, it } from 'vitest';
import { deriveStatus } from '@/lib/ui/status';
import { PLAYBACK, SUBTITLES, VIDEO } from './ui-fixtures';

const base = { enabled: true, videoId: VIDEO, subtitles: SUBTITLES.ready, playback: PLAYBACK.idle };

describe('deriveStatus', () => {
  it('sin vídeo en la pestaña', () => {
    const v = deriveStatus({ ...base, videoId: null, subtitles: null, playback: null });
    expect(v.kind).toBe('no-video');
    expect(v.pill.label).toBe('Sin vídeo');
    expect(v.notice?.title).toBe('Abre un vídeo de YouTube');
  });

  it.each([
    ['loading', 'loading', 'Buscando subtítulos…', 'quiet'],
    ['no-subtitles', 'no-subtitles', 'Sin subtítulos', 'info'],
    ['capture-failed', 'capture-failed', 'Sin acceso a subtítulos', 'error'],
  ] as const)('subtitles:state %s', (status, kind, label, tone) => {
    const v = deriveStatus({ ...base, subtitles: SUBTITLES[status] });
    expect(v.kind).toBe(kind);
    expect(v.pill.label).toBe(label);
    expect(v.notice?.tone).toBe(tone);
  });

  it('error de captura ofrece "Activar CC por mí"', () => {
    const v = deriveStatus({ ...base, subtitles: SUBTITLES['capture-failed'] });
    expect(v.pill.tone).toBe('warning');
    expect(v.notice?.action).toBe('enable-cc');
  });

  it.each([
    ['reading', 'Leyendo ahora…', 'active', undefined],
    ['paused', 'En pausa', 'neutral', 'quiet'],
    ['ad', 'Anuncio', 'neutral', 'info'],
    ['idle', 'Listo', 'neutral', 'quiet'],
  ] as const)('playback:state %s', (status, label, tone, noticeTone) => {
    const v = deriveStatus({ ...base, playback: PLAYBACK[status] });
    expect(v.pill).toEqual({ label, tone });
    expect(v.notice?.tone).toBe(noticeTone);
  });

  it('subtítulos listos: aviso discreto con frases e idioma', () => {
    const v = deriveStatus(base);
    expect(v.notice).toEqual({ tone: 'quiet', title: 'Subtítulos listos · 142 frases · inglés' });
  });

  it('apagado: la pastilla dice "Apagado" pero los problemas de subtítulos se avisan', () => {
    expect(deriveStatus({ ...base, enabled: false }).pill.label).toBe('Apagado');
    expect(deriveStatus({ ...base, enabled: false }).notice).toBeUndefined();
    const failed = deriveStatus({
      ...base,
      enabled: false,
      subtitles: SUBTITLES['capture-failed'],
    });
    expect(failed.pill.tone).toBe('off');
    expect(failed.notice?.action).toBe('enable-cc');
  });
});
