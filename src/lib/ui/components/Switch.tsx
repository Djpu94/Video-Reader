import { useId } from 'preact/hooks';
import { Icon } from './Icon';

export interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  /** `lg`: el interruptor principal (etiqueta más grande). */
  size?: 'md' | 'lg';
  testId?: string;
}

/** Interruptor accesible: `role="switch"`, nombre = etiqueta visible, descripción enlazada. */
export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  size = 'md',
  testId,
}: SwitchProps) {
  const id = useId();
  return (
    <div class={`vr-switch-row vr-switch-${size}`}>
      <span class="vr-switch-text">
        <label id={`${id}-label`} for={id} class="vr-switch-label">
          {label}
        </label>
        {description && (
          <span id={`${id}-desc`} class="vr-switch-desc">
            {description}
          </span>
        )}
      </span>
      <button
        id={id}
        type="button"
        role="switch"
        class="vr-switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={description ? `${id}-desc` : undefined}
        disabled={disabled}
        data-testid={testId}
        onClick={() => onChange(!checked)}
      >
        {/* Encendido lleva una marca: el estado no depende solo del color. */}
        <span class="vr-switch-knob" aria-hidden="true">
          {checked && <Icon name="check" size={16} />}
        </span>
      </button>
    </div>
  );
}
