import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cue, PlaybackState, SpeechRequest } from '@/lib/contracts';
import {
  PREFETCH_COUNT,
  PREFETCH_HORIZON_MS,
  Scheduler,
  type SchedulerSettings,
  UNDUCK_DELAY_MS,
} from '@/lib/playback/scheduler';
import { cue, FakeAds, FakeMedia, FakeSpeech, SETTINGS } from './playback-fakes';

// Frases de 10 caracteres → 500 ms de voz a velocidad 1 (50 ms/carácter).
const CUES: Cue[] = [
  cue('c0', 1_000, 2_000, 'aaaaaaaaaa'),
  cue('c1', 3_000, 4_000, 'bbbbbbbbbb'),
  cue('c2', 5_000, 6_000, 'cccccccccc'),
];

function setup(
  settings: Partial<SchedulerSettings> = {},
  cues: Cue[] = CUES,
  isPending?: (cue: Cue) => boolean,
) {
  const media = new FakeMedia();
  const ads = new FakeAds();
  const speech = new FakeSpeech();
  const states: PlaybackState[] = [];
  const events: string[] = [];
  const scheduler = new Scheduler({
    speech,
    media,
    ads,
    settings: { ...SETTINGS, ...settings },
    onState: (s) => states.push(s),
    onSpeech: (e) => events.push(`${e.type} ${e.cue.id}`),
    ...(isPending ? { isPending } : {}),
  });
  scheduler.setSource({ mode: 'complete', cues });
  /** Avanza `ms` de reloj real en pasos de 50 ms (el vídeo avanza × playbackRate). */
  const step = async (ms: number) => {
    for (let done = 0; done < ms; done += 50) {
      if (!media.paused && !ads.showing) media.currentTime += (50 * media.playbackRate) / 1000;
      await vi.advanceTimersByTimeAsync(50);
      media.emit('timeupdate');
    }
  };
  return { media, ads, speech, states, events, scheduler, step };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('Scheduler: sincronización básica', () => {
  it('lee cada frase cuando el vídeo llega a ella', async () => {
    const { media, speech, step } = setup();
    media.play();
    await step(950);
    expect(speech.requests).toHaveLength(0);
    await step(100);
    expect(speech.requests.map((r) => r.text)).toEqual(['aaaaaaaaaa']);
    await step(5_000);
    expect(speech.requests.map((r) => r.text)).toEqual(['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc']);
    expect(speech.requests[0]).toMatchObject({ rate: 1, lang: 'en', voiceId: 'voice-en' });
  });

  it('desfase (offsetMs) retrasa y anticipación (leadMs) adelanta el inicio', async () => {
    const late = setup({ offsetMs: 400 });
    late.media.play();
    await late.step(1_300);
    expect(late.speech.requests).toHaveLength(0);
    await late.step(150);
    expect(late.speech.requests).toHaveLength(1);

    const early = setup({ leadMs: 300 });
    early.media.play();
    await early.step(750);
    expect(early.speech.requests).toHaveLength(1);
  });

  it('emite playback:state con la frase en curso', async () => {
    const { media, states, step } = setup();
    expect(states.at(-1)).toEqual({ status: 'paused', currentCueId: null });
    media.play();
    await step(1_050);
    expect(states.at(-1)).toEqual({
      status: 'reading',
      currentText: 'aaaaaaaaaa',
      currentCueId: 'c0',
    });
    await step(600);
    expect(states.at(-1)).toEqual({ status: 'reading', currentCueId: null });
  });

  it('pasa el texto por transformText y salta las frases que quedan vacías', async () => {
    const media = new FakeMedia();
    const speech = new FakeSpeech();
    const s = new Scheduler({
      speech,
      media,
      settings: SETTINGS,
      transformText: (c) => (c.id === 'c0' ? '' : c.text.toUpperCase()),
    });
    s.setSource({ mode: 'complete', cues: CUES });
    media.play();
    for (let i = 0; i < 120; i++) {
      media.currentTime += 0.05;
      await vi.advanceTimersByTimeAsync(50);
      media.emit('timeupdate');
    }
    expect(speech.requests.map((r) => r.text)).toEqual(['BBBBBBBBBB', 'CCCCCCCCCC']);
  });

  it('usa la voz elegida para el idioma; si no hay, la favorita', async () => {
    const chosen = setup({
      voiceByLang: { en: 'elegida' },
      favoriteVoiceByLang: { 'en-US': 'favorita' },
    });
    chosen.media.play();
    await chosen.step(1_050);
    expect(chosen.speech.requests[0]?.voiceId).toBe('elegida');

    const fav = setup({ favoriteVoiceByLang: { 'en-US': 'favorita' } });
    fav.media.play();
    await fav.step(1_050);
    expect(fav.speech.requests[0]?.voiceId).toBe('favorita');
  });

  it('expone el texto de la frase que suena en playback:state', async () => {
    const { media, states, step } = setup();
    media.play();
    await step(1_050);
    expect(states.at(-1)).toMatchObject({ currentCueId: 'c0', currentText: 'aaaaaaaaaa' });
    await step(600);
    expect(states.at(-1)?.currentText).toBeUndefined();
  });
});

describe('Scheduler: cambios de ajustes en caliente', () => {
  it('cambiar la velocidad a mitad de frase la repite al momento con la velocidad nueva', async () => {
    const { media, speech, scheduler, events, step } = setup();
    media.play();
    await step(1_100);
    expect(speech.requests).toHaveLength(1);
    scheduler.updateSettings({ ...SETTINGS, speed: 1.5 });
    await vi.advanceTimersByTimeAsync(0);
    expect(events).toContain('cancel c0');
    expect(speech.requests.map((r) => [r.text, r.rate])).toEqual([
      ['aaaaaaaaaa', 1],
      ['aaaaaaaaaa', 1.5],
    ]);
  });

  it('cambiar la voz a mitad de frase la repite con la voz nueva', async () => {
    const { media, speech, scheduler, step } = setup();
    media.play();
    await step(1_100);
    scheduler.updateSettings({ ...SETTINGS, voiceByLang: { en: 'otra' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(speech.requests.at(-1)).toMatchObject({ text: 'aaaaaaaaaa', voiceId: 'otra' });
  });

  it('un cambio que no se oye (desfase) no corta la frase', async () => {
    const { media, speech, scheduler, events, step } = setup();
    media.play();
    await step(1_100);
    scheduler.updateSettings({ ...SETTINGS, offsetMs: 100 });
    await vi.advanceTimersByTimeAsync(0);
    expect(events).not.toContain('cancel c0');
    expect(speech.requests).toHaveLength(1);
  });

  it('con el vídeo en pausa no habla: la frase se repite al reanudar', async () => {
    const { media, speech, scheduler, step } = setup();
    media.play();
    await step(1_100);
    media.pause();
    scheduler.updateSettings({ ...SETTINGS, speed: 2 });
    await vi.advanceTimersByTimeAsync(0);
    expect(speech.requests).toHaveLength(1);
    media.play();
    await step(50);
    expect(speech.requests.at(-1)).toMatchObject({ text: 'aaaaaaaaaa', rate: 2 });
  });
});

describe('Scheduler: políticas de ajuste', () => {
  // 30 caracteres → 1500 ms de voz para una ventana de 1000 ms.
  const LONG = [cue('l0', 1_000, 2_000, 'x'.repeat(30)), cue('l1', 2_000, 3_000, 'yyyy')];

  it('speedup: acelera lo justo, con tope de 1,5× la velocidad del usuario', async () => {
    // 24 caracteres = 1200 ms de voz en una ventana de ~1000 ms → ~1,2×.
    const { media, speech, step } = setup({ fitPolicy: 'speedup' }, [
      cue('m0', 1_000, 2_000, 'x'.repeat(24)),
    ]);
    media.play();
    await step(1_100);
    const rate = speech.requests[0]?.rate ?? 0;
    expect(rate).toBeGreaterThan(1.15);
    expect(rate).toBeLessThan(1.3);
    expect(speech.requests[0]?.text).toHaveLength(24);

    const tight = setup({ fitPolicy: 'speedup' }, LONG); // necesitaría 1,5×+ → tope 1,5×
    tight.media.play();
    await tight.step(1_100);
    expect(tight.speech.requests[0]?.rate).toBeCloseTo(1.5);

    const capped = setup({ fitPolicy: 'speedup', speed: 1.2 }, [
      cue('x', 1_000, 1_200, 'z'.repeat(40)),
    ]);
    capped.media.play();
    await capped.step(1_050);
    expect(capped.speech.requests[0]?.rate).toBeCloseTo(1.2 * 1.5);
  });

  it('skip: no lee la frase que no cabe y sigue con la siguiente', async () => {
    const { media, speech, events, step } = setup({ fitPolicy: 'skip' }, LONG);
    media.play();
    await step(2_200);
    expect(events).toContain('skip l0');
    expect(speech.requests.map((r) => r.text)).toEqual(['yyyy']);
  });

  it('pause: pausa el vídeo al acabar la ventana y lo reanuda al terminar la voz', async () => {
    const { media, speech, states, step } = setup({ fitPolicy: 'pause' }, LONG);
    media.play();
    await step(1_050);
    expect(speech.requests[0]?.rate).toBe(1);
    await step(1_000); // la ventana acaba en 2000 ms de vídeo
    expect(media.paused).toBe(true);
    expect(media.ms).toBeLessThan(2_100);
    expect(states.at(-1)?.status).toBe('reading'); // pausa nuestra, no del usuario
    expect(speech.active).toBeDefined(); // la voz sigue
    await step(600);
    expect(media.paused).toBe(false);
    expect(speech.log).toContain(`end ${'x'.repeat(30)}`);
  });
});

describe('Scheduler: eventos del vídeo', () => {
  it('seek: cancela la voz y se reubica (la frase a medias no se lee)', async () => {
    const { media, speech, step } = setup();
    media.play();
    await step(1_050);
    expect(speech.active?.text).toBe('aaaaaaaaaa');
    media.seek(3_500);
    expect(speech.log).toContain('abort aaaaaaaaaa');
    await step(1_000);
    expect(speech.requests.map((r) => r.text)).toEqual(['aaaaaaaaaa']); // c1 quedó atrás
    await step(600);
    expect(speech.requests.at(-1)?.text).toBe('cccccccccc');
  });

  it('seek hacia atrás: vuelve a leer desde ahí', async () => {
    const { media, speech, step } = setup();
    media.play();
    await step(3_700);
    media.seek(900);
    await step(200);
    expect(speech.requests.map((r) => r.text)).toEqual(['aaaaaaaaaa', 'bbbbbbbbbb', 'aaaaaaaaaa']);
  });

  it('ratechange: la velocidad efectiva es velocidad del usuario × velocidad del vídeo', async () => {
    const { media, speech, step } = setup({ speed: 1.25 });
    media.playbackRate = 2;
    media.play();
    await step(600); // 1200 ms de vídeo
    expect(speech.requests[0]?.rate).toBeCloseTo(2.5);
  });

  it('anuncio: corta la voz, no habla durante el anuncio y se reubica al volver', async () => {
    const { media, ads, speech, states, step } = setup();
    media.play();
    await step(1_050);
    ads.set(true);
    expect(speech.log).toContain('abort aaaaaaaaaa');
    expect(states.at(-1)?.status).toBe('ad');
    // Durante el anuncio el <video> reproduce el anuncio: su tiempo no es el del vídeo.
    for (let i = 0; i < 100; i++) {
      media.currentTime = 3 + i * 0.05;
      await vi.advanceTimersByTimeAsync(50);
      media.emit('timeupdate');
    }
    expect(speech.requests).toHaveLength(1);
    media.currentTime = 2.95;
    ads.set(false);
    await step(100);
    expect(speech.requests.at(-1)?.text).toBe('bbbbbbbbbb');
    expect(states.at(-1)?.status).toBe('reading');
  });

  it('pausa del usuario: calla al momento y no habla hasta reanudar', async () => {
    const { media, speech, states, step } = setup();
    media.play();
    await step(1_100);
    media.pause();
    expect(speech.active).toBeUndefined();
    expect(states.at(-1)?.status).toBe('paused');
    await vi.advanceTimersByTimeAsync(5_000);
    for (let i = 0; i < 10; i++) media.emit('timeupdate');
    expect(speech.requests).toHaveLength(1);
    media.play();
    await step(50);
    expect(speech.requests.map((r) => r.text)).toEqual(['aaaaaaaaaa', 'aaaaaaaaaa']); // la repite
  });
});

describe('Scheduler: volumen', () => {
  it('ducking: baja al 30 % mientras habla y vuelve después', async () => {
    const { media, step } = setup();
    media.play();
    await step(1_050);
    expect(media.volume).toBeCloseTo(0.24);
    await step(500 + UNDUCK_DELAY_MS + 100);
    expect(media.volume).toBe(0.8);
  });

  it('al apagar (dispose) el volumen vuelve exactamente al original, incluso a mitad de frase', async () => {
    const { media, scheduler, speech, states, step } = setup({ dubbing: false });
    media.play();
    await step(1_050);
    expect(media.volume).not.toBe(0.8);
    scheduler.dispose();
    expect(media.volume).toBe(0.8);
    expect(media.muted).toBe(false);
    expect(speech.active).toBeUndefined();
    expect(states.at(-1)).toEqual({ status: 'idle', currentCueId: null });
    await step(3_000);
    expect(speech.requests).toHaveLength(1);
  });

  it('modo doblaje: el vídeo en silencio mientras la lectura está activa', async () => {
    const { media, scheduler } = setup({ dubbing: true });
    expect(media.muted).toBe(true);
    scheduler.dispose();
    expect(media.muted).toBe(false);
    expect(media.volume).toBe(0.8);
  });
});

describe('Scheduler: fuente live', () => {
  it('lee cada frase al llegar, con su duración como ventana', async () => {
    const media = new FakeMedia();
    const speech = new FakeSpeech();
    let push: (c: Cue[]) => void = () => {};
    const s = new Scheduler({ speech, media, settings: SETTINGS });
    s.setSource({
      mode: 'live',
      subscribe(cb) {
        push = cb;
        return () => {};
      },
    });
    media.play();
    media.currentTime = 10;
    push([cue('d0', 8_000, 9_800, 'hola hola')]);
    expect(speech.requests.map((r) => r.text)).toEqual(['hola hola']);
    expect(s.cues[0]?.startMs).toBe(10_000);
  });
});

describe('Scheduler: palabra que suena (prompt 7)', () => {
  it('reenvía las palabras de la frase en curso y descarta las de una frase ya cortada', async () => {
    const speech = new FakeSpeech();
    const media = new FakeMedia();
    const words: string[] = [];
    const scheduler = new Scheduler({
      speech,
      media,
      settings: SETTINGS,
      onSpeech: (e) => {
        if (e.type === 'word') words.push(`${e.cue.id}@${e.word.charIndex}`);
      },
    });
    scheduler.setSource({ mode: 'complete', cues: CUES });
    void media.play();
    media.currentTime = 1;
    media.emit('timeupdate');
    await vi.advanceTimersByTimeAsync(0);
    const firstHooks = speech.hooks;

    firstHooks?.onWord?.({ charIndex: 0, charLength: 10 });
    media.pause(); // corta la frase
    firstHooks?.onWord?.({ charIndex: 5, charLength: 5 });

    expect(words).toEqual(['c0@0']);
  });
});

describe('Scheduler: frases traducidas (prompt 5)', () => {
  it('espera a una frase pendiente dentro de su ventana y la lee en cuanto llega el texto', async () => {
    const pending = new Set(['c0']);
    const { media, speech, scheduler, step } = setup({}, CUES, (c) => pending.has(c.id));
    media.play();
    await step(1_300);
    expect(speech.requests).toHaveLength(0);
    pending.delete('c0');
    scheduler.patchCues([
      { ...(CUES[0] as Cue), text: 'traducida', lang: 'es', source: 'translated' },
    ]);
    await step(50);
    expect(speech.requests[0]).toMatchObject({ text: 'traducida', lang: 'es' });
    expect(scheduler.cues[0]).toMatchObject({ startMs: 1_000, endMs: 2_000 }); // mismos tiempos
  });

  it('si la ventana acaba sin texto, la salta y sigue con la siguiente', async () => {
    const { media, speech, step } = setup({}, CUES, (c) => c.id === 'c0');
    media.play();
    await step(3_100);
    expect(speech.requests.map((r) => r.text)).toEqual(['bbbbbbbbbb']);
  });

  it('el texto traducido que no cabe usa la misma política de ajuste (speedup)', async () => {
    const pending = new Set(['c0']);
    const { media, speech, scheduler, step } = setup({}, CUES, (c) => pending.has(c.id));
    media.play();
    await step(500);
    pending.clear();
    // 30 caracteres → 1500 ms para una ventana de 1000 ms (hasta c1 a los 3000 ms: 2000 ms).
    scheduler.patchCues([{ ...(CUES[0] as Cue), text: 'x'.repeat(60), source: 'translated' }]);
    await step(600);
    expect(speech.requests[0]?.rate).toBeGreaterThan(1);
    expect(speech.requests[0]?.rate).toBeLessThanOrEqual(1.5);
  });
});

/** Voz con síntesis adelantada (como la neuronal): registra lo adelantado y sabe duraciones reales. */
class PrefetchingSpeech extends FakeSpeech {
  readonly prefetched: string[] = [];
  readonly realMs = new Map<string, number>();
  prefetch(req: SpeechRequest) {
    this.prefetched.push(req.text);
  }
  measuredDurationMs(req: SpeechRequest) {
    const ms = this.realMs.get(req.text);
    return ms === undefined ? undefined : ms / req.rate;
  }
}

function setupPrefetch(settings: Partial<SchedulerSettings> = {}, cues: Cue[] = CUES) {
  const media = new FakeMedia();
  const speech = new PrefetchingSpeech();
  const events: string[] = [];
  const scheduler = new Scheduler({
    speech,
    media,
    settings: { ...SETTINGS, ...settings },
    onSpeech: (e) => events.push(`${e.type} ${e.cue.id}`),
  });
  scheduler.setSource({ mode: 'complete', cues });
  const step = async (ms: number) => {
    for (let done = 0; done < ms; done += 50) {
      if (!media.paused) media.currentTime += (50 * media.playbackRate) / 1000;
      await vi.advanceTimersByTimeAsync(50);
      media.emit('timeupdate');
    }
  };
  return { media, speech, events, scheduler, step };
}

describe('Scheduler: síntesis adelantada (voces neuronales)', () => {
  it(`con el vídeo en pausa ya adelanta las próximas ${PREFETCH_COUNT} frases`, () => {
    const many = Array.from({ length: 6 }, (_, i) =>
      cue(`c${i}`, 1_000 + i * 2_000, 2_000 + i * 2_000, `frase ${i}`),
    );
    const { speech, media } = setupPrefetch({}, many);

    media.emit('timeupdate');

    expect(speech.prefetched).toEqual(['frase 0', 'frase 1', 'frase 2']);
    expect(speech.requests).toHaveLength(0);
  });

  it(`no adelanta frases a más de ${PREFETCH_HORIZON_MS / 1000} s del punto actual`, () => {
    const far = [
      cue('c0', 1_000, 2_000, 'cerca'),
      cue('c1', PREFETCH_HORIZON_MS + 5_000, PREFETCH_HORIZON_MS + 6_000, 'lejos'),
    ];
    const { speech, media } = setupPrefetch({}, far);

    media.emit('timeupdate');

    expect(speech.prefetched).toEqual(['cerca']);
  });

  it('la duración real manda sobre la estimación al aplicar la política (saltar)', async () => {
    const { speech, media, events, step } = setupPrefetch({ fitPolicy: 'skip' });
    // Estimada: 500 ms (cabe). Real: 3 s (no cabe en la ventana de 2 s).
    speech.realMs.set('aaaaaaaaaa', 3_000);

    media.play();
    await step(1_100);

    expect(events).toContain('skip c0');
    expect(speech.requests.map((r) => r.text)).not.toContain('aaaaaaaaaa');
  });
});
