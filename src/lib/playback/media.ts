/** Lo que el planificador usa del <video> (testeable con un objeto falso). */
export interface MediaLike {
  currentTime: number;
  readonly paused: boolean;
  readonly seeking: boolean;
  readonly ended: boolean;
  playbackRate: number;
  volume: number;
  muted: boolean;
  play(): Promise<void> | void;
  pause(): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

/** Señal de anuncio: `#movie_player.ad-showing`. */
export interface AdSignal {
  isShowing(): boolean;
  /** Avisa cuando cambia; devuelve la función para dejar de escuchar. */
  subscribe(cb: (showing: boolean) => void): () => void;
}

export function playerAdSignal(doc: Document = document): AdSignal {
  const player = () => doc.querySelector('#movie_player');
  return {
    isShowing: () => player()?.classList.contains('ad-showing') ?? false,
    subscribe(cb) {
      const target = player();
      if (!target) return () => {};
      let last = target.classList.contains('ad-showing');
      const observer = new MutationObserver(() => {
        const now = target.classList.contains('ad-showing');
        if (now !== last) {
          last = now;
          cb(now);
        }
      });
      observer.observe(target, { attributes: true, attributeFilter: ['class'] });
      return () => observer.disconnect();
    },
  };
}

export interface FrameScheduler {
  requestFrame(cb: () => void): number;
  cancelFrame(id: number): void;
}

/**
 * Fotogramas para el planificador. Con la pestaña oculta requestAnimationFrame no avanza: si
 * `useTimers()` (modo solo audio), se usa un temporizador de `intervalMs` para seguir a tiempo.
 */
export function createFrameScheduler(
  doc: Pick<Document, 'hidden'>,
  useTimers: () => boolean,
  intervalMs = 100,
): FrameScheduler {
  const cancels = new Map<number, () => void>();
  let lastId = 0;
  return {
    requestFrame(cb) {
      lastId += 1;
      const id = lastId;
      const run = () => {
        cancels.delete(id);
        cb();
      };
      if (doc.hidden && useTimers()) {
        const timer = setTimeout(run, intervalMs);
        cancels.set(id, () => clearTimeout(timer));
      } else {
        const frame = requestAnimationFrame(run);
        cancels.set(id, () => cancelAnimationFrame(frame));
      }
      return id;
    },
    cancelFrame(id) {
      cancels.get(id)?.();
      cancels.delete(id);
    },
  };
}
