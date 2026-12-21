import { describe, expect, it, vi } from 'vitest';
import type { Cue, CueSource, SubtitleProvider, SubtitlesState, Track } from '@/lib/contracts';
import { SubtitleOrchestrator } from '@/lib/subtitles/orchestrator';

const VIDEO = 'dQw4w9WgXcQ';
const EN: Track = { id: '.en', lang: 'en', label: 'English', kind: 'manual', isTranslatable: true };
const ES: Track = { id: '.es', lang: 'es', label: 'Spanish', kind: 'manual', isTranslatable: true };

const cue = (i: number, text = `frase ${i}`, lang = 'en'): Cue => ({
  id: `c${i}`,
  startMs: i * 1000,
  endMs: i * 1000 + 900,
  text,
  lang,
  source: 'manual',
});

type Behaviour = 'ok' | 'throw' | 'empty' | 'hang' | 'unavailable' | 'no-tracks';

function provider(
  id: string,
  priority: number,
  behaviour: Behaviour,
  opts: { tracks?: Track[]; cues?: Cue[] } = {},
): SubtitleProvider & { load: ReturnType<typeof vi.fn> } {
  const tracks = opts.tracks ?? [EN, ES];
  return {
    id,
    priority,
    isAvailable: async () => behaviour !== 'unavailable',
    listTracks: async () => (behaviour === 'no-tracks' ? [] : tracks),
    load: vi.fn(async (_v: string, track: Track, signal?: AbortSignal): Promise<CueSource> => {
      if (behaviour === 'throw') throw new Error(`${id} roto`);
      if (behaviour === 'empty') return { mode: 'complete', cues: [] };
      if (behaviour === 'hang') {
        return new Promise((_, reject) =>
          signal?.addEventListener('abort', () => reject(new DOMException('x', 'AbortError'))),
        );
      }
      return { mode: 'complete', cues: opts.cues ?? [cue(0, track.lang), cue(1)] };
    }),
  };
}

const quiet = { info: vi.fn(), warn: vi.fn(), debug: vi.fn() };

function make(
  providers: SubtitleProvider[],
  extra: Partial<ConstructorParameters<typeof SubtitleOrchestrator>[0]> = {},
) {
  const states: SubtitlesState[] = [];
  const orch = new SubtitleOrchestrator({
    providers,
    timeoutMs: 50,
    logger: quiet,
    onState: (s) => states.push(s),
    ...extra,
  });
  return { orch, states };
}

