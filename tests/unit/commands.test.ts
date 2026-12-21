import { describe, expect, it } from 'vitest';
import { COMMANDS, manifestCommands, nextSpeed } from '@/lib/commands';

describe('atajos de teclado', () => {
  it('cuatro atajos con tecla sugerida y descripción (Chrome admite 4 sugeridos)', () => {
    const m = manifestCommands();
    expect(Object.keys(m)).toEqual(['toggle-reading', 'toggle-pause', 'speed-up', 'speed-down']);
    for (const c of Object.values(m)) {
      expect(c.suggested_key.default).toMatch(/^Alt\+Shift\+/);
      expect(c.description.length).toBeGreaterThan(0);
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
