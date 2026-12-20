import type { RefObject } from 'preact';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';

/*
 * Lista virtualizada con filas de altura variable (prompt 7: miles de frases).
 * Solo se pintan las filas visibles (más un margen); el resto es relleno arriba y abajo.
 * Las alturas se miden con ResizeObserver y se recuerdan por clave: cambiar de vista o recibir
 * frases nuevas no obliga a volver a medir lo ya visto.
 */

/** Posiciones de cada fila: alturas medidas o estimadas y sus sumas acumuladas. */
export class VirtualLayout {
  readonly #measured = new Map<string, number>();
  readonly #estimate: number;
  #keys: readonly string[] = [];
  /** offsets[i] = altura de las filas 0..i-1; offsets[n] = altura total. */
  #offsets = new Float64Array(1);
  #stale = true;

  constructor(estimatePx: number) {
    this.#estimate = estimatePx;
  }

  get count(): number {
    return this.#keys.length;
  }

  setKeys(keys: readonly string[]): void {
    this.#keys = keys;
    this.#stale = true;
  }

  /** Devuelve si cambió (para volver a pintar). */
  setHeight(key: string, heightPx: number): boolean {
    if (heightPx <= 0 || this.#measured.get(key) === heightPx) return false;
    this.#measured.set(key, heightPx);
    this.#stale = true;
    return true;
  }

  get totalHeight(): number {
    return this.#ensure()[this.count] ?? 0;
  }

  offsetOf(index: number): number {
    const offsets = this.#ensure();
    return offsets[Math.max(0, Math.min(index, this.count))] ?? 0;
  }

  heightOf(index: number): number {
    return this.offsetOf(index + 1) - this.offsetOf(index);
  }

  /** Fila que ocupa la posición `y` (búsqueda binaria). */
  indexAt(y: number): number {
    const offsets = this.#ensure();
    let low = 0;
    let high = Math.max(0, this.count - 1);
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if ((offsets[mid] ?? 0) <= y) low = mid;
      else high = mid - 1;
    }
    return low;
  }

  /** Filas [start, end) que hay que pintar para ver `top..top+height` con `overscan` px de margen. */
  range(top: number, height: number, overscanPx: number): [number, number] {
    if (!this.count) return [0, 0];
    const start = this.indexAt(Math.max(0, top - overscanPx));
    const end = this.indexAt(top + height + overscanPx) + 1;
    return [start, Math.min(end, this.count)];
  }

  #ensure(): Float64Array {
    if (!this.#stale) return this.#offsets;
    const n = this.#keys.length;
    const offsets = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      const key = this.#keys[i] as string;
      offsets[i + 1] = (offsets[i] ?? 0) + (this.#measured.get(key) ?? this.#estimate);
    }
    this.#offsets = offsets;
    this.#stale = false;
    return offsets;
  }
}

export type ScrollAlign = 'center' | 'nearest';

export interface VirtualList {
  scrollerRef: RefObject<HTMLDivElement | null>;
  start: number;
  end: number;
  /** ¿La fila se ve ahora (sin contar el margen pintado fuera de la vista)? */
  isVisible: (index: number) => boolean;
  /** Relleno antes y después de las filas pintadas. */
  paddingTop: number;
  paddingBottom: number;
  /** `ref` de cada fila pintada (la mide). */
  measure: (key: string) => (el: HTMLElement | null) => void;
  scrollToIndex: (index: number, align: ScrollAlign) => void;
}

export interface VirtualListOptions {
  keys: readonly string[];
  estimatePx: number;
  overscanPx?: number;
}

const DEFAULT_OVERSCAN_PX = 600;

export function useVirtualList({
  keys,
  estimatePx,
  overscanPx = DEFAULT_OVERSCAN_PX,
}: VirtualListOptions): VirtualList {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const layout = useMemo(() => new VirtualLayout(estimatePx), [estimatePx]);
  const [viewport, setViewport] = useState({ top: 0, height: 0 });
  // Al medir, volver a pintar: el relleno se recalcula con las alturas nuevas.
  const [, setLayoutVersion] = useState(0);
  const frame = useRef<number | undefined>(undefined);

  layout.setKeys(keys);

  const bump = useCallback(() => {
    if (frame.current !== undefined) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined;
      setLayoutVersion((v) => v + 1);
    });
  }, []);

  const observer = useMemo(
    () =>
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver((entries) => {
            let changed = false;
            for (const entry of entries) {
              const key = (entry.target as HTMLElement).dataset.virtualKey;
              const height = entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height;
              if (key && layout.setHeight(key, height)) changed = true;
            }
            if (changed) bump();
          }),
    [layout, bump],
  );

  useEffect(
    () => () => {
      observer?.disconnect();
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    },
    [observer],
  );

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const read = () => {
      setViewport((v) =>
        v.top === scroller.scrollTop && v.height === scroller.clientHeight
          ? v
          : { top: scroller.scrollTop, height: scroller.clientHeight },
      );
    };
    read();
    scroller.addEventListener('scroll', read, { passive: true });
    const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(read);
    resize?.observe(scroller);
    return () => {
      scroller.removeEventListener('scroll', read);
      resize?.disconnect();
    };
  }, []);

  // Un ref estable por clave: observa la fila al montarla y la suelta al desmontarla.
  const refs = useRef(new Map<string, (el: HTMLElement | null) => void>());
  const measure = useCallback(
    (key: string) => {
      let ref = refs.current.get(key);
      if (!ref) {
        let observed: HTMLElement | null = null;
        ref = (el) => {
          if (observed) observer?.unobserve(observed);
          observed = el;
          if (!el) {
            refs.current.delete(key);
            return;
          }
          el.dataset.virtualKey = key;
          observer?.observe(el);
        };
        refs.current.set(key, ref);
      }
      return ref;
    },
    [observer],
  );

  const scrollToIndex = useCallback(
    (index: number, align: ScrollAlign) => {
      const scroller = scrollerRef.current;
      if (!scroller || index < 0 || index >= layout.count) return;
      const top = layout.offsetOf(index);
      const height = layout.heightOf(index);
      const view = scroller.clientHeight;
      let target = scroller.scrollTop;
      if (align === 'center') target = top - (view - height) / 2;
      else if (top < scroller.scrollTop) target = top;
      else if (top + height > scroller.scrollTop + view) target = top + height - view;
      scroller.scrollTop = Math.max(0, target);
      setViewport({ top: scroller.scrollTop, height: view });
    },
    [layout],
  );

  const height = viewport.height || 800;
  const [start, end] = layout.range(viewport.top, height, overscanPx);
  const [visibleStart, visibleEnd] = layout.range(viewport.top, height, 0);
  return {
    scrollerRef,
    start,
    end,
    isVisible: (index) => index >= visibleStart && index < visibleEnd,
    paddingTop: layout.offsetOf(start),
    paddingBottom: layout.totalHeight - layout.offsetOf(end),
    measure,
    scrollToIndex,
  };
}
