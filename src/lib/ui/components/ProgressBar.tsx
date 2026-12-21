export interface ProgressBarProps {
  /** 0..1 */
  value: number;
  /** Nombre accesible: qué está avanzando. */
  label: string;
}

/** Barra de avance accesible (descargas de idiomas y de voces). */
export function ProgressBar({ value, label }: ProgressBarProps) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div
      class="vr-progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <span style={{ width: `${percent}%` }} />
    </div>
  );
}
