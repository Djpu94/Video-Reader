import { useCallback, useEffect, useState } from 'preact/hooks';
import {
  getSettings,
  type Settings,
  type SettingsPatch,
  updateSettings,
  watchSettings,
} from '../settings';

/** Settings reactivos para páginas de UI. `settings` es null mientras carga. */
export function useSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);

  useEffect(() => {
    let alive = true;
    getSettings().then((s) => alive && setSettings(s));
    const stop = watchSettings((next) => setSettings(next));
    return () => {
      alive = false;
      stop();
    };
  }, []);

  const update = useCallback(async (patch: SettingsPatch) => {
    setSettings(await updateSettings(patch));
  }, []);

  return { settings, update };
}
