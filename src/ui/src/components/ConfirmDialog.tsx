import { type ReactNode, useEffect, useId, useRef } from "react";
import { SheetGrabber } from "../phone/SheetGrabber";

/** An in-app confirm: `window.confirm` is browser chrome that cannot be
 * styled like the shell. */

interface Props {
  title: string;
  confirmLabel: string;
  details?: string;
  children?: ReactNode;
  confirmDisabled?: boolean;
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
  className,
  onConfirm,
  onCancel,
}: Props) {
  const titleId = useId();
  const sheet = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return (
    <div className="modal-root" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="modal-backdrop" onClick={onCancel} aria-hidden="true" />
      <div
        ref={sheet}
        className={["modal-dialog confirm-dialog gap-4", className].filter(Boolean).join(" ")}
      >
        <SheetGrabber sheetRef={sheet} onDismiss={onCancel} head={head} />
        <h2
          ref={head}
          id={titleId}
          className="font-body font-semibold text-[17px] leading-[1.35] tracking-[0]"
        >
          {title}
        </h2>
        {children}
        {details !== undefined && (
          <details className="border-t border-t-divider pt-2 text-[13px] text-ink-70 [&_summary]:cursor-pointer [&_summary]:text-[12px] [&_summary]:font-semibold [&_summary]:text-ink-60 [&_p]:m-0 [&_p]:mt-2 [&_p]:leading-[1.45]">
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
            className="btn btn-secondary"
            onClick={onConfirm}
            disabled={confirmDisabled}
            autoFocus
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
