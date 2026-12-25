import { type ReactNode, useId, useRef } from "react";
import { useModal } from "../hooks/useModal";
import { createPortal } from "react-dom";
import { SheetGrabber } from "./SheetGrabber";

/**
 * The phone layout's bottom sheet, for what a desktop shows as a popover, a
 * side panel or an inline row of actions: `ConfirmDialog`'s sheet, with a grab
 * bar and title row that drag it away, and Done unless `done` is false.
 *
 * On `document.body`, so a sheet's drag never reads as a swipe of the page
 * under it (a hero or image pager, a `SwipeReveal` row). `open` hides it rather
 * than unmounting it, so what is inside keeps its state while it is closed.
 */
export function PhoneSheet({
  open = true,
  title,
  onClose,
  onDone = onClose,
  done = true,
  className,
  children,
}: {
  open?: boolean;
  title: string;
  onClose: () => void;
  /** For Done and a press beside the sheet, where they may leave it open. */
  onDone?: () => void;
  done?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useModal(sheet, onClose, open);

  return createPortal(
    <div
      className={open ? "modal-root phone-sheet" : "phone-sheet"}
      role={open ? "dialog" : undefined}
      aria-modal={open ? true : undefined}
      aria-labelledby={open ? titleId : undefined}
      hidden={!open}
    >
      {open && <div className="modal-backdrop" onClick={onDone} aria-hidden="true" />}
      <div
        ref={sheet}
        className={[open ? "modal-dialog phone-sheet__box" : "phone-sheet__box", className]
          .filter(Boolean)
          .join(" ")}
      >
        {open && <SheetGrabber sheetRef={sheet} onDismiss={onClose} head={head} />}
        <div ref={head} className="phone-sheet__head">
          <h2 id={titleId} className="phone-sheet__title">
            {title}
          </h2>
          {done && (
            <button type="button" className="phone-sheet__done" onClick={onDone}>
              Done
            </button>
          )}
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
