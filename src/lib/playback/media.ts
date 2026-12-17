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
