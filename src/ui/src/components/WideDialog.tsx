import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { type ReactNode, useEffect, useRef } from "react";
import { useModalKeys } from "./useModalKeys";
import "./WideDialog.css";

/** A tool over most of the screen, the page dimmed behind it: the order page's Design editor
 * and Mockup, and the Customisation tab's proof mockup. Escape, the backdrop, the close button
 * and Done all close it; changes inside save as they are made, unless a `footer` of the
 * caller's own commits them. */
export function WideDialog({
  title,
  meta,
  footer,
  onClose,
  children,
}: {
  title: string;
  /** A muted line beside the title, such as the order's facts. */
  meta?: ReactNode;
  /** The footer's buttons, in place of Done. */
  footer?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useModalKeys(dialog, onClose);
  useEffect(() => close.current?.focus(), []);
  return (
    <div className="wide-dialog-root">
      <div className="modal-backdrop" onClick={onClose} />
      <div className="wide-dialog" role="dialog" aria-modal="true" aria-label={title} ref={dialog}>
        <div className="wide-dialog__head">
          <h2>{title}</h2>
          {meta !== undefined && <span className="wide-dialog__meta">{meta}</span>}
          <button
            type="button"
            className="wide-dialog__close"
            aria-label="Close"
            onClick={onClose}
            ref={close}
          >
            <XIcon aria-hidden="true" />
          </button>
        </div>
        <div className="wide-dialog__body">{children}</div>
        <div className="wide-dialog__foot">
          {footer ?? (
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
