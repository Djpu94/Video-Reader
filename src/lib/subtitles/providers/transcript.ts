import { z } from 'zod';
import type { Cue, CueSource, SubtitleProvider, Track } from '../../contracts';
import type { YtWindow } from '../../youtube/player';
import { normalizeText } from '../json3';
import { textOf } from '../tracks';
import { EmptySubtitlesError, finishCues, playerTracks } from './track-loading';

/*
 * Proveedor 2: el panel "Mostrar transcripción" de YouTube. Llama a la API interna
 * /youtubei/v1/get_transcript con el contexto de `ytcfg` de la página (misma sesión y cookies).
 */

const TextSchema = z.looseObject({
  simpleText: z.string().optional(),
  runs: z.array(z.looseObject({ text: z.string() })).optional(),
});
const SegmentSchema = z.looseObject({
  startMs: z.coerce.number(),
  endMs: z.coerce.number(),
  snippet: TextSchema.optional(),
});
const MenuItemSchema = z.looseObject({
  title: z.string(),
  selected: z.boolean().optional(),
  continuation: z
    .looseObject({
      reloadContinuationData: z.looseObject({ continuation: z.string() }).optional(),
    })
    .optional(),
});

export interface TranscriptLanguage {
  title: string;
  selected: boolean;
  params: string | undefined;
}

export interface ParsedTranscript {
  segments: { startMs: number; endMs: number; text: string }[];
  languages: TranscriptLanguage[];
}

export function parseTranscriptResponse(json: unknown): ParsedTranscript {
  const segments = collectByKey(json, 'transcriptSegmentRenderer')
    .map((s) => SegmentSchema.safeParse(s))
    .flatMap((r) => (r.success ? [r.data] : []))
    .map((s) => ({
      startMs: Math.max(0, Math.round(s.startMs)),
      endMs: Math.max(0, Math.round(s.endMs)),
      text: normalizeText(textOf(s.snippet)),
    }))
    .filter((s) => s.text && s.endMs >= s.startMs);

  const languages = collectByKey(json, 'subMenuItems')
    .flatMap((items) => (Array.isArray(items) ? items : []))
    .map((i) => MenuItemSchema.safeParse(i))
    .flatMap((r) => (r.success ? [r.data] : []))
    .map((i) => ({
      title: i.title,
      selected: i.selected ?? false,
      params: i.continuation?.reloadContinuationData?.continuation,
    }));
  return { segments, languages };
}

/** params mínimos (protobuf { 1: videoId } en base64) cuando la página no trae los suyos. */
export function buildTranscriptParams(videoId: string): string {
  const bytes = [0x0a, videoId.length, ...[...videoId].map((c) => c.charCodeAt(0))];
  return btoa(String.fromCharCode(...bytes));
}

/** Busca `getTranscriptEndpoint.params` en los datos de la página del vídeo actual. */
export function findTranscriptParams(videoId: string, sources: unknown[]): string | undefined {
  for (const pageData of sources) {
    if (!pageData) continue;
    const ids = collectByKey(pageData, 'currentVideoEndpoint', 3)
      .flatMap((e) => collectByKey(e, 'videoId', 1))
      .filter((v) => typeof v === 'string');
    if (ids.length && !ids.includes(videoId)) continue; // datos de otro vídeo (navegación SPA)
    for (const endpoint of collectByKey(pageData, 'getTranscriptEndpoint', 5)) {
      const params = (endpoint as { params?: unknown } | null)?.params;
      if (typeof params === 'string' && params) return params;
    }
  }
  return undefined;
}

function ytcfgValue(win: YtWindow, key: string): unknown {
  try {
    return win.ytcfg?.get?.(key) ?? win.ytcfg?.data_?.[key];
  } catch {
    return undefined;
  }
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

function pickLanguage(
  languages: TranscriptLanguage[],
  track: Track,
): TranscriptLanguage | undefined {
  const label = norm(track.label);
  return (
    languages.find((l) => norm(l.title) === label) ??
    languages.find((l) => norm(l.title).startsWith(label) || label.startsWith(norm(l.title)))
  );
}

export interface TranscriptProviderOptions {
  win?: Window & YtWindow;
  doc?: Document;
}

export function createTranscriptProvider(opts: TranscriptProviderOptions = {}): SubtitleProvider {
  const win = opts.win ?? (window as Window & YtWindow);
  const doc = opts.doc ?? document;

  const request = async (params: string, signal?: AbortSignal): Promise<unknown> => {
    const key = ytcfgValue(win, 'INNERTUBE_API_KEY');
    const context = ytcfgValue(win, 'INNERTUBE_CONTEXT');
    const clientName = ytcfgValue(win, 'INNERTUBE_CONTEXT_CLIENT_NAME');
    const clientVersion = ytcfgValue(win, 'INNERTUBE_CLIENT_VERSION');
    const visitor = ytcfgValue(win, 'VISITOR_DATA');
    const url = `/youtubei/v1/get_transcript?prettyPrint=false${
      typeof key === 'string' ? `&key=${encodeURIComponent(key)}` : ''
    }`;
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (clientName !== undefined) headers['x-youtube-client-name'] = String(clientName);
    if (clientVersion !== undefined) headers['x-youtube-client-version'] = String(clientVersion);
    if (typeof visitor === 'string') headers['x-goog-visitor-id'] = visitor;
    const response = await win.fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({ context, params }),
      ...(signal ? { signal } : {}),
    });
    if (!response.ok) throw new Error(`get_transcript respondió ${response.status}`);
    return response.json();
  };

  return {
    id: 'transcript',
    priority: 20,
    async isAvailable() {
      return ytcfgValue(win, 'INNERTUBE_CONTEXT') !== undefined;
    },
    listTracks: (videoId) => playerTracks(videoId),
    async load(videoId, track, signal): Promise<CueSource> {
      if (track.translatedFrom) throw new Error('La transcripción no trae traducciones');
      const flexy = doc.querySelector('ytd-watch-flexy') as
        | (Element & { data?: unknown; __data?: { data?: unknown } })
        | null;
      const params =
        findTranscriptParams(videoId, [flexy?.data, flexy?.__data?.data, win.ytInitialData]) ??
        buildTranscriptParams(videoId);

      let parsed = parseTranscriptResponse(await request(params, signal));
      const wanted = pickLanguage(parsed.languages, track);
      if (wanted && !wanted.selected && wanted.params) {
        parsed = parseTranscriptResponse(await request(wanted.params, signal));
      } else if (!wanted && parsed.languages.length > 1) {
        throw new Error(`La transcripción no ofrece la pista "${track.label}"`);
      }
      if (!parsed.segments.length) throw new EmptySubtitlesError('Transcripción vacía');

      const cues: Cue[] = parsed.segments.map((s, i) => ({
        id: `t${i}`,
        ...s,
        lang: track.lang,
        source: track.kind === 'auto' ? 'auto' : 'manual',
      }));
      return { mode: 'complete', cues: finishCues(cues, track) };
    },
  };
}

/** Recorre `root` (sin ciclos) y devuelve todos los valores de la propiedad `key`. */
function collectByKey(root: unknown, key: string, limit = 10_000): unknown[] {
  const out: unknown[] = [];
  const stack: unknown[] = [root];
  const seen = new Set<object>();
  let visited = 0;
  while (stack.length && visited++ < 200_000) {
    const node = stack.pop();
    if (typeof node !== 'object' || node === null || seen.has(node)) continue;
    seen.add(node);
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
      continue;
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === key) {
        out.push(v);
        if (out.length >= limit) return out;
      } else stack.push(v);
    }
  }
  return out;
}
