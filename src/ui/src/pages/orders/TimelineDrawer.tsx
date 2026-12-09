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
    <div
      className="fixed inset-0 z-[60] animate-[ox-drawer-fade_0.18s_ease-out] bg-[color-mix(in_srgb,var(--color-text)_35%,transparent)] motion-reduce:animate-none"
      role="presentation"
      onClick={onClose}
    >
      <div
        ref={panel}
        className="absolute top-0 right-0 bottom-0 flex w-[min(92vw,420px)] animate-[ox-drawer-in_0.22s_ease-out] flex-col gap-2 bg-bg px-3 pt-4 pb-3 [box-shadow:var(--shadow-lg)] motion-reduce:animate-none"
        role="dialog"
        aria-modal="true"
        aria-label="Timeline"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          ref={close}
          type="button"
          className="absolute top-3 right-3 grid h-[32px] w-[32px] place-items-center rounded-pill p-0 text-[18px] text-text [background:var(--color-neutral-100)] [border:0]"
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
        className="btn btn-secondary ox-tl-open gap-1 self-end"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={show}
      >
        <ClockCounterClockwiseIcon aria-hidden="true" />
        Timeline
        <span className="min-w-[20px] rounded-pill bg-neutral-200 px-[6px] py-0 text-[12px] [font-variant-numeric:tabular-nums]">
          {count}
        </span>
      </button>
      {open && <TimelineSheet onClose={dismiss}>{children}</TimelineSheet>}
    </>
  );
}
