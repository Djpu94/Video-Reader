import type { Notice as NoticeModel } from '../status';

export interface NoticeProps {
  notice: NoticeModel;
  onAction?: (action: NonNullable<NoticeModel['action']>) => void;
  actionLabel?: string;
  busy?: boolean;
}

/** Aviso de estado: discreto (una línea), informativo o de error con acción. */
export function Notice({ notice, onAction, actionLabel, busy }: NoticeProps) {
  const action = notice.action;
  return (
    <div class={`vr-notice vr-notice-${notice.tone}`} data-testid="notice" data-tone={notice.tone}>
      <p class="vr-notice-title">{notice.title}</p>
      {notice.body && <p class="vr-notice-body">{notice.body}</p>}
      {action && onAction && (
        <button
          type="button"
          class="vr-btn vr-btn-primary"
          disabled={busy}
          onClick={() => onAction(action)}
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
