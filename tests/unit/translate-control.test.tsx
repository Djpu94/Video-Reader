import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TranslateControl,
  type TranslateControlProps,
} from '@/lib/ui/translation/TranslateControl';

afterEach(cleanup);

function setup(over: Partial<TranslateControlProps> = {}) {
  const props: TranslateControlProps = {
    enabled: true,
    target: 'es',
    from: 'en',
    status: { kind: 'ready', providerId: 'bergamot' },
    onToggle: vi.fn(),
    onTarget: vi.fn(),
    onDownload: vi.fn(),
    ...over,
  };
  render(<TranslateControl {...props} />);
  return props;
}

const status = () => screen.getByTestId('translate-status');

describe('TranslateControl ("Traducir a…")', () => {
  it('interruptor con el idioma destino y selector de idioma', () => {
    const props = setup({ enabled: false });
    const toggle = screen.getByRole('switch', { name: 'Traducir a español' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    expect(props.onToggle).toHaveBeenCalledWith(true);
    fireEvent.change(screen.getByRole('combobox', { name: 'Idioma de lectura' }), {
      target: { value: 'fr' },
    });
    expect(props.onTarget).toHaveBeenCalledWith('fr');
  });

  it('avance de descarga como barra de progreso', () => {
    setup({ status: { kind: 'downloading', progress: 0.42 } });
    const bar = screen.getByRole('progressbar', { name: 'Descarga del paquete inglés → español' });
    expect(bar.getAttribute('aria-valuenow')).toBe('42');
    expect(status().textContent).toContain('42 %');
  });

  it.each([
    [
      { kind: 'ready', providerId: 'chrome-translator' },
      'Listo para traducir sin conexión · Traductor de Chrome',
    ],
    [
      { kind: 'downloadable', providerId: 'bergamot' },
      'Hace falta descargar el paquete inglés → español',
    ],
    [{ kind: 'unsupported' }, 'Sin traducción local de inglés a español: se usa la de YouTube.'],
    [{ kind: 'same' }, 'Los subtítulos ya están en español'],
    [{ kind: 'idle' }, 'Se aplicará a los vídeos con subtítulos en otro idioma.'],
    [{ kind: 'error' }, 'No se pudo descargar el paquete de idioma.'],
  ] as const)('estado %o', (s, text) => {
    setup({ status: s });
    expect(status().textContent).toContain(text);
  });

  it('"Descargar ahora" y "Reintentar" lanzan la descarga', () => {
    const props = setup({ status: { kind: 'downloadable', providerId: 'bergamot' } });
    fireEvent.click(screen.getByRole('button', { name: 'Descargar ahora' }));
    cleanup();
    const again = setup({ status: { kind: 'error' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(props.onDownload).toHaveBeenCalledOnce();
    expect(again.onDownload).toHaveBeenCalledOnce();
  });
});
