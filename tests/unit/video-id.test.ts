import { describe, expect, it, vi } from 'vitest';
import { extractVideoId, watchVideoId } from '@/lib/youtube/video-id';

const ID = 'dQw4w9WgXcQ';

describe('extractVideoId', () => {
  it.each([
    [`https://www.youtube.com/watch?v=${ID}`, ID],
    [`https://m.youtube.com/watch?v=${ID}&t=10s`, ID],
    [`https://www.youtube.com/shorts/${ID}`, ID],
    [`https://www.youtube.com/live/${ID}?si=x`, ID],
    [`https://www.youtube.com/embed/${ID}`, ID],
    [`https://youtu.be/${ID}`, ID],
    ['https://www.youtube.com/', null],
    ['https://www.youtube.com/watch?v=corto', null],
    [`https://example.com/watch?v=${ID}`, null],
    ['no es una url', null],
  ])('%s → %s', (url, expected) => {
    expect(extractVideoId(url)).toBe(expected);
  });
});

describe('watchVideoId', () => {
  it('detecta el vídeo inicial y la navegación SPA (yt-navigate-finish)', () => {
    history.replaceState(null, '', '/');
    const cb = vi.fn();
    const stop = watchVideoId(window, cb);
    expect(cb).toHaveBeenLastCalledWith(null, expect.any(String));

    history.pushState(null, '', `/watch?v=${ID}`);
    document.dispatchEvent(new Event('yt-navigate-finish'));
    expect(cb).toHaveBeenLastCalledWith(ID, expect.stringContaining(ID));

    // Mismo vídeo: no se repite.
    document.dispatchEvent(new Event('yt-navigate-finish'));
    expect(cb).toHaveBeenCalledTimes(2);

    history.pushState(null, '', '/shorts/abcdefghijk');
    document.dispatchEvent(new Event('yt-navigate-finish'));
    expect(cb).toHaveBeenLastCalledWith('abcdefghijk', expect.any(String));

    stop();
    history.pushState(null, '', `/watch?v=${ID}`);
    document.dispatchEvent(new Event('yt-navigate-finish'));
    expect(cb).toHaveBeenCalledTimes(3);
  });
});
