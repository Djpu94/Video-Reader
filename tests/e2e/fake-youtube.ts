import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { BrowserContext } from '@playwright/test';

/*
 * YouTube simulado para los E2E: una página que imita lo que usan los proveedores
 * (#movie_player con getPlayerResponse/getOption/setOption, botón CC, ventana de subtítulos,
 * ytcfg) y rutas que sirven json3 y get_transcript desde tests/fixtures.
 */

const FIXTURES = path.resolve(import.meta.dirname, '../fixtures');
const fixture = (name: string) => readFileSync(path.join(FIXTURES, name), 'utf8');

export const VIDEO_ID = 'dQw4w9WgXcQ';

export interface CaptionTrackFixture {
  languageCode: string;
  kind?: 'asr';
  name: string;
}

export interface FakeYouTubeOptions {
  /** Pistas del reproductor; [] = vídeo sin subtítulos. */
  tracks: CaptionTrackFixture[];
  /** false: timedtext responde vacío (como sin token) y el proveedor 1 falla. */
  timedtext?: boolean;
  /** false: get_transcript responde 400 y el proveedor 2 falla. */
  transcript?: boolean;
  /** Líneas que el reproductor pinta en pantalla, una cada 250 ms, con CC activado. */
  screenLines?: string[];
  /** El <video> reproduce un WAV silencioso de 30 s (el tiempo avanza de verdad). */
  playableMedia?: boolean;
  /** Subtítulos manuales generados: N frases de 2 s (en vez del fixture de 4). */
  generatedCues?: number;
  /** Canal del vídeo en videoDetails (perfiles por canal, prompt 8). */
  channel?: { channelId: string; author: string };
}

/** json3 con `count` frases "Frase número i" de 2 s cada una. */
function generatedJson3(count: number): string {
  const events = Array.from({ length: count }, (_, i) => ({
    tStartMs: i * 2_000,
    dDurationMs: 1_800,
    segs: [{ utf8: `Frase número ${i + 1} de la transcripción larga` }],
  }));
  return JSON.stringify({ wireMagic: 'pb3', events });
}

/** WAV PCM 8 bits mono de silencio. */
export function silentWav(seconds: number, sampleRate = 8_000): Buffer {
  const samples = seconds * sampleRate;
  const buf = Buffer.alloc(44 + samples, 128);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate, 28);
  buf.writeUInt16LE(1, 32);
  buf.writeUInt16LE(8, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples, 40);
  return buf;
}

function playerHtml(opts: FakeYouTubeOptions): string {
  const playerResponse = {
    videoDetails: {
      videoId: VIDEO_ID,
      title: 'Fixture',
      ...(opts.channel ? { channelId: opts.channel.channelId, author: opts.channel.author } : {}),
    },
    ...(opts.tracks.length
      ? {
          captions: {
            playerCaptionsTracklistRenderer: {
              captionTracks: opts.tracks.map((t) => ({
                baseUrl: `/api/timedtext?v=${VIDEO_ID}&lang=${t.languageCode}`,
                name: { simpleText: t.name },
                vssId: `${t.kind === 'asr' ? 'a' : ''}.${t.languageCode}`,
                languageCode: t.languageCode,
                ...(t.kind ? { kind: t.kind } : {}),
                isTranslatable: true,
              })),
            },
          },
        }
      : {}),
  };
  const lines = opts.screenLines ?? ['Hello there', 'how are you', 'fine thanks', 'and you'];
  return `<!doctype html>
<html><head><title>Fake YouTube</title></head>
<body>
<div id="movie_player">
  <video${opts.playableMedia ? ' src="/fake-media.wav" preload="auto"' : ''}></video>
  <div class="ytp-caption-window-container"></div>
  <button class="ytp-subtitles-button" aria-pressed="false">CC</button>
</div>
<script>
  const PR = ${JSON.stringify(playerResponse)};
  const LINES = ${JSON.stringify(lines)};
  window.ytInitialPlayerResponse = PR;
  window.ytcfg = {
    data_: {
      INNERTUBE_API_KEY: 'FAKE_KEY',
      INNERTUBE_CONTEXT: { client: { clientName: 'WEB', clientVersion: '2.0' } },
      INNERTUBE_CONTEXT_CLIENT_NAME: 1,
      INNERTUBE_CLIENT_VERSION: '2.0',
    },
    get(k) { return this.data_[k]; },
  };
  const player = document.getElementById('movie_player');
  const button = player.querySelector('.ytp-subtitles-button');
  const captionWindow = player.querySelector('.ytp-caption-window-container');
  const t0 = performance.now();
  let track = null;
  let timer = null;
  player.getPlayerResponse = () => PR;
  player.getCurrentTime = () => (performance.now() - t0) / 1000;
  player.getOption = (m, o) => (m === 'captions' && o === 'track' ? track : undefined);
  player.setOption = (m, o, v) => {
    if (m === 'captions' && o === 'track') { track = v; requestTrack(); }
  };
  function requestTrack() {
    if (!track) return;
    const kind = track.kind === 'asr' ? '&kind=asr' : '';
    const tlang = track.translationLanguage ? '&tlang=' + track.translationLanguage.languageCode : '';
    const xhr = new XMLHttpRequest();
    xhr.open('GET', '/api/timedtext?v=' + PR.videoDetails.videoId + '&lang=' + track.languageCode + kind + tlang + '&fmt=json3&pot=FAKE_TOKEN');
    xhr.send();
  }
  button.addEventListener('click', () => {
    const on = button.getAttribute('aria-pressed') !== 'true';
    button.setAttribute('aria-pressed', String(on));
    if (on) {
      const first = PR.captions?.playerCaptionsTracklistRenderer.captionTracks[0];
      if (!track && first) track = { languageCode: first.languageCode, kind: first.kind };
      requestTrack();
      let i = 0;
      timer = setInterval(() => {
        captionWindow.innerHTML = '<div class="caption-window"><span class="caption-visual-line"><span class="ytp-caption-segment">' + LINES[i++ % LINES.length] + '</span></span></div>';
      }, 250);
    } else {
      clearInterval(timer);
      captionWindow.innerHTML = '';
    }
  });
</script>
</body></html>`;
}

