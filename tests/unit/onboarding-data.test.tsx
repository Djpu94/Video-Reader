import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type OnboardingStep,
  OnboardingView,
  type OnboardingViewProps,
} from '@/entrypoints/onboarding/OnboardingView';
import { DataSection, importErrorMessage } from '@/entrypoints/options/DataSection';
import { settings, VOICES } from './ui-fixtures';

afterEach(cleanup);

function onboarding(step: OnboardingStep, over: Partial<OnboardingViewProps> = {}) {
  const props: OnboardingViewProps = {
    step,
    settings: settings(),
    voices: VOICES,
    lang: 'es',
    onStep: vi.fn(),
    onUpdate: vi.fn(),
    onSample: vi.fn(),
    onOpenYouTube: vi.fn(),
    onFinish: vi.fn(),
    ...over,
  };
  render(<OnboardingView {...props} />);
  return props;
}

describe('Bienvenida', () => {
  it('tres pasos; el actual marcado y se puede saltar', () => {
    const props = onboarding('what');
    const steps = screen.getAllByRole('listitem').filter((li) => li.closest('nav'));
    expect(steps.map((li) => li.textContent)).toEqual([
      '1Qué hace',
      '2Elige voz y velocidad',
      '3Probar ahora',
    ]);
    expect(steps[0]?.getAttribute('aria-current')).toBe('step');
    expect(screen.getByText('Paso 1 de 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Saltar' }));
    expect(props.onFinish).toHaveBeenCalled();
  });

  it('siguiente y atrás cambian de paso', () => {
    const props = onboarding('voice');
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(props.onStep).toHaveBeenCalledWith('try');
    fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
    expect(props.onStep).toHaveBeenCalledWith('what');
  });

  it('paso 2: elegir voz y velocidad guarda los ajustes', () => {
    const voice = VOICES.find((v) => v.lang.startsWith('es') && v.installed);
    const props = onboarding('voice');
    const select = screen.getByLabelText('Voz en español');
    fireEvent.change(select, { target: { value: voice?.id } });
    expect(props.onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ voiceByLang: expect.objectContaining({ es: voice?.id }) }),
    );
    expect(screen.getByRole('slider', { name: 'Velocidad' })).toBeTruthy();
  });

  it('paso 3: probar ahora (muestra y abrir YouTube) y terminar', () => {
    const props = onboarding('try');
    fireEvent.click(screen.getByRole('button', { name: 'Escuchar una muestra' }));
    fireEvent.click(screen.getByRole('button', { name: 'Abrir YouTube' }));
    fireEvent.click(screen.getByRole('button', { name: 'Terminar' }));
    expect(props.onSample).toHaveBeenCalled();
    expect(props.onOpenYouTube).toHaveBeenCalled();
    expect(props.onFinish).toHaveBeenCalled();
  });
});

describe('Copia y restablecer', () => {
  const setup = (importError: Parameters<typeof DataSection>[0]['importError'] = null) => {
    const props = { importError, onExport: vi.fn(), onImport: vi.fn(), onReset: vi.fn() };
    render(<DataSection {...props} />);
    return props;
  };

  it('restablecer pide confirmación; cancelar no hace nada', () => {
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Restablecer ajustes' }));
    expect(screen.getByText('¿Restablecer todos los ajustes?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(props.onReset).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Restablecer ajustes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sí, restablecer' }));
    expect(props.onReset).toHaveBeenCalledTimes(1);
  });

  it('el error de importación se anuncia con el motivo', () => {
    setup({ code: 'invalid', field: 'speed' });
    expect(screen.getByRole('alert').textContent).toBe(
      'No se importó nada: el valor de «speed» no es válido.',
    );
  });

  it('un mensaje por cada motivo', () => {
    expect(importErrorMessage({ code: 'not-json' })).toContain('no es JSON');
    expect(importErrorMessage({ code: 'not-ours' })).toContain('no es un archivo de ajustes');
    expect(importErrorMessage({ code: 'newer', version: 3 })).toContain('más nueva');
    expect(importErrorMessage('too-big')).toContain('demasiado grande');
  });

  it('exportar e importar llaman al contenedor', () => {
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Exportar ajustes' }));
    const input = screen.getByLabelText('Importar ajustes') as HTMLInputElement;
    const file = new File(['{}'], 'a.json');
    Object.defineProperty(input, 'files', { value: [file] });
    fireEvent.change(input);
    expect(props.onExport).toHaveBeenCalled();
    expect(props.onImport).toHaveBeenCalledWith(file);
  });
});