describe('SubtitleOrchestrator', () => {
  it('usa el primer proveedor por prioridad y emite loading → ready', async () => {
    const dom = provider('dom', 10, 'ok');
    const capture = provider('capture', 30, 'ok');
    const { orch, states } = make([dom, capture]);
    const state = await orch.load(VIDEO);
    expect(states.map((s) => s.status)).toEqual(['loading', 'ready']);
    expect(state).toMatchObject({
      status: 'ready',
      videoId: VIDEO,
      source: 'capture',
      cueCount: 2,
      mode: 'complete',
      track: EN,
    });
    expect(state.tracks).toEqual([EN, ES]);
    expect(dom.load).not.toHaveBeenCalled();
  });

  it.each<[Behaviour, string]>([
    ['throw', 'error'],
    ['empty', 'respuesta vacía'],
    ['hang', 'timeout'],
    ['unavailable', 'no disponible'],
  ])('pasa al siguiente proveedor si el primero falla (%s: %s)', async (behaviour) => {
    const { orch } = make([provider('capture', 30, behaviour), provider('transcript', 20, 'ok')]);
    expect(await orch.load(VIDEO)).toMatchObject({ status: 'ready', source: 'transcript' });
  });

  it('recorre la cadena completa hasta el DOM', async () => {
    const { orch } = make([
      provider('capture', 30, 'empty'),
      provider('transcript', 20, 'throw'),
      provider('dom', 10, 'ok'),
    ]);
    expect((await orch.load(VIDEO)).source).toBe('dom');
  });

  it('no-subtitles si nadie tiene pistas; capture-failed si las hay pero todos fallan', async () => {
    const none = make([provider('capture', 30, 'no-tracks'), provider('dom', 10, 'no-tracks')]);
    expect((await none.orch.load(VIDEO)).status).toBe('no-subtitles');
    const failed = make([provider('capture', 30, 'throw'), provider('dom', 10, 'empty')]);
    expect(await failed.orch.load(VIDEO)).toEqual({ status: 'capture-failed', videoId: VIDEO });
    expect((await failed.orch.load(null)).status).toBe('no-subtitles');
  });

  it('cachea por vídeo y pista en memoria; reload() la ignora', async () => {
    const capture = provider('capture', 30, 'ok');
    const { orch } = make([capture]);
    await orch.load(VIDEO);
    await orch.load('jNQXAC9IVRw');
    await orch.load(VIDEO);
    expect(capture.load).toHaveBeenCalledTimes(2);
    await orch.reload();
    expect(capture.load).toHaveBeenCalledTimes(3);
  });

  it('apagada no busca nada y emite off', async () => {
    const p = provider('capture', 30, 'ok');
    const { orch, states } = make([p]);
    expect(orch.idle(VIDEO)).toEqual({ status: 'off', videoId: VIDEO });
    expect(states.at(-1)).toEqual({ status: 'off', videoId: VIDEO });
    expect(p.load).not.toHaveBeenCalled();
  });

  it('prefiere la pista en el idioma de la persona (cambia con setPreferredLang)', async () => {
    const p = provider('capture', 30, 'ok');
    const { orch } = make([p], { preferredLang: 'es' });
    expect((await orch.load(VIDEO)).track?.id).toBe('.es');
    orch.setPreferredLang('en');
    expect((await orch.load(VIDEO)).track?.id).toBe('.en');
  });

  it('translateWithYoutube recarga la pista traducida por YouTube, solo para ese vídeo', async () => {
    const p = provider('capture', 30, 'ok', { tracks: [EN] });
    const { orch } = make([p]);
    await orch.load(VIDEO);
    const state = await orch.translateWithYoutube(VIDEO, 'fr');
    expect(state.track).toMatchObject({ id: '.en>fr', lang: 'fr', translatedFrom: 'en' });
    expect(p.load).toHaveBeenLastCalledWith(VIDEO, state.track, expect.anything());
    // Otro vídeo: vuelve a la pista original.
    expect((await orch.load('jNQXAC9IVRw')).track?.id).toBe('.en');
  });

  it('selectTrack cambia de pista y reinicia el estado', async () => {
    const { orch, states } = make([provider('capture', 30, 'ok')]);
    await orch.load(VIDEO);
    const state = await orch.selectTrack('.es');
    expect(state.track).toEqual(ES);
    expect(states.map((s) => s.status)).toEqual(['loading', 'ready', 'loading', 'ready']);
    expect(orch.cues[0]?.text).toBe('es');
  });

  it('al cambiar de vídeo aborta la carga anterior sin que pise el estado nuevo', async () => {
    let release: () => void = () => {};
    const slow: SubtitleProvider = {
      ...provider('capture', 30, 'ok'),
      load: (_v, _t, signal) =>
        new Promise((resolve, reject) => {
          release = () => resolve({ mode: 'complete', cues: [cue(0)] });
          signal?.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')));
        }),
    };
    const { orch } = make([slow, provider('dom', 10, 'ok')], { timeoutMs: 1_000 });
    const first = orch.load(VIDEO);
    await new Promise((r) => setTimeout(r, 5));
    const second = orch.load('jNQXAC9IVRw');
    release();
    await first;
    const state = await second;
    expect(orch.state).toBe(state);
    expect(state.videoId).toBe('jNQXAC9IVRw');
  });

  it('detecta el idioma con LanguageDetector cuando la pista no lo trae', async () => {
    const und: Track = { ...EN, id: 'dom', lang: 'und' };
    const detectLanguage = vi.fn(async () => 'es');
    const { orch } = make([provider('dom', 10, 'ok', { tracks: [und], cues: [cue(0, 'hola')] })], {
      detectLanguage,
    });
    const state = await orch.load(VIDEO);
    expect(detectLanguage).toHaveBeenCalledWith('hola');
    expect(state.track?.lang).toBe('es');
    expect(orch.cues[0]?.lang).toBe('es');
  });

  it('modo live: ready al suscribirse, cuenta cues que llegan y se desuscribe al reiniciar', async () => {
    let push: (cues: Cue[]) => void = () => {};
    const unsubscribe = vi.fn();
    const live: SubtitleProvider = {
      ...provider('dom', 10, 'ok', { tracks: [{ ...EN, lang: 'und' }] }),
      load: async () => ({
        mode: 'live',
        subscribe(cb) {
          push = cb;
          return unsubscribe;
        },
      }),
    };
    const detectLanguage = vi.fn(async () => 'en');
    const { orch } = make([live], { detectLanguage });
    expect(await orch.load(VIDEO)).toMatchObject({ status: 'ready', mode: 'live', cueCount: 0 });
    push([cue(0, 'short')]);
    expect(orch.state.cueCount).toBe(1);
    expect(detectLanguage).not.toHaveBeenCalled(); // poco texto todavía
    push([cue(1, 'a much longer sentence so that the detector has enough text to work with')]);
    await vi.waitFor(() => expect(orch.state.track?.lang).toBe('en'));
    expect(orch.cues.every((c) => c.lang === 'en')).toBe(true);
    await orch.load('jNQXAC9IVRw');
    expect(unsubscribe).toHaveBeenCalledOnce();
    push([cue(2)]); // llega tarde: se ignora
    expect(orch.state.videoId).toBe('jNQXAC9IVRw');
  });
});
