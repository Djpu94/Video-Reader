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

  it('nombre y estado distintos encendido y apagado; el tooltip dice la acción', () => {
    player();
    button = new PlayerButton(document, { onToggle: () => {} });
    const el = button.element;
    expect(el.getAttribute('aria-label')).toBe('Leer subtítulos en voz alta');
    expect(el.getAttribute('aria-pressed')).toBe('false');
    expect(el.dataset.state).toBe('off');
    button.setEnabled(true);
    expect(el.getAttribute('aria-label')).toBe('Detener lectura en voz alta');
    expect(el.getAttribute('aria-pressed')).toBe('true');
    expect(el.dataset.state).toBe('on');
    expect(el.querySelector('.vr-tip')?.textContent).toBe('Detener lectura en voz alta');
    expect(el.querySelector('.vr-face svg')).toBeTruthy();
  });

  it('sin CC (solo con subtítulos activados): punto ámbar y la explicación como descripción', () => {
    player();
    button = new PlayerButton(document, { onToggle: () => {} });
    const el = button.element;
    expect(el.dataset.needsCc).toBe('false');
    button.setNeedsCc(true);
    expect(button.needsCc).toBe(true);
    expect(el.dataset.needsCc).toBe('true');
    expect(el.getAttribute('aria-description')).toBe(
      'Activa los subtítulos (CC) para oír la lectura',
    );
    button.setNeedsCc(false);
    expect(el.hasAttribute('aria-description')).toBe(false);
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
