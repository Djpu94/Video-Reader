import { describe, expect, it, vi } from 'vitest';
import type { SpeechRequest } from '@/lib/contracts';
import { runOffscreenJob } from '@/lib/offscreen/client';
import { JobError } from '@/lib/offscreen/jobs';
import { createJobServer } from '@/lib/offscreen/server';
import { encodeWav } from '@/lib/speech/neural/audio-output';
import { PiperVoice } from '@/lib/speech/neural/engine';
import { NeuralSpeech, type RunTtsJob } from '@/lib/speech/neural/neural-speech';
import { type TtsChunk, TtsChunkSchema, type TtsPayload } from '@/lib/speech/neural/protocol';
import { NeuralSpeechService } from '@/lib/speech/neural/service';
import { CorruptVoiceError, MissingVoiceError, VoiceStore } from '@/lib/speech/neural/voice-store';
import { SwitchableSpeech } from '@/lib/speech/switchable';
import { isAbortError } from '@/lib/util/async';
import {
  FakeAudioOutput,
  FakeNeuralRuntime,
  memoryFileStore,
  PIPER_CONFIG,
  testCatalog,
} from './neural-fakes';
import { FakeSpeech } from './playback-fakes';
import { portPair } from './translation-fakes';

const DAVE = 'piper:es_ES-davefx-medium';
const request = (patch: Partial<SpeechRequest> = {}): SpeechRequest => ({
  text: 'Hola',
  lang: 'es-ES',
  voiceId: DAVE,
  rate: 1,
  pitch: 1,
  volume: 0.8,
  ...patch,
});

describe('PiperVoice', () => {
  it('más velocidad = fonemas más cortos (length_scale / rate), dentro de 0,5–2', async () => {
    const runtime = new FakeNeuralRuntime();
    const voice = await PiperVoice.load(new ArrayBuffer(1), PIPER_CONFIG, runtime);

    await voice.synthesize('hola', 2);
    await voice.synthesize('hola', 8);

    expect(runtime.runs.map((r) => r.lengthScale)).toEqual([0.5, 0.5]);
  });

  it('lo que debe sonar ya pasa delante de lo adelantado', async () => {
    const runtime = new FakeNeuralRuntime();
    const voice = await PiperVoice.load(new ArrayBuffer(1), PIPER_CONFIG, runtime);

    const ahead = [voice.synthesize('a', 1), voice.synthesize('bb', 1)];
    const now = voice.synthesize('ccc', 1, 'now');
    await Promise.all([...ahead, now]);

    // 'a' ya estaba en marcha; 'ccc' adelanta a 'bb'.
    expect(runtime.runs.map((r) => r.ids.length)).toEqual([1, 3, 2]);
  });

  it('rechaza una configuración inválida con un mensaje claro', async () => {
    await expect(PiperVoice.load(new ArrayBuffer(1), {}, new FakeNeuralRuntime())).rejects.toThrow(
      'La configuración de la voz no es válida',
    );
  });
});

describe('encodeWav', () => {
  it('cabecera RIFF/WAVE PCM 16 bits mono con la frecuencia de muestreo', () => {
    const wav = new DataView(
      encodeWav({ samples: new Float32Array([0, 1, -1]), sampleRate: 22_050 }),
    );
    const text = (offset: number) => String.fromCharCode(...new Uint8Array(wav.buffer, offset, 4));

    expect([text(0), text(8), text(36)]).toEqual(['RIFF', 'WAVE', 'data']);
    expect(wav.getUint32(24, true)).toBe(22_050);
    expect(wav.byteLength).toBe(44 + 3 * 2);
    expect(wav.getInt16(46, true)).toBe(0x7fff);
  });
});

/** Servicio del offscreen con almacén y runtime falsos; `load` se puede sustituir. */
function service(load?: VoiceStore['load']) {
  const runtime = new FakeNeuralRuntime();
  const output = new FakeAudioOutput();
  const store = {
    load:
      load ??
      (async () => ({
        engine: 'piper' as const,
        entry: {} as never,
        model: new ArrayBuffer(1),
        config: PIPER_CONFIG,
      })),
    loadPhonemizerData: async () => new ArrayBuffer(1),
    loadKokoroModel: async () => new ArrayBuffer(1),
  };
  const svc = new NeuralSpeechService({ store, createRuntime: async () => runtime, output });
  return { svc, runtime, output };
}

