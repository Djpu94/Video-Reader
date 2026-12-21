import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cue } from '@/lib/contracts';
import type { CuesUpdate } from '@/lib/playback/controller';
import { CueTranslator, type TranslateFn } from '@/lib/translation/cue-translator';
import type { TranslateChunk, TranslateRequest } from '@/lib/translation/protocol';
import { cue } from './playback-fakes';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Frases cada 10 s durante 3 minutos. */
const CUES: Cue[] = Array.from({ length: 18 }, (_, i) =>
  cue(`c${i}`, i * 10_000, i * 10_000 + 2_000, `line ${i}`),
);
const complete = (cues = CUES): CuesUpdate => ({
  videoId: 'dQw4w9WgXcQ',
  trackId: '.en',
  mode: 'complete',
  append: false,
  cues,
});

interface Job {
  req: TranslateRequest;
  onChunk: (c: TranslateChunk) => void;
  resolve: () => void;
  reject: (e: Error) => void;
}

function setup(onUnavailable?: (info: { videoId: string; from: string; to: string }) => void) {
  const jobs: Job[] = [];
  const translate: TranslateFn = (req, onChunk) =>
    new Promise<void>((resolve, reject) => jobs.push({ req, onChunk, resolve, reject }));
  const out = { setCues: vi.fn<(u: CuesUpdate) => void>(), patchCues: vi.fn<(c: Cue[]) => void>() };
  let time = 0;
  const tr = new CueTranslator({
    translate,
    output: out,
    getTimeMs: () => time,
    intervalMs: 1_000,
    ...(onUnavailable ? { onUnavailable } : {}),
  });
  const answer = (job: Job, ids = job.req.cues.map((c) => c.id)) => {
    job.onChunk({
      kind: 'translations',
      cached: false,
      translations: job.req.cues
        .filter((c) => ids.includes(c.id))
        .map((c) => ({ id: c.id, text: `[es] ${c.text}` })),
    });
  };
  return { tr, out, jobs, answer, setTime: (ms: number) => (time = ms) };
}

