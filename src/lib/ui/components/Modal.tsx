import type { ComponentChildren } from 'preact';
import { useEffect, useId, useRef } from 'preact/hooks';
import { t } from '../../i18n';
import { Icon } from './Icon';

export interface ModalProps {
  open: boolean;
  title: string;
  /** Línea de apoyo bajo el título. */
  subtitle?: string;
  onClose: () => void;
  children: ComponentChildren;
  testId?: string;
}

/**
 * Diálogo modal con `<dialog>` nativo: atrapa el foco, Esc cierra y el foco vuelve al botón
 * que lo abrió.
 */
export function Modal({ open, title, subtitle, onClose, children, testId }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const id = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      opener.current = document.activeElement;
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    } else if (!open && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
      (opener.current as HTMLElement | null)?.focus?.();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      class="vr-modal"
      aria-labelledby={`${id}-title`}
      data-testid={testId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div class="vr-modal-body">
        <header class="vr-modal-head">
          <div>
            <h2 id={`${id}-title`}>{title}</h2>
            {subtitle && <p class="vr-modal-sub">{subtitle}</p>}
          </div>
          <button
            type="button"
            class="vr-icon-btn"
            aria-label={t('voice.picker.close')}
            onClick={onClose}
          >
            <Icon name="close" size={18} />
          </button>
        </header>
        {open && children}
      </div>
    </dialog>
  );
}
