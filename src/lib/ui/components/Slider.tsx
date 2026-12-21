import { useId } from 'preact/hooks';

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** Mientras se arrastra (también con flechas del teclado). */
  onInput: (value: number) => void;
  /** Al soltar: valor definitivo. */
  onCommit?: (value: number) => void;
  format: (value: number) => string;
  /** Marcas bajo la barra (con su etiqueta). */
  ticks?: readonly number[] | undefined;
  hint?: string;
  disabled?: boolean;
  testId?: string;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Barra deslizante nativa con etiqueta, valor visible (`<output>`) y valor hablado legible. */
export function Slider({
  label,
  value,
  min,
  max,
  step,
  onInput,
  onCommit,
  format,
  ticks,
  hint,
  disabled = false,
  testId,
}: SliderProps) {
  const id = useId();
  const shown = clamp(value, min, max);
  const pct = (v: number) => ((clamp(v, min, max) - min) / (max - min)) * 100;
  const read = (e: Event) => Number((e.currentTarget as HTMLInputElement).value);
  return (
    <div class="vr-slider">
      <div class="vr-slider-head">
        <label for={id}>{label}</label>
        <output for={id} class="vr-slider-value">
          {format(shown)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={shown}
        disabled={disabled}
        aria-valuetext={format(shown)}
        aria-describedby={hint ? `${id}-hint` : undefined}
        data-testid={testId}
        style={{ '--vr-fill': `${pct(shown)}%` }}
        onInput={(e) => onInput(read(e))}
        onChange={(e) => onCommit?.(read(e))}
      />
      {ticks && (
        <div class="vr-ticks" aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick} style={{ left: `${pct(tick)}%` }}>
              {format(tick)}
            </span>
          ))}
        </div>
      )}
      {hint && (
        <p id={`${id}-hint`} class="vr-hint">
          {hint}
        </p>
      )}
    </div>
  );
}