describe('CueTranslator', () => {
  it('sin traducción (o mismo idioma) las frases pasan tal cual', () => {
    const { tr, out, jobs } = setup();
    tr.push(complete());
    expect(out.setCues).toHaveBeenLastCalledWith(complete());
    tr.setTarget('en-GB');
    expect(out.setCues).toHaveBeenLastCalledWith(complete());
    expect(jobs).toHaveLength(0);
  });

  it('entrega las frases al momento con los mismos tiempos, pendientes y source "translated"', () => {
    const { tr, out } = setup();
    tr.setTarget('es');
    tr.push(complete());
    const sent = out.setCues.mock.calls.at(-1)?.[0];
    expect(sent?.cues.map((c) => [c.id, c.startMs, c.endMs, c.text, c.lang, c.source])[1]).toEqual([
      'c1',
      10_000,
      12_000,
      '',
      'es',
      'translated',
    ]);
    expect(tr.isPending(CUES[0] as Cue)).toBe(true);
  });

  it('pide solo la ventana de los próximos 60 s y la va moviendo con el vídeo', async () => {
    const { tr, jobs, answer, setTime } = setup();
    tr.setTarget('es');
    tr.push(complete());
    expect(jobs[0]?.req.cues.map((c) => c.id)).toEqual(['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6']);
    expect(jobs[0]?.req).toMatchObject({
      videoId: 'dQw4w9WgXcQ',
      trackId: '.en',
      from: 'en',
      to: 'es',
    });
    answer(jobs[0] as Job);
    jobs[0]?.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(jobs).toHaveLength(1); // nada más en la ventana

    setTime(45_000);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(jobs[1]?.req.cues.map((c) => c.id)).toEqual(['c7', 'c8', 'c9', 'c10']);
  });

  it('aplica cada traducción en cuanto llega (patch) y deja de estar pendiente', () => {
    const { tr, out, jobs, answer } = setup();
    tr.setTarget('es');
    tr.push(complete());
    answer(jobs[0] as Job, ['c0', 'c1']);
    const patched = out.patchCues.mock.calls[0]?.[0];
    expect(patched?.map((c) => [c.id, c.text, c.startMs, c.source])).toEqual([
      ['c0', '[es] line 0', 0, 'translated'],
      ['c1', '[es] line 1', 10_000, 'translated'],
    ]);
    expect(tr.isPending(CUES[0] as Cue)).toBe(false);
    expect(tr.isPending(CUES[2] as Cue)).toBe(true);
  });

  it('reintento parcial: si el trabajo se corta, solo se piden de nuevo las que faltaban', async () => {
    const { tr, jobs, answer } = setup();
    tr.setTarget('es');
    tr.push(complete());
    answer(jobs[0] as Job, ['c0', 'c1', 'c2']);
    jobs[0]?.reject(new Error('Conexión cortada'));
    await vi.advanceTimersByTimeAsync(0);
    expect(jobs[1]?.req.cues.map((c) => c.id)).toEqual(['c3', 'c4', 'c5', 'c6']);
  });

  it('tras varios intentos fallidos la frase se da por perdida (deja de esperar)', async () => {
    const { tr, jobs } = setup();
    tr.setTarget('es');
    tr.push(complete([CUES[0] as Cue]));
    for (let i = 0; i < 3; i++) {
      jobs[i]?.reject(new Error('x'));
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(jobs).toHaveLength(3);
    expect(tr.isPending(CUES[0] as Cue)).toBe(false);
  });

  it('par no soportado: se leen las originales', () => {
    const { tr, out, jobs } = setup();
    tr.setTarget('es');
    tr.push(complete());
    jobs[0]?.onChunk({ kind: 'unsupported', from: 'en', to: 'es' });
    expect(out.setCues).toHaveBeenLastCalledWith(complete());
    expect(tr.isPending(CUES[0] as Cue)).toBe(false);
  });

  it('sin traducción local avisa para usar otra fuente (la de YouTube)', () => {
    const onUnavailable = vi.fn();
    const { tr, jobs } = setup(onUnavailable);
    tr.setTarget('es');
    tr.push(complete());
    jobs[0]?.onChunk({ kind: 'unsupported', from: 'en', to: 'es' });
    expect(onUnavailable).toHaveBeenCalledWith({
      videoId: complete().videoId,
      from: 'en',
      to: 'es',
    });
  });

  it('si no se traduce ni una frase también avisa; si ya tradujo alguna, no', () => {
    const onUnavailable = vi.fn();
    const { tr, jobs, answer } = setup(onUnavailable);
    tr.setTarget('es');
    tr.push(complete());
    const [job] = jobs;
    if (!job) throw new Error('sin trabajo');
    const [first, ...rest] = job.req.cues;
    answer(job, first ? [first.id] : []);
    job.onChunk({ kind: 'failed', ids: rest.map((c) => c.id), reason: 'x' });
    expect(onUnavailable).not.toHaveBeenCalled();

    tr.push(complete());
    jobs.at(-1)?.onChunk({ kind: 'failed', ids: ['c0', 'c1'], reason: 'x' });
    expect(onUnavailable).toHaveBeenCalledTimes(1);
  });

  it('cambiar de idioma destino reaplica; apagar vuelve a las originales', () => {
    const { tr, out, jobs } = setup();
    tr.setTarget('es');
    tr.push(complete());
    tr.setTarget('fr');
    expect(jobs.at(-1)?.req.to).toBe('fr');
    tr.setTarget(null);
    expect(out.setCues).toHaveBeenLastCalledWith(complete());
  });

  it('en vivo: cada lote se entrega ya traducido', () => {
    const { tr, out, jobs, answer } = setup();
    tr.setTarget('es');
    const live = { videoId: 'v', trackId: 't', mode: 'live' as const };
    tr.push({ ...live, append: false, cues: [] });
    tr.push({ ...live, append: true, cues: [cue('d0', 0, 1_000, 'hi')] });
    expect(out.setCues).toHaveBeenCalledTimes(1);
    answer(jobs[0] as Job);
    expect(out.setCues).toHaveBeenLastCalledWith(
      expect.objectContaining({
        append: true,
        cues: [
          expect.objectContaining({ id: 'd0', text: '[es] hi', source: 'translated', lang: 'es' }),
        ],
      }),
    );
  });
});
