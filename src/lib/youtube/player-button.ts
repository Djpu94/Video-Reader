import { t } from '../i18n';
import { SELECTORS } from './player';

/*
 * Botón "Leer en voz alta" en la barra del reproductor, junto al de subtítulos (CC), y avisos
 * breves sobre el vídeo (respuesta a los atajos). Corre en el content script (isolated world):
 * solo toca el DOM.
 */

export const PLAYER_BUTTON_ID = 'video-reader-button';
const STYLE_ID = 'video-reader-player-style';
const TOAST_ID = 'video-reader-toast';

/**
 * Colores sobre el reproductor de YouTube. tokens.css no se carga en la página de YouTube, así que
 * aquí van fijos: blanco como los iconos nativos y el acento del tema oscuro (contraste ≥ 3:1 sobre
 * la barra negra).
 */
const PLAYER_COLORS = {
  icon: '#fff',
  accent: '#f09a78',
  overlay: 'rgba(28,28,28,.9)',
  toast: 'rgba(28,28,28,.88)',
} as const;

// Encendido: altavoz relleno con ondas. Apagado: altavoz hueco tachado. Formas distintas, no
// solo color, para distinguir el estado sin depender del color.
const ICON_ON = [
  `<svg viewBox="0 0 36 36" width="100%" height="100%" aria-hidden="true" focusable="false">`,
  `<path fill="${PLAYER_COLORS.icon}" d="M9 15v6h4.5l6 5V10l-6 5H9z"/>`,
  `<path fill="none" stroke="${PLAYER_COLORS.icon}" stroke-width="2.2" stroke-linecap="round" d="M23 14.5a5 5 0 0 1 0 7M26 11.5a9 9 0 0 1 0 13"/>`,
  `</svg>`,
].join('');
const ICON_OFF = [
  `<svg viewBox="0 0 36 36" width="100%" height="100%" aria-hidden="true" focusable="false">`,
  `<path fill="none" stroke="${PLAYER_COLORS.icon}" stroke-width="2" stroke-linejoin="round" d="M10 16v4h4l5 4V12l-5 4h-4z"/>`,
  `<path stroke="${PLAYER_COLORS.icon}" stroke-width="2.2" stroke-linecap="round" d="M23 15l6 6M29 15l-6 6"/>`,
  `</svg>`,
].join('');

const CSS = `
#${PLAYER_BUTTON_ID}{position:relative;display:inline-flex;align-items:center;justify-content:center;vertical-align:top;width:48px;height:100%;padding:0 6px;border:none;background:none;cursor:pointer;opacity:.9}
#${PLAYER_BUTTON_ID}:hover{opacity:1}
#${PLAYER_BUTTON_ID}[aria-pressed="true"]::after{content:"";position:absolute;left:12px;right:12px;bottom:8px;height:3px;border-radius:2px;background:${PLAYER_COLORS.accent}}
#${PLAYER_BUTTON_ID}:focus-visible{outline:3px solid ${PLAYER_COLORS.accent};outline-offset:-3px;border-radius:4px}
#${PLAYER_BUTTON_ID} .vr-tip{position:absolute;bottom:calc(100% + 10px);left:50%;transform:translateX(-50%);white-space:nowrap;padding:5px 9px;border-radius:4px;background:${PLAYER_COLORS.overlay};color:${PLAYER_COLORS.icon};font:500 13px/1.3 Roboto,Arial,sans-serif;pointer-events:none;opacity:0;transition:opacity .1s}
#${PLAYER_BUTTON_ID}:hover .vr-tip,#${PLAYER_BUTTON_ID}:focus-visible .vr-tip{opacity:1}
#${TOAST_ID}{position:absolute;top:12%;left:50%;transform:translateX(-50%);z-index:70;max-width:80%;padding:8px 14px;border-radius:6px;background:${PLAYER_COLORS.toast};color:${PLAYER_COLORS.icon};font:500 15px/1.3 Roboto,Arial,sans-serif;pointer-events:none;opacity:0;transition:opacity .15s}
#${TOAST_ID}.vr-show{opacity:1}
@media (prefers-reduced-motion:reduce){#${PLAYER_BUTTON_ID} .vr-tip,#${TOAST_ID}{transition:none}}
`;

