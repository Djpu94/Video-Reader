import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { Settings, SettingsPatch } from '../settings/schema';
import { getSettings, updateSettings, watchSettings } from '../settings/store';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export interface UpdateOptions {
  /**
   * Espera este tiempo antes de guardar, acumulando cambios (barras deslizantes): storage.sync
   * admite ~120 escrituras por minuto. La UI se actualiza al momento igualmente.
   */
  debounceMs?: number;
}

/** Escritura diferida de las barras: el cambio se oye en < 1 s y no agota la cuota de sync. */
export const SLIDER_DEBOUNCE_MS = 200;

type SliderSetting = 'speed' | 'pitch' | 'volume' | 'offsetMs' | 'leadMs';

/** `onInput`/`onCommit` de una barra: guarda en diferido al arrastrar y al momento al soltar. */
export function sliderHandlers(
  key: SliderSetting,
  onUpdate: (patch: SettingsPatch, opts?: UpdateOptions) => void,
) {
  return {
    onInput: (value: number) => onUpdate({ [key]: value }, { debounceMs: SLIDER_DEBOUNCE_MS }),
    onCommit: (value: number) => onUpdate({ [key]: value }),
  };
}

function merge<T extends Settings | SettingsPatch>(base: T, patch: SettingsPatch): T {
  return {
    ...base,
    ...patch,
    ...(patch.translate || base.translate
      ? { translate: { ...base.translate, ...patch.translate } }
      : {}),
  } as T;
}

/**
 * Settings reactivos para páginas de UI. `settings` es null mientras carga.
 * Cambios optimistas: se ven al momento y se guardan en orden (nunca dos escrituras a la vez,
 * para que una no pise a la otra).
 */
export function useSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const pending = useRef<SettingsPatch | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    let alive = true;
    getSettings().then((s) => {
      if (alive) setSettings(s);
    });
    // Lo que llega de fuera (otra página, el atajo de teclado) respeta lo que aún no se guardó.
    const stop = watchSettings((next) =>
      setSettings(pending.current ? merge(next, pending.current) : next),
    );
    return () => {
      alive = false;
      stop();
    };
  }, []);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const patch = pending.current;
    if (!patch) return chain.current;
    pending.current = null;
    setSaveState('saving');
    chain.current = chain.current.then(async () => {
      try {
        const next = await updateSettings(patch);
        if (!pending.current) setSettings(next);
        setSaveState('saved');
      } catch {
        setSaveState('error');
      }
    });
    return chain.current;
  }, []);

  const update = useCallback(
    (patch: SettingsPatch, opts: UpdateOptions = {}) => {
      setSettings((s) => (s ? merge(s, patch) : s));
      pending.current = merge(pending.current ?? {}, patch);
      clearTimeout(timer.current);
      if (opts.debounceMs) timer.current = setTimeout(flush, opts.debounceMs);
      else return flush();
      return chain.current;
    },
    [flush],
  );

  // Al cerrar la página, lo pendiente se intenta guardar.
  useEffect(() => {
    const onHide = () => void flush();
    addEventListener('pagehide', onHide);
    return () => {
      removeEventListener('pagehide', onHide);
      void flush();
    };
  }, [flush]);

  return { settings, update, flush, saveState };
}
