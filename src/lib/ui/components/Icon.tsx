/*
 * Iconos de Vozía: trazo de 1,5 px sobre una rejilla de 24, extremos redondeados. Siempre
 * decorativos (`aria-hidden`): el nombre accesible lo pone el botón o el texto de al lado.
 */

const PATHS = {
  /** Bocadillo con ondas: el glifo del isotipo. */
  logo: 'M4.5 4.5h9a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3H10l-4 3.5v-3.5H4.5a3 3 0 0 1-3-3v-5a3 3 0 0 1 3-3zM6 9.5v1.5M9 8v4.5M12 9v2.5M19.5 8v5M22.5 9.5v2',
  subtitles:
    'M3.5 5.5h17a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-17a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1zM6 14.5h5M13 14.5h5M6 11h8',
  noSubtitles:
    'M3.5 5.5h17a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-17a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1zM6 14.5h5M13 14.5h5M3 3l18 18',
  warning: 'M12 4 2.8 19.5h18.4L12 4zM12 10v4.5M12 17.2v.1',
  ad: 'M3.5 5.5h17a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-17a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1zM10 9.5v5l4.5-2.5-4.5-2.5z',
  waves: 'M4 10v4M8 7v10M12 4v16M16 8v8M20 10.5v3',
  transcript: 'M5 3.5h10l4 4v13H5zM15 3.5v4h4M8 11h8M8 14.5h8M8 18h5',
  settings: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
  star: 'm12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z',
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8.5 5.5v13M15.5 5.5v13',
  close: 'M6 6l12 12M18 6 6 18',
  search: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5 20 20',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  arrowUp: 'M12 19V5M6 11l6-6 6 6',
  arrowDown: 'M12 5v14M6 13l6 6 6-6',
  download: 'M12 4v11M7 10l5 5 5-5M5 19.5h14',
  upload: 'M12 15V4M7 9l5-5 5 5M5 19.5h14',
  shield: 'M12 3.5 19 6v5.5c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6z',
  translate:
    'M4 5.5h9M8.5 4v1.5M6 5.5c.5 3 2.5 5.5 5.5 7M11 5.5c-.6 3.4-3 6.4-6.5 8M13 20l3.5-8 3.5 8M14.2 17.5h4.6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
} as const;

export type IconName = keyof typeof PATHS;

/** Iconos rellenos (estrella marcada, reproducir). */
const FILLED: ReadonlySet<IconName> = new Set(['play']);

export interface IconProps {
  name: IconName;
  size?: number;
  /** Relleno con el color del texto (p. ej. la estrella de favorita marcada). */
  filled?: boolean;
  class?: string;
}

export function Icon({ name, size = 20, filled = false, class: className }: IconProps) {
  const isFilled = filled || FILLED.has(name);
  return (
    <svg
      class={className ? `vr-icon ${className}` : 'vr-icon'}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill={isFilled ? 'currentColor' : 'none'}
      stroke="currentColor"
      stroke-width={size <= 16 ? 2 : 1.5}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

export interface IsotypeProps {
  /** Lado en px: 24 (cabeceras), 32, 48 o 72 (bienvenida). */
  size?: number;
}

/** Isotipo de Vozía: cuadrado teal redondeado con el bocadillo en blanco. */
export function Isotype({ size = 28 }: IsotypeProps) {
  return (
    <span
      class="vr-isotype"
      aria-hidden="true"
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: `${Math.round(size * 0.27)}px`,
      }}
    >
      <Icon name="logo" size={Math.round(size * 0.68)} />
    </span>
  );
}
