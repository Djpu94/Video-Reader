import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Voice } from '@/lib/contracts';
import { NEURAL_CATALOG, toNeuralVoice } from '@/lib/speech/neural/catalog';
import { VoiceStore } from '@/lib/speech/neural/voice-store';
import { effectiveVoice } from '@/lib/ui/voice/model';
import { type DownloadState, useNeuralVoices } from '@/lib/ui/voice/use-neural-voices';
import { VoiceList } from '@/lib/ui/voice/VoiceList';
import { memoryFileStore, testCatalog } from './neural-fakes';
import { settings, VOICES } from './ui-fixtures';

afterEach(cleanup);

const [daveEntry] = NEURAL_CATALOG.voices;
if (!daveEntry) throw new Error('catálogo vacío');
const dave = (installed: boolean): Voice => toNeuralVoice(daveEntry, installed);

function renderList(voice: Voice, download?: DownloadState, withRemove = false) {
  const controls = {
    downloads: new Map(download ? [[voice.id, download]] : []),
    onDownload: vi.fn(),
    onCancelDownload: vi.fn(),
    ...(withRemove ? { onRemove: vi.fn() } : {}),
  };
  const onChoose = vi.fn();
  render(
    <VoiceList
      voices={[...VOICES, voice]}
      lang="es"
      onLangChange={vi.fn()}
      chosenId="v-elena"
      favoriteId={undefined}
      onChoose={onChoose}
      onToggleFavorite={vi.fn()}
      onSample={vi.fn()}
      neural={controls}
    />,
  );
  return { controls, onChoose };
}

describe('Voces "Natural" en el selector', () => {
  it('sin descargar: etiqueta Natural, tamaño y botón de descarga; no se puede elegir aún', () => {
    const { controls } = renderList(dave(false));

    expect(screen.getByText('Natural')).toBeTruthy();
    const radio = screen.getByRole('radio', { name: /Dave/ }) as HTMLInputElement;
    expect(radio.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Descargar 63 MB: voz Dave' }));

    expect(controls.onDownload).toHaveBeenCalledWith(expect.objectContaining({ id: daveEntry.id }));
  });

  it('descargando: "Descargando voz" con % y barra de avance; se puede cancelar', () => {
    const { controls } = renderList(dave(false), { status: 'downloading', progress: 0.42 });

    expect(screen.getByText('Descargando voz… 42 %')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('42');
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar la descarga de Dave' }));

    expect(controls.onCancelDownload).toHaveBeenCalled();
  });

  it('descarga dañada: aviso claro y opción de reintentar', () => {
    renderList(dave(false), { status: 'error', reason: 'corrupt' });

    expect(screen.getByRole('alert').textContent).toContain('llegó dañada');
    expect(screen.getByRole('button', { name: /voz Dave/ })).toBeTruthy();
  });

  it('descargada: "Lista sin conexión", se puede elegir y (en opciones) borrar', () => {
    const { controls, onChoose } = renderList(dave(true), undefined, true);

    expect(screen.getByText(/Lista sin conexión/)).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /Dave/ }));
    expect(onChoose).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Borrar la voz Dave (63 MB)' }));

    expect(controls.onRemove).toHaveBeenCalled();
  });

  it('sin preferencia nunca se elige sola una voz natural sin descargar', () => {
    const chosen = effectiveVoice([dave(false), ...VOICES], settings(), 'es');

    expect(chosen.voice?.quality).toBe('system');
  });
});

describe('useNeuralVoices', () => {
  it('descarga con avance y la voz pasa a instalada', async () => {
    const { catalog, serve } = testCatalog();
    const store = new VoiceStore({ files: memoryFileStore(), catalog, fetch: serve() });
    const { result } = renderHook(() => useNeuralVoices(store, catalog));
    await vi.waitFor(() => expect(result.current.voices).toHaveLength(2));
    const [spanish] = result.current.voices;
    if (!spanish) throw new Error('sin voces');
    expect(spanish.installed).toBe(false);

    await act(async () => result.current.controls.onDownload(spanish));
    await vi.waitFor(() => expect(result.current.voices[0]?.installed).toBe(true));

    expect(result.current.controls.downloads.size).toBe(0);
  });
});