async function collect(stream: AsyncGenerator<TtsChunk>): Promise<TtsChunk[]> {
  const chunks: TtsChunk[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks;
}

describe('NeuralSpeechService (offscreen)', () => {
  it('síntesis adelantada: devuelve la duración real y la reutiliza al hablar', async () => {
    const { svc, runtime, output } = service();
    const signal = new AbortController().signal;

    const [synth] = await collect(
      svc.handle({ op: 'synthesize', voiceId: DAVE, text: 'Hola', rate: 1 }, signal),
    );
    const speaking = collect(
      svc.handle({ op: 'speak', voiceId: DAVE, text: 'Hola', rate: 1.5, volume: 0.5 }, signal),
    );
    await vi.waitFor(() => expect(output.played).toHaveLength(1));
    output.finish();
    const [started] = await speaking;

    expect(synth).toMatchObject({ kind: 'synthesized', synthRate: 1 });
    expect(runtime.runs).toHaveLength(1); // no se sintetizó dos veces
    expect(output.played[0]?.options).toMatchObject({ playbackRate: 1.5, volume: 0.5 });
    expect(started?.kind === 'started' && started.durationMs).toBeCloseTo(
      (synth?.kind === 'synthesized' ? synth.durationMs : 0) / 1.5,
    );
  });

  it('abortar corta la reproducción', async () => {
    const { svc, output } = service();
    const controller = new AbortController();

    const speaking = collect(
      svc.handle(
        { op: 'speak', voiceId: DAVE, text: 'Hola', rate: 1, volume: 1 },
        controller.signal,
      ),
    );
    await vi.waitFor(() => expect(output.played).toHaveLength(1));
    controller.abort();

    expect(isAbortError(await speaking.catch((e: unknown) => e))).toBe(true);
  });

  it.each([
    [new CorruptVoiceError('x.onnx'), 'voice-corrupt'],
    [new MissingVoiceError(DAVE), 'voice-missing'],
    [new Error('WebGPU explotó'), 'voice-failed'],
  ])('error al cargar (%s) → JobError %s', async (error, code) => {
    const { svc } = service(async () => {
      throw error;
    });

    const failure = await collect(
      svc.handle(
        { op: 'synthesize', voiceId: DAVE, text: 'Hola', rate: 1 },
        new AbortController().signal,
      ),
    ).catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(JobError);
    expect(failure).toMatchObject({ code });
  });
});

/** NeuralSpeech con un runJob falso que responde como el offscreen. */
function neural(runJob: RunTtsJob) {
  const system = new FakeSpeech();
  const onFallback = vi.fn();
  const speech = new NeuralSpeech({ system, runJob, onFallback });
  return { speech, system, onFallback };
}

describe('NeuralSpeech (content script)', () => {
  it('tras adelantar, conoce la duración real a cualquier velocidad', async () => {
    const runJob = vi.fn<RunTtsJob>(async (_payload, onChunk) => {
      onChunk({ kind: 'synthesized', durationMs: 2_000, synthRate: 1 });
    });
    const { speech } = neural(runJob);

    expect(speech.measuredDurationMs(request())).toBeUndefined();
    speech.prefetch(request());
    speech.prefetch(request()); // idempotente
    await vi.waitFor(() => expect(speech.measuredDurationMs(request({ rate: 2 }))).toBe(1_000));

    expect(runJob).toHaveBeenCalledTimes(1);
  });

  it('las voces que no son naturales van directas a la voz del sistema', async () => {
    const runJob = vi.fn<RunTtsJob>();
    const { speech, system } = neural(runJob);

    void speech.speak(request({ voiceId: 'Microsoft Helena' }), new AbortController().signal);

    expect(runJob).not.toHaveBeenCalled();
    expect(system.requests[0]?.voiceId).toBe('Microsoft Helena');
  });

  it('sin eventos de palabra: las estima con la duración real del clip', async () => {
    vi.useFakeTimers();
    let finish: () => void = () => undefined;
    const runJob = vi.fn<RunTtsJob>(
      (_payload, onChunk) =>
        new Promise<void>((resolve) => {
          onChunk({ kind: 'started', durationMs: 1_000 });
          finish = resolve;
        }),
    );
    const speech = new NeuralSpeech({ system: new FakeSpeech(), runJob });
    const seen: number[] = [];

    const done = speech.speak(request({ text: 'uno dos' }), new AbortController().signal, {
      onWord: (w) => seen.push(w.charIndex),
    });
    await vi.advanceTimersByTimeAsync(600); // "dos" empieza en 4/7 de 1 s ≈ 571 ms
    finish();
    await done;
    vi.useRealTimers();

    expect(seen).toEqual([0, 4]);
  });

  it('avisa de la latencia cuando la frase empieza a sonar', async () => {
    const runJob = vi.fn<RunTtsJob>(async (_payload, onChunk) => {
      onChunk({ kind: 'started', durationMs: 1_000 });
    });
    const onAudioStart = vi.fn();
    const speech = new NeuralSpeech({ system: new FakeSpeech(), runJob, onAudioStart });

    await speech.speak(request(), new AbortController().signal);

    expect(onAudioStart).toHaveBeenCalledWith(expect.any(Number), request());
  });

  it('a través de SwitchableSpeech el planificador sigue adelantando y midiendo', async () => {
    const runJob = vi.fn<RunTtsJob>(async (_payload, onChunk) => {
      onChunk({ kind: 'synthesized', durationMs: 2_000, synthRate: 1 });
    });
    const switchable = new SwitchableSpeech(neural(runJob).speech);

    switchable.prefetch(request());
    await vi.waitFor(() => expect(switchable.measuredDurationMs(request())).toBe(2_000));
  });

  it('un fallo pasajero (conexión cortada) usa la del sistema solo esa vez', async () => {
    const runJob = vi.fn<RunTtsJob>(async () => {
      throw new JobError('disconnected', 'Conexión cortada');
    });
    const { speech, system, onFallback } = neural(runJob);

    void speech.speak(request(), new AbortController().signal);
    await vi.waitFor(() => expect(system.requests).toHaveLength(1));

    expect(onFallback).not.toHaveBeenCalled();
    expect(speech.resolveVoiceId('es-ES', DAVE)).toBe(DAVE);
  });
});

/** Todo junto: NeuralSpeech → trabajo `tts` por puertos → servidor del offscreen → servicio. */
async function wiredToOffscreen(corruptModel: boolean) {
  const { catalog, serve } = testCatalog();
  const files = memoryFileStore();
  const store = new VoiceStore({ files, catalog, fetch: serve() });
  const voiceId = 'piper:es_ES-test-medium';
  await store.install(voiceId);
  if (corruptModel)
    files.files.set('es_ES-test-medium.onnx', new TextEncoder().encode('roto').buffer);

  const output = new FakeAudioOutput();
  const svc = new NeuralSpeechService({
    store,
    createRuntime: async () => new FakeNeuralRuntime(),
    output,
  });
  const serveJobs = createJobServer({ tts: (payload, { signal }) => svc.handle(payload, signal) });
  const runJob: RunTtsJob = (payload: TtsPayload, onChunk, signal) =>
    runOffscreenJob(
      { kind: 'tts', id: `tts-${Math.random()}`, payload },
      {
        ...(signal ? { signal } : {}),
        connect: (name) => {
          const [client, offscreen] = portPair(name);
          serveJobs(offscreen);
          return client;
        },
        onChunk: (raw) => onChunk(TtsChunkSchema.parse(raw)),
      },
    );
  return { ...neural(runJob), output, voiceId };
}

describe('Reproducción con voz natural (de punta a punta, con dobles en los bordes)', () => {
  it('modelo bien: suena en el offscreen y no en la voz del sistema', async () => {
    const { speech, system, output, voiceId } = await wiredToOffscreen(false);

    const done = speech.speak(request({ voiceId }), new AbortController().signal);
    await vi.waitFor(() => expect(output.played).toHaveLength(1));
    output.finish();
    await done;

    expect(system.requests).toHaveLength(0);
  });

  it('modelo corrupto: error claro (dañada) y la frase suena con la voz del sistema', async () => {
    const { speech, system, onFallback, voiceId } = await wiredToOffscreen(true);

    void speech.speak(request({ voiceId }), new AbortController().signal);
    await vi.waitFor(() => expect(system.requests).toHaveLength(1));

    expect(onFallback).toHaveBeenCalledWith(
      expect.objectContaining({
        voiceId,
        reason: 'corrupt',
        message: expect.stringContaining('SHA-256'),
      }),
    );
    expect(system.requests[0]?.voiceId).not.toBe(voiceId);
    // A partir de aquí la voz dañada ya no se intenta.
    expect(speech.resolveVoiceId('es-ES', voiceId)).not.toBe(voiceId);
    speech.retryFailedVoices();
    expect(speech.resolveVoiceId('es-ES', voiceId)).toBe(voiceId);
  });
});
