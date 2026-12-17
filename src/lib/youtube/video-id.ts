const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const PATH_PREFIXES = ['/shorts/', '/live/', '/embed/', '/v/'];

/** Extrae el videoId de una URL de YouTube (watch, shorts, live, embed, youtu.be). */
export function extractVideoId(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\.|^m\./, '');
  let candidate: string | null | undefined = null;

  if (host === 'youtu.be') {
    candidate = url.pathname.split('/')[1];
  } else if (host === 'youtube.com' || host.endsWith('.youtube.com')) {
    if (url.pathname === '/watch') {
      candidate = url.searchParams.get('v');
    } else {
      const prefix = PATH_PREFIXES.find((p) => url.pathname.startsWith(p));
      if (prefix) candidate = url.pathname.slice(prefix.length).split('/')[0];
    }
  }
  return candidate && VIDEO_ID.test(candidate) ? candidate : null;
}

export interface WatchableWindow {
  location: { href: string };
  document: Pick<Document, 'addEventListener' | 'removeEventListener'>;
  addEventListener(type: 'popstate', listener: () => void): void;
  removeEventListener(type: 'popstate', listener: () => void): void;
}

/**
 * Llama a `cb` con el videoId actual y cada vez que cambia, incluida la navegación SPA de
 * YouTube (evento `yt-navigate-finish`, que se despacha en document y es visible desde el
 * isolated world). `popstate` cubre atrás/adelante si YouTube no lo emitiera.
 */
export function watchVideoId(
  win: WatchableWindow,
  cb: (videoId: string | null, url: string) => void,
): () => void {
  let current: string | null | undefined;
  const check = () => {
    const url = win.location.href;
    const id = extractVideoId(url);
    if (id === current) return;
    current = id;
    cb(id, url);
  };
  win.document.addEventListener('yt-navigate-finish', check);
  win.addEventListener('popstate', check);
  check();
  return () => {
    win.document.removeEventListener('yt-navigate-finish', check);
    win.removeEventListener('popstate', check);
  };
}
