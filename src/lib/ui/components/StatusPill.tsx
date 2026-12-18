import type { PillTone } from '../status';

export interface StatusPillProps {
  tone: PillTone;
  label: string;
}

/** Pastilla de estado: punto + texto. Es una región `status`: los cambios se anuncian. */
export function StatusPill({ tone, label }: StatusPillProps) {
  return (
    <span
      class={`vr-pill vr-pill-${tone}`}
      role="status"
      data-testid="status-pill"
      data-tone={tone}
    >
      <span class="vr-pill-dot" aria-hidden="true" />
      {label}
    </span>
  );
}
