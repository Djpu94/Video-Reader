import { useCallback, useEffect, useRef, useState } from 'preact/hooks';

export interface ToastMessage {
  text: string;
  tone?: 'info' | 'success' | 'error';
}

/** Aviso breve que se oculta solo. Siempre en el DOM (región viva) para que se anuncie. */
export function Toast({ message }: { message: ToastMessage | null }) {
  return (
    <div
      class={`vr-toast ${message ? 'vr-toast-show' : ''} vr-toast-${message?.tone ?? 'info'}`}
      role="status"
      aria-live="polite"
      data-testid="toast"
    >
      {message?.text ?? ''}
    </div>
  );
}

export function useToast(durationMs = 2_500) {
  const [message, setMessage] = useState<ToastMessage | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const show = useCallback(
    (text: string, tone: ToastMessage['tone'] = 'info') => {
      clearTimeout(timer.current);
      setMessage({ text, tone });
      timer.current = setTimeout(() => setMessage(null), durationMs);
    },
    [durationMs],
  );
  useEffect(() => () => clearTimeout(timer.current), []);
  return { message, show };
}