/** Sustituye youtube.com por la página simulada (sin red, determinista). */
export async function mockYouTube(context: BrowserContext, opts: FakeYouTubeOptions) {
  const hits = { timedtext: 0, transcript: 0 };
  await context.route('https://www.youtube.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: playerHtml(opts) }),
  );
  // Las rutas registradas después tienen prioridad.
  // Con Range (206) como un servidor real: sin él, el <video> no admite saltos (seekable vacío).
  const media = silentWav(30);
  await context.route('https://www.youtube.com/fake-media.wav', (route) => {
    const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range ?? '');
    if (!range) {
      return route.fulfill({
        contentType: 'audio/wav',
        body: media,
        headers: { 'accept-ranges': 'bytes' },
      });
    }
    const start = Number(range[1]);
    const end = range[2] ? Number(range[2]) : media.length - 1;
    return route.fulfill({
      status: 206,
      contentType: 'audio/wav',
      body: media.subarray(start, end + 1),
      headers: {
        'accept-ranges': 'bytes',
        'content-range': `bytes ${start}-${end}/${media.length}`,
      },
    });
  });
  await context.route('https://www.youtube.com/api/timedtext**', (route) => {
    hits.timedtext++;
    const url = new URL(route.request().url());
    const auto = url.searchParams.get('kind') === 'asr';
    // Traducción automática de YouTube (tlang): el mismo texto con el idioma delante.
    const tlang = url.searchParams.get('tlang');
    const translate = (json: string) =>
      tlang ? json.replace(/"utf8":\s*"(?!\\n)/g, (m) => `${m}[${tlang}] `) : json;
    const body =
      opts.timedtext === false || url.searchParams.get('lang') !== 'en'
        ? '' // lo que devuelve YouTube sin token válido
        : translate(manualOrAuto(auto));
    return route.fulfill({ status: 200, contentType: 'application/json', body });
  });
  await context.route('https://www.youtube.com/youtubei/v1/get_transcript**', (route) => {
    hits.transcript++;
    return opts.transcript === false
      ? route.fulfill({ status: 400, contentType: 'application/json', body: '{"error":{}}' })
      : route.fulfill({
          contentType: 'application/json',
          body: fixture('transcript-response.json'),
        });
  });
  return hits;

  function manualOrAuto(auto: boolean): string {
    if (opts.generatedCues && !auto) return generatedJson3(opts.generatedCues);
    return fixture(auto ? 'json3/auto-en.json' : 'json3/manual-en.json');
  }
}
