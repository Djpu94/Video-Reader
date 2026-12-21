import { t } from './i18n';

/*
 * Atajos de teclado (chrome.commands). Chrome permite sugerir hasta 4; la persona los cambia en
 * chrome://extensions/shortcuts.
 */
export const COMMANDS = {
  'toggle-reading': { key: 'Alt+Shift+L', description: t('command.toggle') },
  'toggle-pause': { key: 'Alt+Shift+P', description: t('command.pause') },
  'speed-up': { key: 'Alt+Shift+Period', description: t('command.faster') },
  'speed-down': { key: 'Alt+Shift+Comma', description: t('command.slower') },
} as const;

export type CommandName = keyof typeof COMMANDS;

export function isCommandName(name: string): name is CommandName {
  return Object.hasOwn(COMMANDS, name);
}

/** Bloque `commands` del manifest. */
export function manifestCommands() {
  return Object.fromEntries(
    Object.entries(COMMANDS).map(([name, c]) => [
      name,
      { suggested_key: { default: c.key }, description: c.description },
    ]),
  );
}

/** Paso y límites de velocidad de los atajos (los mismos que la barra del popup). */
export const SPEED_STEP = 0.1;
export const SPEED_MIN = 0.5;
export const SPEED_MAX = 3;

export function nextSpeed(speed: number, direction: 1 | -1): number {
  const next = Math.round((speed + direction * SPEED_STEP) * 10) / 10;
  return Math.min(SPEED_MAX, Math.max(SPEED_MIN, next));
}
