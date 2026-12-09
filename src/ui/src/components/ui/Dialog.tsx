import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { type ReactNode, useId, useRef } from "react";
import { useModal } from "../../hooks/useModal";
import { SheetGrabber } from "../../phone/SheetGrabber";

/** The one dialog: the page dimmed behind a centred card, a bottom sheet with a grab bar on a
 * phone. `title` heads it (with an x when `closeButton`); a caller with its own heading passes
 * `labelledBy`. While `onClose` is null (work in flight) nothing dismisses it. */
export function Dialog({
  title,
  labelledBy,
  onClose,
  closeButton = false,
  className = "",
  children,
}: {
  title?: string;
  labelledBy?: string;
  onClose: (() => void) | null;
  closeButton?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const titleId = useId();
  const sheet = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  useModal(sheet, onClose);
  return (
    <div
      className="modal-root"
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy ?? titleId}
    >
      <div className="modal-backdrop" onClick={onClose ?? undefined} aria-hidden="true" />
      <div ref={sheet} className={`modal-dialog ${className}`}>
        <SheetGrabber
          sheetRef={sheet}
          onDismiss={onClose}
          {...(title === undefined ? {} : { head })}
        />
        {title !== undefined && (
          <div ref={head} className="modal-dialog__head">
            <h2 id={titleId} className="modal-dialog__title">
              {title}
            </h2>
            {closeButton && onClose !== null && (
              <button type="button" className="btn-icon" aria-label="Close" onClick={onClose}>
                <XIcon aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
