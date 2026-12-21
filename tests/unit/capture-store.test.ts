import { describe, expect, it, vi } from 'vitest';
import type { Track } from '@/lib/contracts';
import { describeTimedText, isTimedTextUrl, TimedTextCapture } from '@/lib/subtitles/capture-store';
import { matchesTrack } from '@/lib/subtitles/providers/capture';

const URL_AUTO =
  'https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&caps=asr&kind=asr&lang=en&pot=TOKEN&fmt=json3';
const AUTO: Track = {
  id: 'a.en',
  lang: 'en',
  label: 'English (auto-generated)',
  kind: 'auto',
  isTranslatable: true,
};

describe('captura de timedtext', () => {
  it('reconoce y describe las URLs de timedtext', () => {
    expect(isTimedTextUrl(URL_AUTO)).toBe(true);
    expect(isTimedTextUrl('/api/timedtext?v=x')).toBe(true);
    expect(isTimedTextUrl('https://www.youtube.com/youtubei/v1/player')).toBe(false);
    expect(describeTimedText(URL_AUTO, 200, '{}')).toMatchObject({
      videoId: 'dQw4w9WgXcQ',
      lang: 'en',
      kind: 'asr',
      tlang: null,
      fmt: 'json3',
    });
  });

  it('empareja la pista correcta e ignora traducciones automáticas y otros vídeos', () => {
    const item = describeTimedText(URL_AUTO, 200, '');
    expect(matchesTrack(item, 'dQw4w9WgXcQ', AUTO)).toBe(true);
    expect(matchesTrack(item, 'dQw4w9WgXcQ', { ...AUTO, kind: 'manual' })).toBe(false);
    expect(matchesTrack(item, 'jNQXAC9IVRw', AUTO)).toBe(false);
    const translated = describeTimedText(`${URL_AUTO}&tlang=es`, 200, '');
    expect(matchesTrack(translated, 'dQw4w9WgXcQ', AUTO)).toBe(false);
    // La pista traducida por YouTube solo acepta la captura con ese tlang.
    const toSpanish: Track = { ...AUTO, id: 'a.en>es', lang: 'es', translatedFrom: 'en' };
    expect(matchesTrack(translated, 'dQw4w9WgXcQ', toSpanish)).toBe(true);
    expect(matchesTrack(item, 'dQw4w9WgXcQ', toSpanish)).toBe(false);
    const toHebrew: Track = { ...toSpanish, lang: 'he' };
    const iw = describeTimedText(`${URL_AUTO}&tlang=iw`, 200, '');
    expect(matchesTrack(iw, 'dQw4w9WgXcQ', toHebrew)).toBe(true);
  });

  it('waitFor resuelve con lo ya capturado o con la próxima captura, y expira', async () => {
    const capture = new TimedTextCapture();
    const match = (i: { lang: string | null }) => i.lang === 'en';
    const pending = capture.waitFor(match, 1_000);
    capture.record(URL_AUTO, 200, 'body');
    expect((await pending).body).toBe('body');
    expect((await capture.waitFor(match, 10)).body).toBe('body');
    await expect(capture.waitFor((i) => i.lang === 'fr', 10)).rejects.toThrow(/a tiempo/);
    const ac = new AbortController();
    const aborted = capture.waitFor((i) => i.lang === 'fr', 1_000, ac.signal);
    ac.abort();
    await expect(aborted).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('parchea fetch: la página recibe su respuesta y nosotros una copia', async () => {
    const body = '{"events":[]}';
    const originalFetch = vi.fn(async () => new Response(body, { status: 200 }));
    const win = {
      fetch: originalFetch,
      XMLHttpRequest: class {
        open() {}
        send() {}
      },
    } as unknown as Window & typeof globalThis;
    const capture = new TimedTextCapture();
    const uninstall = capture.install(win);
    expect(capture.installed).toBe(true);

    const res = await win.fetch(URL_AUTO);
    expect(await res.text()).toBe(body); // la página no nota nada
    await win.fetch('https://www.youtube.com/youtubei/v1/next');
    await vi.waitFor(() => expect(capture.list()).toHaveLength(1));
    expect(capture.list()[0]).toMatchObject({ lang: 'en', kind: 'asr', body });

    uninstall();
    expect(win.fetch).toBe(originalFetch);
  });

  it('parchea XMLHttpRequest (el reproductor usa XHR para timedtext)', () => {
    class FakeXhr extends EventTarget {
      responseType: XMLHttpRequestResponseType = '';
      responseText = '';
      responseURL = '';
      status = 0;
      sent = false;
      open(_method: string, _url: string) {}
      send() {
        this.sent = true;
      }
    }
    const win = { fetch: async () => new Response(''), XMLHttpRequest: FakeXhr };
    const originalSend = FakeXhr.prototype.send;
    const capture = new TimedTextCapture();
    const uninstall = capture.install(win as unknown as Window & typeof globalThis);

    const xhr = new FakeXhr();
    xhr.open('GET', URL_AUTO);
    xhr.send();
    expect(xhr.sent).toBe(true); // el envío original sigue ocurriendo
    xhr.status = 200;
    xhr.responseText = '{"events":[]}';
    xhr.dispatchEvent(new Event('load'));
    expect(capture.list()[0]).toMatchObject({ lang: 'en', kind: 'asr', body: '{"events":[]}' });

    const other = new FakeXhr();
    other.open('GET', 'https://www.youtube.com/youtubei/v1/log_event');
    other.send();
    other.dispatchEvent(new Event('load'));
    expect(capture.list()).toHaveLength(1);
    uninstall();
    expect(FakeXhr.prototype.send).toBe(originalSend);
  });
});
