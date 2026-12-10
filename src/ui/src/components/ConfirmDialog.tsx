import type { ReactNode } from "react";
import { Dialog } from "./ui/Dialog";

/** An in-app confirm: `window.confirm` is browser chrome that cannot be styled like the shell.
 * Cancel comes first; `danger` makes the confirm red, for what cannot be undone. */

interface Props {
  title: string;
  confirmLabel: string;
  details?: string;
  children?: ReactNode;
  confirmDisabled?: boolean;
  danger?: boolean;
  className?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  title,
  confirmLabel,
  details,
  children,
  confirmDisabled = false,
  danger = false,
  className = "",
  onConfirm,
  onCancel,
}: Props) {
  return (
    <Dialog title={title} onClose={onCancel} className={`confirm-dialog gap-4 ${className}`}>
      {children}
      {details !== undefined && (
        <details className="border-t border-t-divider pt-2 text-md text-ink-muted [&_summary]:cursor-pointer [&_summary]:text-sm [&_summary]:font-semibold [&_summary]:text-ink-soft [&_p]:m-0 [&_p]:mt-2 [&_p]:leading-[1.45]">
          <summary>Details</summary>
          <p>{details}</p>
        </details>
      )}
      <div className="confirm-dialog__actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className={danger ? "btn btn-danger" : "btn btn-secondary"}
          onClick={onConfirm}
          disabled={confirmDisabled}
          autoFocus
        >
          {confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}
