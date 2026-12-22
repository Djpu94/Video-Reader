import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { OptionsView, type OptionsViewProps } from '@/entrypoints/options/OptionsView';
import { getSettings } from '@/lib/settings/store';
import { useSettings } from '@/lib/ui/use-settings';
import { settings, VOICES } from './ui-fixtures';

afterEach(cleanup);
beforeEach(() => fakeBrowser.reset());

function setup(over: Partial<OptionsViewProps> = {}) {
  const props: OptionsViewProps = {
    section: 'voz',
    settings: settings(),
    voices: VOICES,
    shortcuts: null,
    saveState: 'idle',
    onUpdate: vi.fn(),
    onSample: vi.fn(),
    onSay: vi.fn(),
    data: { importError: null, onExport: vi.fn(), onImport: vi.fn(), onReset: vi.fn() },
    onChangeShortcuts: vi.fn(),
    ...over,
  };
  render(<OptionsView {...props} />);
  return props;
}

describe('Página de opciones', () => {
  it('menú lateral con las secciones; marca la actual', () => {
    setup({ section: 'sync' });
    const nav = screen.getByRole('navigation', { name: 'Secciones de ajustes' });
    const links = [...nav.querySelectorAll('a')];
    expect(links.map((a) => a.textContent)).toEqual([
      'Voz y lectura',
      'Sincronización',
      'Traducción',
      'Texto que se lee',
      'Canales',
      'Copia y restablecer',
      'Privacidad',
    ]);
    expect(links[1]?.getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('heading', { level: 2, name: 'Sincronización' })).toBeTruthy();
  });

  it('Voz y lectura: voces, velocidad, tono, volumen, bajar volumen y doblaje', () => {
    const props = setup();
    expect(screen.getByRole('group', { name: 'Voces disponibles para español' })).toBeTruthy();
    for (const name of ['Velocidad', 'Tono', 'Volumen de la voz']) {
      expect(screen.getByRole('slider', { name })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole('switch', { name: 'Modo doblaje' }));
    expect(props.onUpdate).toHaveBeenCalledWith({ dubbing: true });
    fireEvent.click(screen.getByRole('radio', { name: /Jorge/ }));
    expect(props.onUpdate).toHaveBeenCalledWith({ voiceByLang: { es: 'v-jorge' } });
  });

  it('Sincronización: desfase, anticipación y qué hacer si no cabe', () => {
    const props = setup({ section: 'sync' });
    expect(screen.getByRole('slider', { name: 'Adelantar o atrasar la voz' })).toBeTruthy();
    expect(screen.getByRole('slider', { name: 'Empezar a hablar antes' })).toBeTruthy();
    expect(
      (screen.getByRole('radio', { name: 'Hablar un poco más rápido' }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Saltar la frase' }));
    expect(props.onUpdate).toHaveBeenCalledWith({ fitPolicy: 'skip' });
  });

  it('Sincronización: lista los atajos de Chrome y abre la página para cambiarlos', () => {
    const props = setup({
      section: 'sync',
      shortcuts: [
        { name: 'toggle-reading', description: 'Activar o desactivar', shortcut: 'Alt+Shift+L' },
        { name: 'speed-up', description: 'Más rápido', shortcut: '' },
      ],
    });

    expect(screen.getByText('Alt+Shift+L')).toBeTruthy();
    expect(screen.getByText('Más rápido').nextElementSibling?.textContent).toBe('Sin asignar');
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar atajos' }));

    expect(props.onChangeShortcuts).toHaveBeenCalled();
  });

  it('Sincronización: sin atajos registrados no muestra la lista', () => {
    setup({ section: 'sync', shortcuts: [] });

    expect(screen.queryByRole('button', { name: 'Cambiar atajos' })).toBeNull();
  });

  it.each([
    ['saving', 'Guardando…'],
    ['saved', 'Guardado automáticamente'],
    ['error', 'No se pudo guardar. Inténtalo otra vez.'],
  ] as const)('autoguardado: estado %s', (saveState, text) => {
    setup({ saveState });
    expect(screen.getByTestId('save-state').textContent).toBe(text);
  });
});

describe('useSettings: autoguardado', () => {
  it('cambio optimista al momento; con espera agrupa las escrituras', async () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useSettings());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(result.current.settings?.speed).toBe(1);
      const set = vi.spyOn(fakeBrowser.storage.sync, 'set');
      act(() => {
        void result.current.update({ speed: 1.3 }, { debounceMs: 200 });
        void result.current.update({ speed: 1.4 }, { debounceMs: 200 });
      });
      expect(result.current.settings?.speed).toBe(1.4);
      expect(set).not.toHaveBeenCalled();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(250);
      });
      expect(set).toHaveBeenCalledOnce();
      expect((await getSettings()).speed).toBe(1.4);
      expect(result.current.saveState).toBe('saved');
    } finally {
      vi.useRealTimers();
    }
  });

  it('escrituras seguidas no se pisan', async () => {
    const { result } = renderHook(() => useSettings());
    await act(async () => {
      await Promise.all([
        result.current.update({ speed: 2 }),
        result.current.update({ ducking: false }),
      ]);
    });
    const saved = await getSettings();
    expect(saved).toMatchObject({ speed: 2, ducking: false });
  });
});
