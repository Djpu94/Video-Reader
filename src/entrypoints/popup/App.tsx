import { useSettings } from '@/lib/ui/use-settings';
import { SubtitlesDebug } from './SubtitlesDebug';

export function App() {
  const { settings, update } = useSettings();

  return (
    <main class="popup">
      <h1>Lee YouTube</h1>
      <label class="switch">
        <input
          type="checkbox"
          role="switch"
          data-testid="toggle-enabled"
          checked={settings?.enabled ?? false}
          aria-checked={settings?.enabled ?? false}
          disabled={!settings}
          onChange={(e) => void update({ enabled: e.currentTarget.checked })}
        />
        <span>Leer en voz alta</span>
      </label>
      <SubtitlesDebug />
    </main>
  );
}
