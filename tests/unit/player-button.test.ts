import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLAYER_BUTTON_ID, PlayerButton } from '@/lib/youtube/player-button';

function player() {
  document.body.innerHTML = `
    <div id="movie_player">
      <div class="ytp-right-controls">
        <button class="ytp-subtitles-button" aria-pressed="false">CC</button>
        <button class="ytp-settings-button">⚙</button>
      </div>
    </div>`;
}

let button: PlayerButton | undefined;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  button?.dispose();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('PlayerButton', () => {
  it('se coloca justo antes del botón CC', () => {
    player();
    button = new PlayerButton(document, { onToggle: () => {} });
    const el = document.getElementById(PLAYER_BUTTON_ID);
    expect(el?.nextElementSibling?.className).toBe('ytp-subtitles-button');
  });

  it('nombre, estado y forma distintos encendido y apagado; el tooltip dice la acción', () => {
    player();
    button = new PlayerButton(document, { onToggle: () => {} });
    const el = button.element;
    expect(el.getAttribute('aria-label')).toBe('Activar lectura en voz alta');
    expect(el.getAttribute('aria-pressed')).toBe('false');
    const offIcon = el.querySelector('svg')?.innerHTML;
    button.setEnabled(true);
    expect(el.getAttribute('aria-label')).toBe('Desactivar lectura en voz alta');
    expect(el.getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('.vr-tip')?.textContent).toBe('Desactivar lectura en voz alta');
    expect(el.querySelector('svg')?.innerHTML).not.toBe(offIcon);
  });

  it('el clic avisa a onToggle', () => {
    player();
    const onToggle = vi.fn();
    button = new PlayerButton(document, { onToggle });
    button.element.click();
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it('espera a que aparezca el reproductor y vuelve si YouTube rehace la barra', () => {
    button = new PlayerButton(document, { onToggle: () => {}, checkEveryMs: 100 });
    expect(document.getElementById(PLAYER_BUTTON_ID)).toBeNull();
    player();
    vi.advanceTimersByTime(100);
    expect(document.getElementById(PLAYER_BUTTON_ID)).not.toBeNull();
    player(); // barra nueva
    vi.advanceTimersByTime(100);
    expect(document.getElementById(PLAYER_BUTTON_ID)?.nextElementSibling?.className).toBe(
      'ytp-subtitles-button',
    );
  });

  it('announce muestra un aviso (región viva) sobre el vídeo y se oculta solo', () => {
    player();
    button = new PlayerButton(document, { onToggle: () => {} });
    button.announce('Velocidad 1,3×', 500);
    const toast = document.querySelector('#movie_player [role="status"]');
    expect(toast?.textContent).toBe('Velocidad 1,3×');
    expect(toast?.classList.contains('vr-show')).toBe(true);
    vi.advanceTimersByTime(600);
    expect(toast?.classList.contains('vr-show')).toBe(false);
  });

  it('dispose lo quita todo', () => {
    player();
    button = new PlayerButton(document, { onToggle: () => {} });
    button.announce('x');
    button.dispose();
    button = undefined;
    expect(document.getElementById(PLAYER_BUTTON_ID)).toBeNull();
    expect(document.querySelector('#movie_player [role="status"]')).toBeNull();
  });
});
