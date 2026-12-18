import type { ComponentChildren } from 'preact';

export interface ChipProps {
  tone?: 'info' | 'neutral' | 'accent';
  children: ComponentChildren;
  testId?: string;
}

/** Etiqueta pequeña de solo lectura (tipo de pista, calidad de voz...). */
export function Chip({ tone = 'info', children, testId }: ChipProps) {
  return (
    <span class={`vr-chip vr-chip-${tone}`} data-testid={testId}>
      {children}
    </span>
  );
}
