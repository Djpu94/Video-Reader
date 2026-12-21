import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FileTools, type FileToolsProps } from '@/entrypoints/sidepanel/FileTools';

afterEach(cleanup);

function setup(over: Partial<FileToolsProps> = {}) {
  const props: FileToolsProps = {
    canExport: true,
    hasTranslation: true,
    canLoad: true,
    onExport: vi.fn(),
    onLoadFile: vi.fn(),
    onClearFile: vi.fn(),
    ...over,
  };
  render(<FileTools {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Archivos' }));
  return props;
}

describe('Archivos del panel', () => {
  it('exporta en el formato y con el contenido elegidos', () => {
    const props = setup();
    fireEvent.change(screen.getByLabelText('Formato'), { target: { value: 'txt' } });
    fireEvent.change(screen.getByLabelText('Contenido'), { target: { value: 'both' } });
    fireEvent.click(screen.getByRole('button', { name: 'Exportar transcripción' }));
    expect(props.onExport).toHaveBeenCalledWith('txt', 'both');
  });

  it('sin traducción no pregunta el contenido: exporta el original', () => {
    const props = setup({ hasTranslation: false });
    expect(screen.queryByLabelText('Contenido')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Exportar transcripción' }));
    expect(props.onExport).toHaveBeenCalledWith('srt', 'original');
  });

  it('cargar pasa el archivo; el error se anuncia', () => {
    const props = setup({ error: 'Ese archivo no tiene frases con tiempos.' });
    const input = screen.getByLabelText('Cargar subtítulos (SRT o VTT)') as HTMLInputElement;
    const file = new File(['1\n00:00:00,000 --> 00:00:01,000\nHola\n'], 'a.srt');
    Object.defineProperty(input, 'files', { value: [file] });
    fireEvent.change(input);
    expect(props.onLoadFile).toHaveBeenCalledWith(file);
    expect(screen.getByRole('alert').textContent).toContain('no tiene frases');
  });

  it('con un archivo en uso se puede volver a los de YouTube', () => {
    const props = setup({ activeFile: 'mio.srt' });
    expect(screen.getByText('Usando mio.srt')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Volver a los de YouTube' }));
    expect(props.onClearFile).toHaveBeenCalled();
  });

  it('sin frases no se puede exportar; sin vídeo no se puede cargar', () => {
    setup({ canExport: false, canLoad: false });
    expect(
      screen.getByRole('button', { name: 'Exportar transcripción' }).hasAttribute('disabled'),
    ).toBe(true);
    expect(screen.getByLabelText('Cargar subtítulos (SRT o VTT)').hasAttribute('disabled')).toBe(
      true,
    );
  });
});
