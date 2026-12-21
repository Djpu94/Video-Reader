import { describe, expect, it, vi } from 'vitest';
import {
  COMMANDS,
  type CommandDeps,
  manifestCommands,
  nextSpeed,
  runCommand,
} from '@/lib/commands';
import { DEFAULT_SETTINGS, type Settings, type SettingsPatch } from '@/lib/settings/schema';

describe('atajos de teclado', () => {
  it('cuatro atajos con tecla sugerida y descripción (Chrome admite 4 sugeridos)', () => {
    const m = manifestCommands();
    expect(Object.keys(m)).toEqual(['toggle-reading', 'toggle-pause', 'speed-up', 'speed-down']);
    for (const c of Object.values(m)) {
      expect(c.suggested_key.default).toMatch(/^Alt\+Shift\+/);
      expect(c.description).toMatch(/^__MSG_command_[a-z]+__$/);
    }
    expect(Object.keys(COMMANDS)).toHaveLength(4);
  });

  it('más rápido / más lento: pasos de 0,1 dentro de 0,5–3', () => {
    expect(nextSpeed(1, 1)).toBe(1.1);
    expect(nextSpeed(1.2, -1)).toBe(1.1);
    expect(nextSpeed(3, 1)).toBe(3);
    expect(nextSpeed(0.5, -1)).toBe(0.5);
    expect(nextSpeed(0.25, 1)).toBe(0.5);
  });
});

/** Entorno de un atajo con settings en memoria; `paused` es lo que devuelve la pestaña. */
function commandDeps(initial: Partial<Settings> = {}, paused: boolean | null = true) {
  let settings: Settings = { ...DEFAULT_SETTINGS, ...initial };
  const announced: string[] = [];
  const deps: CommandDeps = {
    getSettings: async () => settings,
    updateSettings: vi.fn(async (patch: SettingsPatch) => {
      settings = { ...settings, ...patch } as Settings;
      return settings;
    }),
    togglePause: async () => paused,
    announce: (text) => announced.push(text),
  };
  return { deps, announced, current: () => settings };
}

describe('runCommand', () => {
  it('activar/desactivar invierte la lectura y lo anuncia', async () => {
    const { deps, announced, current } = commandDeps({ enabled: true });

    await runCommand('toggle-reading', deps);

    expect(current().enabled).toBe(false);
    expect(announced).toEqual(['Lectura en voz alta desactivada']);
  });

  it('más rápido guarda la nueva velocidad y anuncia el valor', async () => {
    const { deps, announced, current } = commandDeps({ speed: 1 });

    await runCommand('speed-up', deps);

    expect(current().speed).toBe(1.1);
    expect(announced).toEqual(['Velocidad 1,1×']);
  });

  it('en el límite no escribe, pero sigue anunciando la velocidad', async () => {
    const { deps, announced } = commandDeps({ speed: 0.5 });

    await runCommand('speed-down', deps);

    expect(deps.updateSettings).not.toHaveBeenCalled();
    expect(announced).toEqual(['Velocidad 0,5×']);
  });

  it('pausa anuncia el nuevo estado del vídeo; sin vídeo no anuncia nada', async () => {
    const paused = commandDeps({}, true);
    await runCommand('toggle-pause', paused.deps);
    expect(paused.announced).toEqual(['Vídeo en pausa']);

    const noVideo = commandDeps({}, null);
    await runCommand('toggle-pause', noVideo.deps);
    expect(noVideo.announced).toEqual([]);
  });
});
