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
 * Colores de Vozía sobre el reproductor. tokens.css no se carga en la página de YouTube, así que
 * aquí van fijos: glifo blanco, relleno teal al leer (contraste ≥ 3:1 con la barra negra), anillo
 * de foco teal claro y punto ámbar cuando hace falta encender CC.
 */
const PLAYER_COLORS = {
  icon: '#fff',
  idle: 'rgba(255,255,255,.1)',
  hover: 'rgba(255,255,255,.2)',
  active: '#0e7c7b',
  activeHover: '#0b6665',
  focus: '#3db5b3',
  warn: '#e0a100',
  tipBg: '#fff',
  tipText: '#1b1f24',
  toast: 'rgba(15,18,22,.9)',
} as const;

/** El glifo del isotipo (bocadillo con ondas). Igual encendido y apagado: el estado lo da el
 * relleno del botón y `aria-pressed`. */
const ICON = [
  `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="${PLAYER_COLORS.icon}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">`,
  '<path d="M4.5 4.5h9a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3H10l-4 3.5v-3.5H4.5a3 3 0 0 1-3-3v-5a3 3 0 0 1 3-3zM6 9.5v1.5M9 8v4.5M12 9v2.5M19.5 8v5M22.5 9.5v2"/>',
  '</svg>',
].join('');

const FONT = 'Inter,Roboto,Arial,sans-serif';
const B = `#${PLAYER_BUTTON_ID}`;
const CSS = `
${B}{position:relative;display:inline-flex;align-items:center;justify-content:center;vertical-align:top;width:48px;height:100%;padding:0;border:none;background:none;cursor:pointer;outline:none}
${B} .vr-face{display:grid;place-items:center;width:36px;height:36px;border-radius:9px;background:${PLAYER_COLORS.idle};transition:background .12s;pointer-events:none}
${B}:hover .vr-face{background:${PLAYER_COLORS.hover}}
${B}[aria-pressed="true"] .vr-face{background:${PLAYER_COLORS.active}}
${B}[aria-pressed="true"]:hover .vr-face{background:${PLAYER_COLORS.activeHover}}
${B}:focus-visible .vr-face{box-shadow:0 0 0 2px ${PLAYER_COLORS.focus}}
${B} .vr-dot{position:absolute;top:calc(50% - 22px);right:2px;width:9px;height:9px;border-radius:50%;background:${PLAYER_COLORS.warn};box-shadow:0 0 0 2px rgba(0,0,0,.6);display:none}
${B}[data-needs-cc="true"] .vr-dot{display:block}
${B} .vr-tip{position:absolute;bottom:calc(100% + 10px);left:50%;transform:translateX(-50%);white-space:nowrap;padding:7px 12px;border-radius:8px;background:${PLAYER_COLORS.tipBg};color:${PLAYER_COLORS.tipText};font:600 13px/1.3 ${FONT};box-shadow:0 4px 16px rgba(0,0,0,.3);pointer-events:none;opacity:0;transition:opacity .1s}
${B} .vr-tip::after{content:"";position:absolute;top:100%;left:50%;margin-left:-6px;border:6px solid transparent;border-top-color:${PLAYER_COLORS.tipBg}}
${B}:hover .vr-tip,${B}:focus-visible .vr-tip{opacity:1}
#${TOAST_ID}{position:absolute;top:12%;left:50%;transform:translateX(-50%);z-index:70;max-width:80%;padding:8px 14px;border-radius:999px;background:${PLAYER_COLORS.toast};color:${PLAYER_COLORS.icon};font:600 14px/1.3 ${FONT};pointer-events:none;opacity:0;transition:opacity .15s}
#${TOAST_ID}.vr-show{opacity:1}
@media (prefers-reduced-motion:reduce){${B} .vr-tip,${B} .vr-face,#${TOAST_ID}{transition:none}}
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
  readonly #face: HTMLSpanElement;
  readonly #timer: ReturnType<typeof setInterval>;
  #toastTimer: ReturnType<typeof setTimeout> | undefined;
  #enabled = false;
  #needsCc = false;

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
    this.#face = doc.createElement('span');
    this.#face.className = 'vr-face';
    this.#face.innerHTML = ICON;
    const dot = doc.createElement('span');
    dot.className = 'vr-dot';
    this.#tip = doc.createElement('span');
    this.#tip.className = 'vr-tip';
    this.#tip.setAttribute('aria-hidden', 'true'); // el nombre accesible ya es aria-label
    button.append(this.#face, dot, this.#tip);
    this.#button = button;
    this.setEnabled(false);
    this.setNeedsCc(false);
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
  }

  /**
   * Encendido pero sin sonar porque la lectura solo va con CC y está apagado: punto ámbar y la
   * explicación como descripción accesible.
   */
  setNeedsCc(needsCc: boolean): void {
    this.#needsCc = needsCc;
    this.#button.dataset.needsCc = String(needsCc);
    if (needsCc) this.#button.setAttribute('aria-description', t('player.ccOnlyHint'));
    else this.#button.removeAttribute('aria-description');
  }

  get needsCc(): boolean {
    return this.#needsCc;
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
