import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Voice } from '@/lib/contracts';
import { kokoroVoicesFor, NEURAL_CATALOG, toNeuralVoice } from '@/lib/speech/neural/catalog';
import { DubbingControl } from '@/lib/ui/voice/DubbingControl';
import { DubbingSection, kokoroFor } from '@/lib/ui/voice/DubbingSection';
import { settings } from './ui-fixtures';

afterEach(cleanup);

const neuralVoices = (installed: ReadonlySet<string>): Voice[] =>
  NEURAL_CATALOG.voices.map((entry) => toNeuralVoice(entry, installed.has(entry.id)));
const [dora, alex] = kokoroVoicesFor('es');
if (!dora || !alex) throw new Error('faltan voces Kokoro en español');

describe('kokoroFor', () => {
  it('la elegida si es Kokoro; si no, la descargada; si no, la primera del catálogo', () => {
    expect(kokoroFor(neuralVoices(new Set()), 'es', undefined)?.id).toBe(dora.id);
    expect(kokoroFor(neuralVoices(new Set([alex.id])), 'es', undefined)?.id).toBe(alex.id);
    expect(kokoroFor(neuralVoices(new Set([alex.id])), 'es', dora.id)?.id).toBe(dora.id);
    expect(kokoroFor(neuralVoices(new Set()), 'de', undefined)).toBeUndefined();
    expect(kokoroFor([], 'es', undefined)).toBeNull();
  });
});

describe('DubbingControl', () => {
  const base = {
    dubbing: false,
    lang: 'es',
    usingKokoro: false,
    download: undefined,
    onToggle: vi.fn(),
    onDownload: vi.fn(),
    onUse: vi.fn(),
  };

  it('sin voz Kokoro en el idioma lo dice (se dobla con la voz elegida)', () => {
    render(<DubbingControl {...base} lang="de" kokoro={undefined} />);
    expect(screen.getByTestId('dubbing-status').textContent).toContain(
      'Kokoro aún no tiene voz en alemán',
    );
  });

  it('sin descargar ofrece la descarga con su tamaño', () => {
    const onDownload = vi.fn();
    render(
      <DubbingControl {...base} kokoro={toNeuralVoice(dora, false)} onDownload={onDownload} />,
    );
    expect(screen.getByTestId('dubbing-status').textContent).toMatch(/MB/);
    fireEvent.click(screen.getByRole('button', { name: 'Descargar voz Kokoro' }));
    expect(onDownload).toHaveBeenCalled();
  });

  it('descargando muestra el avance; lista y elegida, con qué voz se dobla', () => {
    const { rerender } = render(
      <DubbingControl
        {...base}
        kokoro={toNeuralVoice(dora, false)}
        download={{ status: 'downloading', progress: 0.42 }}
      />,
    );
    expect(screen.getByTestId('dubbing-status').textContent).toContain('42 %');
    rerender(<DubbingControl {...base} kokoro={toNeuralVoice(dora, true)} usingKokoro />);
    expect(screen.getByTestId('dubbing-status').textContent).toContain(
      'Se dobla con Dora · Kokoro, sin conexión.',
    );
  });
});

describe('DubbingSection', () => {
  const controls = () => ({
    downloads: new Map(),
    onDownload: vi.fn(),
    onCancelDownload: vi.fn(),
  });

  it('activarlo con la voz descargada silencia el original y la elige para el idioma', () => {
    const update = vi.fn();
    render(
      <DubbingSection
        settings={settings()}
        update={update}
        lang="es"
        neural={{ voices: neuralVoices(new Set([dora.id])), controls: controls() }}
      />,
    );
    fireEvent.click(screen.getByRole('switch', { name: 'Doblar el vídeo' }));
    expect(update).toHaveBeenCalledWith({ dubbing: true });
    expect(update).toHaveBeenCalledWith({ voiceByLang: { es: dora.id } });
  });

  it('activarlo sin la voz la descarga y la elige al terminar', () => {
    const update = vi.fn();
    const neural = controls();
    const props = { settings: settings(), update, lang: 'es' };
    const { rerender } = render(
      <DubbingSection {...props} neural={{ voices: neuralVoices(new Set()), controls: neural }} />,
    );
    fireEvent.click(screen.getByRole('switch', { name: 'Doblar el vídeo' }));
    expect(neural.onDownload).toHaveBeenCalledWith(expect.objectContaining({ id: dora.id }));
    expect(update).not.toHaveBeenCalledWith({ voiceByLang: { es: dora.id } });

    rerender(
      <DubbingSection
        {...props}
        neural={{ voices: neuralVoices(new Set([dora.id])), controls: neural }}
      />,
    );
    expect(update).toHaveBeenCalledWith({ voiceByLang: { es: dora.id } });
  });
});