export interface PlayerButtonOptions {
  onToggle: () => void;
  /** Cada cuánto se comprueba que el botón sigue en la barra (YouTube la rehace al navegar). */
  checkEveryMs?: number;
}

export class PlayerButton {
  readonly #doc: Document;
  readonly #button: HTMLButtonElement;
  readonly #tip: HTMLSpanElement;
  readonly #icon: HTMLSpanElement;
  readonly #timer: ReturnType<typeof setInterval>;
  #toastTimer: ReturnType<typeof setTimeout> | undefined;
  #enabled = false;

  constructor(doc: Document, opts: PlayerButtonOptions) {
    this.#doc = doc;
    const button = doc.createElement('button');
    button.id = PLAYER_BUTTON_ID;
    button.type = 'button';
    button.className = 'ytp-button';
    button.addEventListener('click', (e) => {
      e.stopPropagation(); // que el reproductor no lo tome como clic de pausa
      opts.onToggle();
    });
    this.#icon = doc.createElement('span');
    this.#icon.style.cssText = 'display:block;width:36px;height:36px;pointer-events:none';
    this.#tip = doc.createElement('span');
    this.#tip.className = 'vr-tip';
    this.#tip.setAttribute('aria-hidden', 'true'); // el nombre accesible ya es aria-label
    button.append(this.#icon, this.#tip);
    this.#button = button;
    this.setEnabled(false);
    this.#mount();
    this.#timer = setInterval(() => this.#mount(), opts.checkEveryMs ?? 1_000);
  }

  get element(): HTMLButtonElement {
    return this.#button;
  }

  setEnabled(enabled: boolean): void {
    this.#enabled = enabled;
    const action = enabled ? t('player.turnOff') : t('player.turnOn');
    this.#button.setAttribute('aria-pressed', String(enabled));
    this.#button.setAttribute('aria-label', action);
    this.#button.dataset.state = enabled ? 'on' : 'off';
    this.#tip.textContent = action;
    this.#icon.innerHTML = enabled ? ICON_ON : ICON_OFF;
  }

  get enabled(): boolean {
    return this.#enabled;
  }

  /** Aviso breve sobre el vídeo; también se anuncia a lectores de pantalla. */
  announce(text: string, durationMs = 1_800): void {
    const player = this.#doc.querySelector<HTMLElement>(SELECTORS.player);
    if (!player) return;
    let toast = this.#doc.getElementById(TOAST_ID);
    if (!toast) {
      toast = this.#doc.createElement('div');
      toast.id = TOAST_ID;
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
    }
    if (toast.parentElement !== player) player.append(toast);
    toast.textContent = text;
    toast.classList.add('vr-show');
    clearTimeout(this.#toastTimer);
    this.#toastTimer = setTimeout(() => toast.classList.remove('vr-show'), durationMs);
  }

  dispose(): void {
    clearInterval(this.#timer);
    clearTimeout(this.#toastTimer);
    this.#button.remove();
    this.#doc.getElementById(TOAST_ID)?.remove();
    this.#doc.getElementById(STYLE_ID)?.remove();
  }

  /** Inserta el botón justo antes del de subtítulos (CC), si aún no está ahí. */
  #mount(): void {
    const cc = this.#doc.querySelector<HTMLElement>(`${SELECTORS.player} ${SELECTORS.ccButton}`);
    if (!cc?.parentElement) return;
    if (!this.#doc.getElementById(STYLE_ID)) {
      const style = this.#doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      (this.#doc.head ?? this.#doc.documentElement).append(style);
    }
    if (this.#button.nextElementSibling !== cc) cc.before(this.#button);
  }
}
