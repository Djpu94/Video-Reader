import { abortError, TimeoutError } from '../util/async';

/*
 * Captura de las respuestas de `timedtext` que pide el propio reproductor (ya llevan su token
 * `pot`; una petición nuestra sin él devuelve un cuerpo vacío). Se parchean fetch y XHR en el
 * MAIN world en document_start, antes de que cargue el reproductor.
 * Decisión: nunca se hace una petición propia a timedtext; solo se leen copias de las respuestas.
 */

export interface CapturedTimedText {
  url: string;
  videoId: string | null;
  lang: string | null;
  /** "asr" en pistas automáticas. */
  kind: string | null;
  /** Idioma de traducción automática, si el reproductor la pidió. */
  tlang: string | null;
  fmt: string | null;
  status: number;
  body: string;
  at: number;
}

export type CaptureMatcher = (captured: CapturedTimedText) => boolean;

const MAX_ITEMS = 40;

export function isTimedTextUrl(url: string): boolean {
  return /\/api\/timedtext\b/.test(url);
}

export function describeTimedText(url: string, status: number, body: string): CapturedTimedText {
  const u = new URL(url, 'https://www.youtube.com');
  const p = (k: string) => u.searchParams.get(k);
  return {
    url: u.href,
    videoId: p('v'),
    lang: p('lang'),
    kind: p('kind'),
    tlang: p('tlang'),
    fmt: p('fmt'),
    status,
    body,
    at: Date.now(),
  };
}

interface Waiter {
  match: CaptureMatcher;
  resolve(captured: CapturedTimedText): void;
}

export class TimedTextCapture {
  readonly #items: CapturedTimedText[] = [];
  readonly #waiters = new Set<Waiter>();
  #installed = false;

  get installed(): boolean {
    return this.#installed;
  }

  /** Lo último capturado primero. */
  list(): CapturedTimedText[] {
    return [...this.#items].reverse();
  }

  record(url: string, status: number, body: string): void {
    const captured = describeTimedText(url, status, body);
    this.#items.push(captured);
    if (this.#items.length > MAX_ITEMS) this.#items.shift();
    for (const w of [...this.#waiters]) {
      if (w.match(captured)) {
        this.#waiters.delete(w);
        w.resolve(captured);
      }
    }
  }

  find(match: CaptureMatcher): CapturedTimedText | undefined {
    return this.list().find(match);
  }

  /** La captura más reciente que cumpla `match`, o espera la próxima. */
  waitFor(
    match: CaptureMatcher,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<CapturedTimedText> {
    const existing = this.find(match);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(abortError());
      const cleanup = () => {
        clearTimeout(timer);
        this.#waiters.delete(waiter);
        signal?.removeEventListener('abort', onAbort);
      };
      const waiter: Waiter = {
        match,
        resolve: (captured) => {
          cleanup();
          resolve(captured);
        },
      };
      const onAbort = () => {
        cleanup();
        reject(abortError());
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new TimeoutError('El reproductor no pidió los subtítulos a tiempo'));
      }, timeoutMs);
      signal?.addEventListener('abort', onAbort, { once: true });
      this.#waiters.add(waiter);
    });
  }

  /** Parchea fetch y XMLHttpRequest de `win`. Devuelve la función para deshacerlo. */
  install(win: Window & typeof globalThis = window): () => void {
    if (this.#installed) return () => {};
    this.#installed = true;
    const record = this.record.bind(this);

    const originalFetch = win.fetch;
    const patchedFetch: typeof fetch = function (this: unknown, input, init) {
      const promise = originalFetch.call(this ?? win, input, init);
      const url = requestUrl(input);
      if (isTimedTextUrl(url)) {
        promise
          .then(async (response) =>
            record(response.url || url, response.status, await response.clone().text()),
          )
          .catch(() => {}); // el error de red lo verá el reproductor, no nosotros
      }
      return promise;
    };
    win.fetch = patchedFetch;

    const proto = win.XMLHttpRequest.prototype;
    const originalOpen = proto.open;
    const originalSend = proto.send;
    const urls = new WeakMap<XMLHttpRequest, string>();
    proto.open = function (this: XMLHttpRequest, ...args: unknown[]) {
      const url = args[1];
      urls.set(this, url instanceof URL ? url.href : String(url));
      return (originalOpen as (...a: unknown[]) => void).apply(this, args);
    } as typeof proto.open;
    proto.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
      const url = urls.get(this);
      if (url && isTimedTextUrl(url)) {
        this.addEventListener('load', () => {
          const text = xhrText(this);
          if (text !== undefined) record(this.responseURL || url, this.status, text);
        });
      }
      return originalSend.call(this, body);
    };

    return () => {
      if (win.fetch === patchedFetch) win.fetch = originalFetch;
      proto.open = originalOpen;
      proto.send = originalSend;
      this.#installed = false;
    };
  }
}

function xhrText(xhr: XMLHttpRequest): string | undefined {
  try {
    switch (xhr.responseType) {
      case '':
      case 'text':
        return xhr.responseText;
      case 'json':
        return xhr.response === null ? '' : JSON.stringify(xhr.response);
      case 'arraybuffer':
        return new TextDecoder().decode(xhr.response as ArrayBuffer);
      default:
        return undefined; // blob/document: el reproductor no los usa para timedtext
    }
  } catch {
    return undefined;
  }
}

/** URL de cualquier argumento válido de fetch(). */
function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}
