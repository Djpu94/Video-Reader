import { IDBKeyRange, indexedDB } from 'fake-indexeddb';
import type { TranslationAvailability } from '@/lib/contracts';
import type { JobMessage, PortLike } from '@/lib/offscreen/jobs';
import { VideoReaderDB } from '@/lib/translation/db';
import type { PreparableProvider } from '@/lib/translation/service';

let n = 0;
/** Base de datos nueva (IndexedDB simulada) para cada test. */
export const freshDb = () =>
  new VideoReaderDB(`test-${Date.now()}-${n++}`, { indexedDB, IDBKeyRange });

/** Proveedor de prueba: "[es] texto", con disponibilidad y fallos configurables. */
export class StubProvider implements PreparableProvider {
  calls: string[][] = [];
  prepared = 0;
  failWhen: (text: string) => boolean = () => false;
  constructor(
    readonly id: string,
    public avail: TranslationAvailability = 'ready',
  ) {}
  async availability() {
    return this.avail;
  }
  async prepare(_f: string, _t: string, opts: { onProgress?: (p: number) => void } = {}) {
    this.prepared++;
    opts.onProgress?.(0.5);
    opts.onProgress?.(1);
    this.avail = 'ready';
  }
  async translate(texts: string[], _from: string, to: string) {
    this.calls.push(texts);
    if (texts.some(this.failWhen)) throw new Error(`fallo en ${this.id}`);
    return texts.map((t) => `[${to}] ${t}`);
  }
}

type Cb<T> = (v: T) => void;
class Event<T> {
  readonly cbs = new Set<Cb<T>>();
  addListener(cb: Cb<T>) {
    this.cbs.add(cb);
  }
  removeListener(cb: Cb<T>) {
    this.cbs.delete(cb);
  }
  emit(v: T) {
    for (const cb of [...this.cbs]) cb(v);
  }
}

/** Par de puertos conectados en memoria (como chrome.runtime.connect). */
export function portPair(
  name: string,
): [PortLike & { closed: boolean }, PortLike & { closed: boolean }] {
  const make = () => {
    const onMessage = new Event<unknown>();
    const onDisconnect = new Event<undefined>();
    return { name, onMessage, onDisconnect, closed: false } as {
      name: string;
      onMessage: Event<unknown>;
      onDisconnect: Event<undefined>;
      closed: boolean;
      postMessage(m: unknown): void;
      disconnect(): void;
    };
  };
  const a = make();
  const b = make();
  const link = (from: typeof a, to: typeof a) => {
    from.postMessage = (m) => {
      if (from.closed) throw new Error('puerto cerrado');
      const copy = structuredClone(m);
      queueMicrotask(() => !to.closed && to.onMessage.emit(copy));
    };
    // Como en Chrome: lo enviado antes de desconectar llega antes que la desconexión.
    from.disconnect = () => {
      if (from.closed) return;
      from.closed = true;
      queueMicrotask(() => {
        if (to.closed) return;
        to.closed = true;
        to.onDisconnect.emit(undefined);
      });
    };
  };
  link(a, b);
  link(b, a);
  return [a, b];
}

export type { JobMessage };
