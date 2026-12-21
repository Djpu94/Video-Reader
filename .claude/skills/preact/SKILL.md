---

name: preact
description: Convenciones de componentes, hooks y estado en Preact 11 para popup, página de opciones y futuros paneles de Lee YouTube. Úsala al escribir o revisar .tsx, hooks (use-*.ts), formularios, listas o estado de UI. Keywords: Preact, JSX, hooks, useState, useEffect, component, props, accessibility, view/container.
---

# Preact

## Estructura vigente

- **Vista pura + contenedor**: `PopupView.tsx` / `OptionsView.tsx` reciben todo por props
  (testeables sin navegador); `App.tsx` conecta hooks (`useSettings`, `useTabState`,
  `useShortcuts`) y pasa props y callbacks. Repite el patrón.
- Vistas largas → subcomponentes privados con nombre en el mismo archivo (`NowPlaying`,
  `MoreSettings` en el popup) o una sección por archivo (`options/VoiceSection.tsx`).
- Componentes compartidos en `src/lib/ui/components/` (`Switch`, `Slider`, `Select`, `Chip`,
  `StatusPill`, `Toast`, `Notice`, `Modal`). Úsalos antes de crear otro.
- Features de UI agrupadas por dominio: `src/lib/ui/voice/`, `src/lib/ui/translation/`.
- Toda cadena visible pasa por `t('clave')` de `src/lib/i18n` (ver `ui-ux-design`).

## Reglas

### Componentes

- Funciones con nombre `PascalCase`, un componente exportado por archivo (`VoiceCard.tsx`).
  Subcomponentes privados pequeños pueden vivir en el mismo archivo.
- Props con `interface Props { ... }` o `type Props = { ... }`; sin `FC`/`FunctionComponent`.
- Callbacks como `onChange`, `onSelect`, `onPrepare`; datos como sustantivos (`voices`, `status`).
- Variantes semánticas por prop (`tone="danger"`), nunca colores por prop.
- JSX con más de 3 niveles de anidamiento o >~120 líneas → extrae subcomponentes con nombre.

### Estado

- `useState` local; `useReducer` cuando hay transiciones con nombre (abrir/elegir/confirmar).
- **Deriva, no dupliques**: si se calcula de props/estado, calcúlalo en el render
  (`deriveStatus(tabState, settings)` en `src/lib/ui/status.ts`).
- Estado compartido de ajustes → `useSettings` (escrituras optimistas, debounce, `saveState`).
  Estado de la pestaña → `useTabState`. Eventos del bus `ui/*` → `onUiMessage(type, cb)`.
- Barras deslizantes de ajustes → `{...USER_RANGES.speed}` + `{...sliderHandlers('speed', onUpdate)}`
  (`use-settings.ts`): mismo rango y misma escritura diferida en popup y opciones.
- No hay `@preact/signals` en el proyecto: no lo añadas sin un caso que los hooks no resuelvan.
- No crees stores globales para estado que vive solo en una pantalla.

### Efectos

- `useEffect` **solo** para sincronizar con el exterior (bus, storage, timers, `speechSynthesis`).
  Siempre devuelve la limpieza (`return () => unsubscribe()`).
- Un efecto por suscripción; dependencias completas y honestas.
- Nada de `useEffect` que reacciona a un estado para hacer lo que debería hacer un `onClick`.
- Async en efectos: flag de cancelación o `AbortController` para no hacer `setState` tras desmontar.
- `useMemo`/`useCallback` solo con una medición o una identidad que importe (dependencia de efecto).

### Componentes sin acceso al navegador

- Vistas y componentes **no** llaman a `browser.*` ni a `sendMessage`: lo hacen hooks o el contenedor.
  Así los tests de vista no necesitan fake-browser.

### Listas y formularios

- `key` estable (id de voz, id de cue), nunca el índice.
- Controles nativos (`<button>`, `<input type="range">`, `<select>`) envueltos por los componentes
  compartidos; cada control con `<label>` asociado o `aria-label`.
- Enlaces que actúan como botones son `<button>`; los `<a>` llevan `href` real.

### Accesibilidad mínima

- Foco visible (lo dan los tokens), orden de tabulación lógico, `Escape` cierra modales,
  `aria-live="polite"` para estados que cambian (progreso de descarga, "Leyendo…").
- Iconos decorativos `aria-hidden="true"`; botones solo-icono con `aria-label`.

## Ejemplo de vista

```tsx
interface Props {
  status: TranslationStatus;
  target: TargetLang;
  onToggle(enabled: boolean): void;
}

export function TranslateControl({ status, target, onToggle }: Props) {
  const label = t('translate.label', { lang: languageName(target) });
  return <Switch label={label} checked={status.enabled} onChange={onToggle} />;
}
```

## Anti-patrones

- Estado derivado guardado en otro `useState` y sincronizado con un efecto.
- Componentes que llaman a `chrome.*` directamente.
- Estilos inline con colores o px crudos (usa clases y tokens `--vr-*`).
- `dangerouslySetInnerHTML` con texto de subtítulos (XSS).

## Checklist

- [ ] Vista testeable sin navegador (props in, callbacks out).
- [ ] Textos por `t()`; ni una cadena literal visible.
- [ ] Teclado y lector de pantalla: label, foco, `Escape`.
- [ ] Test de componente para cada estado (ver `testing-strategy`).

## Legibilidad

El JSX debe leerse como la UI que describe. Si hay que leer lógica para entender qué se pinta,
esa lógica va a una función pura o a un hook con nombre.
