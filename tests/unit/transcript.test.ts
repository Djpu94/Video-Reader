import { describe, expect, it, vi } from 'vitest';
import type { Track } from '@/lib/contracts';
import {
  buildTranscriptParams,
  createTranscriptProvider,
  findTranscriptParams,
  parseTranscriptResponse,
} from '@/lib/subtitles/providers/transcript';
import { fixtureJson } from './fixtures';

const VIDEO = 'dQw4w9WgXcQ';
const EN: Track = { id: '.en', lang: 'en', label: 'English', kind: 'manual', isTranslatable: true };
const AUTO: Track = { ...EN, id: 'a.en', label: 'English (auto-generated)', kind: 'auto' };

describe('get_transcript', () => {
  it('extrae segmentos (sin cabeceras de capítulo) y el menú de idiomas', () => {
    const parsed = parseTranscriptResponse(fixtureJson('transcript-response.json'));
    expect(parsed.segments).toEqual([
      { startMs: 1800, endMs: 4200, text: 'Hello there, how are you?' },
      { startMs: 4300, endMs: 6000, text: "I'm fine, thanks." },
      { startMs: 6200, endMs: 9300, text: "We're no strangers to love" },
    ]);
    expect(parsed.languages).toEqual([
      { title: 'English', selected: true, params: 'PARAMS_EN' },
      { title: 'English (auto-generated)', selected: false, params: 'PARAMS_AUTO' },
    ]);
  });

  it('params: los de la página del vídeo actual o, si no, los mínimos', () => {
    expect(buildTranscriptParams(VIDEO)).toBe('CgtkUXc0dzlXZ1hjUQ==');
    const data = {
      currentVideoEndpoint: { watchEndpoint: { videoId: VIDEO } },
      engagementPanels: [{ x: { getTranscriptEndpoint: { params: 'PAGE' } } }],
    };
    expect(findTranscriptParams(VIDEO, [undefined, data])).toBe('PAGE');
    expect(findTranscriptParams('jNQXAC9IVRw', [data])).toBeUndefined(); // datos de otro vídeo
  });

  it('pide get_transcript con el ytcfg y cambia de idioma si la pista no es la seleccionada', async () => {
    const response = fixtureJson('transcript-response.json');
    const fetch = vi.fn(async () => Response.json(response));
    const ytcfg = {
      data_: {
        INNERTUBE_API_KEY: 'KEY',
        INNERTUBE_CONTEXT: { client: { clientName: 'WEB' } },
        INNERTUBE_CONTEXT_CLIENT_NAME: 1,
        INNERTUBE_CLIENT_VERSION: '2.0',
        VISITOR_DATA: 'VIS',
      },
    };
    const win = { fetch, ytcfg } as unknown as Window;
    const p = createTranscriptProvider({ win, doc: document });
    expect(await p.isAvailable({ videoId: VIDEO })).toBe(true);

    const manual = await p.load(VIDEO, EN);
    expect(manual.mode === 'complete' && manual.cues.map((c) => c.text)).toEqual([
      'Hello there, how are you?',
      "I'm fine, thanks.",
      "We're no strangers to love",
    ]);
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/youtubei/v1/get_transcript?prettyPrint=false&key=KEY');
    expect(JSON.parse(String(init.body))).toEqual({
      context: { client: { clientName: 'WEB' } },
      params: 'CgtkUXc0dzlXZ1hjUQ==',
    });
    expect(init.headers).toMatchObject({
      'x-goog-visitor-id': 'VIS',
      'x-youtube-client-name': '1',
    });

    fetch.mockClear();
    const auto = await p.load(VIDEO, AUTO);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(
      JSON.parse(String((fetch.mock.calls[1] as unknown as [string, RequestInit])[1].body)).params,
    ).toBe('PARAMS_AUTO');
    // Las automáticas se segmentan en frases.
    expect(auto.mode === 'complete' && auto.cues[0]?.id).toBe('s0');
  });

  it('falla si YouTube responde error o la transcripción está vacía', async () => {
    const ytcfg = { data_: { INNERTUBE_CONTEXT: {} } };
    const bad = createTranscriptProvider({
      win: { fetch: async () => new Response('', { status: 400 }), ytcfg } as unknown as Window,
    });
    await expect(bad.load(VIDEO, EN)).rejects.toThrow(/400/);
    const empty = createTranscriptProvider({
      win: { fetch: async () => Response.json({}), ytcfg } as unknown as Window,
    });
    await expect(empty.load(VIDEO, EN)).rejects.toThrow(/vacía/);
  });
});
