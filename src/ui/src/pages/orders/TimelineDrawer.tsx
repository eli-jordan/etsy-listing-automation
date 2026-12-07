import { ClockCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ClockCounterClockwise";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { usePhoneModal } from "../../phone/usePhoneModal";
import { useSheetDrag, useSwipeToOpenSheet } from "../../phone/useSheetDrag";

function TimelineSheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  usePhoneModal(panel, { onClose });
  useSheetDrag(panel, { direction: "right", onDismiss: onClose });

  useEffect(() => {
    close.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div className="ox-drawer" role="presentation" onClick={onClose}>
      <div
        ref={panel}
        className="ox-drawer__panel"
        role="dialog"
        aria-modal="true"
        aria-label="Timeline"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          ref={close}
          type="button"
          className="ox-drawer__close"
          aria-label="Close the timeline"
          onClick={onClose}
        >
          <XIcon aria-hidden="true" />
        </button>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function TimelineDrawer({
  count,
  orderPage,
  children,
}: {
  count: number;
  orderPage: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const show = () => {
    trigger.current?.focus({ preventScroll: true });
    setOpen(true);
  };
  const dismiss = useCallback(() => setOpen(false), []);
  useSwipeToOpenSheet(orderPage, show, !open);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="btn btn-secondary ox-tl-open"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={show}
      >
        <ClockCounterClockwiseIcon aria-hidden="true" />
        Timeline
        <span className="ox-tl-open__count">{count}</span>
      </button>
      {open && <TimelineSheet onClose={dismiss}>{children}</TimelineSheet>}
    </>
  );
}
