export class TimeoutError extends Error {
  constructor(message = 'Tiempo agotado') {
    super(message);
    this.name = 'TimeoutError';
  }
}

export function abortError(): DOMException {
  return new DOMException('Operación cancelada', 'AbortError');
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/**
 * Rechaza con TimeoutError si `promise` no termina en `ms`, o con AbortError si se aborta
 * `signal`. No cancela la promesa original: quien la creó debe escuchar su propia señal.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const onAbort = () => finish(() => reject(abortError()));
    const timer = setTimeout(() => finish(() => reject(new TimeoutError())), ms);
    const finish = (fn: () => void) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      fn();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => finish(() => resolve(value)),
      (error: unknown) => finish(() => reject(error)),
    );
  });
}

export interface PollOptions {
  timeoutMs: number;
  intervalMs?: number;
  signal?: AbortSignal | undefined;
}

/** Sondea `probe` hasta que devuelva algo distinto de undefined/null. */
export function pollUntil<T>(probe: () => T | undefined | null, opts: PollOptions): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const deadline = Date.now() + opts.timeoutMs;
    const tick = () => {
      if (opts.signal?.aborted) return reject(abortError());
      let value: T | undefined | null;
      try {
        value = probe();
      } catch {
        value = undefined;
      }
      if (value !== undefined && value !== null) return resolve(value);
      if (Date.now() >= deadline) return reject(new TimeoutError());
      setTimeout(tick, opts.intervalMs ?? 200);
    };
    tick();
  });
}
