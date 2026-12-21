import { formatSpeed, type MessageKey, messageName, t } from './i18n';
import { type Settings, type SettingsPatch, USER_RANGES } from './settings/schema';

/*
 * Atajos de teclado (chrome.commands). Chrome permite sugerir hasta 4; la persona los cambia en
 * chrome://extensions/shortcuts.
 */
export const COMMANDS = {
  'toggle-reading': { key: 'Alt+Shift+L', message: 'command.toggle' },
  'toggle-pause': { key: 'Alt+Shift+P', message: 'command.pause' },
  'speed-up': { key: 'Alt+Shift+Period', message: 'command.faster' },
  'speed-down': { key: 'Alt+Shift+Comma', message: 'command.slower' },
} as const satisfies Record<string, { key: string; message: MessageKey }>;

export type CommandName = keyof typeof COMMANDS;

export function isCommandName(name: string): name is CommandName {
  return Object.hasOwn(COMMANDS, name);
}

/** Descripción del atajo en el idioma de la interfaz. */
export const commandDescription = (name: CommandName) => t(COMMANDS[name].message);

/** Bloque `commands` del manifest (descripción traducida por chrome.i18n). */
export function manifestCommands() {
  return Object.fromEntries(
    Object.entries(COMMANDS).map(([name, c]) => [
      name,
      { suggested_key: { default: c.key }, description: `__MSG_${messageName(c.message)}__` },
    ]),
  );
}

/** Siguiente velocidad de los atajos: mismo paso y límites que la barra del popup. */
export function nextSpeed(speed: number, direction: 1 | -1): number {
  const { min, max, step } = USER_RANGES.speed;
  const next = Math.round((speed + direction * step) * 10) / 10;
  return Math.min(max, Math.max(min, next));
}

/** Lo que un atajo necesita del entorno (lo cablea el service worker; los tests lo doblan). */
export interface CommandDeps {
  getSettings(): Promise<Settings>;
  updateSettings(patch: SettingsPatch): Promise<Settings>;
  /** Pausa o reanuda el vídeo de la pestaña: `true` si quedó en pausa, `null` si no hay vídeo. */
  togglePause(): Promise<boolean | null>;
  /** Aviso breve sobre el vídeo (no hace nada fuera de YouTube). */
  announce(text: string): void;
}

export async function runCommand(command: CommandName, deps: CommandDeps): Promise<void> {
  switch (command) {
    case 'toggle-reading': {
      const current = await deps.getSettings();
      const { enabled } = await deps.updateSettings({ enabled: !current.enabled });
      deps.announce(t(enabled ? 'announce.on' : 'announce.off'));
      return;
    }
    case 'speed-up':
    case 'speed-down': {
      const current = await deps.getSettings();
      const speed = nextSpeed(current.speed, command === 'speed-up' ? 1 : -1);
      if (speed !== current.speed) await deps.updateSettings({ speed });
      deps.announce(t('announce.speed', { value: formatSpeed(speed) }));
      return;
    }
    case 'toggle-pause': {
      const paused = await deps.togglePause();
      if (paused === null) return;
      deps.announce(t(paused ? 'announce.paused' : 'announce.playing'));
      return;
    }
  }
}
