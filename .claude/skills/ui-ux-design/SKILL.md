---

name: ui-ux-design
description: UI/UX de Lee YouTube — tokens de diseño (claro/oscuro), accesibilidad WCAG 2.2 AA, copy en español llano, estados de interfaz y patrones del popup, la página de opciones y el botón del reproductor. Úsala al diseñar, maquetar o revisar cualquier cambio visual o de texto. Keywords: UI, UX, design tokens, CSS variables, WCAG, accessibility, contrast, focus, dark mode, copy, empty state, error state, i18n.
---

# UI/UX y diseño

## Fuentes de verdad

- **Tokens**: `src/lib/ui/tokens.css` (variables `--vr-*`, claro por defecto y oscuro con
  `prefers-color-scheme`). Componentes: `src/lib/ui/components.css`; base: `src/lib/ui/base.css`.
- **Textos**: `src/lib/i18n/es.ts` vía `t()`; formateadores `formatSpeed`, `formatPercent`,
  `formatMs`, `languageName`… en `src/lib/i18n/index.ts`.
- **Estados**: `deriveStatus()` en `src/lib/ui/status.ts`.

## Tokens (resumen)

Sistema de diseño **Vozía** (primario teal, acento coral; sigue el tema del sistema).

| Rol | Claro | Oscuro |
|---|---|---|
| Fondo / superficie / superficie 2 | `--vr-bg` #F7F8FA / `--vr-surface` #FFF / `--vr-surface-soft` #F1F3F6 | #0F1216 / #171B21 / #1F242B |
| Texto / secundario | `--vr-text` #1B1F24 / `--vr-muted` #5B6470 | #E8EAED / #A3ACB8 |
| Primario texto / relleno / fondo suave | `--vr-accent` #0B6665 / `--vr-accent-fill` #0E7C7B / `--vr-accent-soft` #E3F2F1 | #5CC9C7 / #3DB5B3 (texto #0F1216) / #12302F |
| Acento cálido (favoritas) | `--vr-warm` · `--vr-warm-soft` · `--vr-warm-text` | (pares propios) |
| OK · aviso · neutro · info · peligro | `--vr-ok-*` · `--vr-warn-*` · `--vr-neutral-*` · `--vr-chip-*` · `--vr-danger-*` | (pares propios) |
| Bordes | `--vr-border` #E3E6EB · `--vr-border-strong` #CDD2D9 · `--vr-control` #8A939F (3:1, campos e interruptor apagado) | #2A3038 · #3A414B · #6B7480 |
| Foco | `--vr-focus` = primario, contorno 3 px + 2 px de separación | — |
| Radios | `--vr-radius-sm` 10 · `--vr-radius` 14 · `--vr-radius-lg` 18 · píldoras 999 px | — |
| Tipografía | `--vr-font` Inter (variable, empaquetada en `src/lib/ui/fonts`, OFL) | — |

Escala de texto: 11 (rótulo `.vr-cap`, mayúsculas) / 12 (ayudas) / 14 (base) / 16 / 20 / 28 px
(títulos 600). Rejilla de 8 px. Botones 44 px (36 px `vr-btn-sm`), botón de icono 40 px,
interruptor 52×32 con marca ✓ al encenderse. Iconos de trazo 1,5 px: `Icon` / `Isotype` en
`src/lib/ui/components/Icon.tsx`.

**Ojo:** Chrome aplica a las páginas de extensión `body { font: 75% "Segoe UI" }`; la fuente y el
tamaño base se fijan en `body` (base.css), no solo en `:root`.

### Reglas de tokens

- **Sin hex ni rgb crudos en componentes**: siempre `var(--vr-*)`. Un color nuevo ⇒ token nuevo en
  ambos temas con su par de contraste comprobado.
- Los pares texto/fondo se definen juntos (`--vr-danger-text` sobre `--vr-danger-bg`); no mezcles pares.
- Props semánticas (`tone="danger"`, `variant="primary"`), nunca de color.

## Accesibilidad (WCAG 2.2 AA)

- Contraste ≥ 4,5:1 en texto normal, ≥ 3:1 en texto grande y en bordes de controles; en **claro y oscuro**.
- **Nunca solo color**: estado = color + texto (+ icono). `StatusPill` muestra punto **y** etiqueta.
- Foco visible siempre (`:focus-visible` con `--vr-focus`, ≥ 2 px de contorno y separación).
- Objetivos ≥ 24×24 px (mínimo AA 2.2); 44 px en acciones principales.
- Todo con teclado: orden lógico, `Escape` cierra modales y devuelve el foco al disparador.
- Labels visibles; el placeholder no es un label. Botones solo-icono con `aria-label`.
- `aria-live="polite"` para cambios de estado (leyendo, descargando 42 %); `role="progressbar"` con
  `aria-valuenow`.
- `prefers-reduced-motion`: sin animaciones de desplazamiento; transiciones ≤ 150 ms.
- El botón del reproductor (`youtube/player-button.ts`) respeta el estilo de YouTube y tiene
  `aria-label` y `aria-pressed`.

## Copy

- Español llano, segunda persona, frases cortas: "Te leo los subtítulos al ritmo del vídeo".
- Sin jerga técnica: "subtítulos automáticos" (no "ASR"), "voz del sistema" (no "speechSynthesis"),
  "descargar idioma" (no "modelo Bergamot").
- Números con formateadores (`1,25×`, `42 %`, `+300 ms`), nunca concatenando.
- Toda cadena visible pasa por `t()`; claves nuevas en `es.ts` con nombre por área (ver `naming-conventions`).

## Estados (cada uno con una acción siguiente)

| Estado             | Ejemplo de copy                              | Acción                            |
| ------------------ | -------------------------------------------- | --------------------------------- |
| Sin vídeo          | "Abre un vídeo de YouTube"                   | —                                 |
| Sin subtítulos     | "Este vídeo no tiene subtítulos"             | Explicar alternativas             |
| Cargando           | "Buscando subtítulos…"                       | (ninguna, con progreso si existe) |
| Listo / pausado    | "Subtítulos listos"                          | Reproducir                        |
| Leyendo            | "Leyendo · frase actual"                     | Pausar                            |
| Error              | Qué pasó + qué hacer                         | Reintentar / abrir ajustes        |
| Descargando idioma | "Descargando francés… 42 %"                  | Cancelar                          |
| Sin conexión       | "Funciona sin conexión con lo ya descargado" | —                                 |

## Patrones de pantalla

- **Popup (360 px)**: una acción primaria (interruptor "Leer en voz alta"), estado debajo, luego
  voz/velocidad/idioma/traducción. Sin navegación anidada; lo avanzado va a opciones.
- **Opciones**: secciones con título ("Voz y lectura", "Sincronización", "Traducción"), cada ajuste
  con label, descripción corta y valor actual. Guardado automático con indicación discreta.
- **Modal de voces**: lista con muestra de voz, favorito y búsqueda; `Escape` y foco atrapado.
- Cambios de velocidad/voz deben **oírse en < 1 s** (reinicio del cue actual).

## Revisión visual

- [ ] Claro y oscuro revisados; axe sin violaciones (E2E `ui.spec.ts`).
- [ ] Teclado solo: se llega a todo y el foco se ve.
- [ ] Ningún texto literal fuera de `t()`; ningún color fuera de tokens.
- [ ] Cada estado nuevo tiene copy, acción y test de componente.

## Legibilidad

La UI explica el estado sin que el usuario interprete un icono, y el CSS se lee por roles
(`--vr-danger-text`), no por colores. Si para entender una pantalla hay que leer el código, falta un texto.
