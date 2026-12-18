import type { ComponentChildren } from 'preact';
import { useId } from 'preact/hooks';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  /** Algo junto al selector (p. ej. un Chip). */
  aside?: ComponentChildren;
  testId?: string;
}

/** Selector nativo con etiqueta visible. */
export function Select({ label, value, options, onChange, disabled, aside, testId }: SelectProps) {
  const id = useId();
  return (
    <div class="vr-select">
      <label for={id}>{label}</label>
      <div class="vr-select-row">
        <select
          id={id}
          value={value}
          disabled={disabled}
          data-testid={testId}
          onChange={(e) => onChange(e.currentTarget.value)}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        {aside}
      </div>
    </div>
  );
}
