import { ClockCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ClockCounterClockwise";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";

/** How far a swipe to the right travels before it closes the drawer. */
const SWIPE_CLOSE = 72;

/** A phone's timeline: a button that slides the order's timeline in from the right, over the
 * page. The backdrop, Escape, the close button or a swipe to the right puts it away. */
export function TimelineDrawer({ count, children }: { count: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const start = useRef<number | null>(null);
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    close.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const down = (event: PointerEvent) => {
    start.current = event.clientX;
  };
  const up = (event: PointerEvent) => {
    if (start.current !== null && event.clientX - start.current > SWIPE_CLOSE) setOpen(false);
    start.current = null;
  };

  return (
    <>
      <button type="button" className="btn btn-secondary ox-tl-open" onClick={() => setOpen(true)}>
        <ClockCounterClockwiseIcon aria-hidden="true" />
        Timeline
        <span className="ox-tl-open__count">{count}</span>
      </button>
      {open && (
        <div className="ox-drawer" role="presentation" onClick={() => setOpen(false)}>
          <div
            className="ox-drawer__panel"
            role="dialog"
            aria-modal="true"
            aria-label="Timeline"
            onClick={(event) => event.stopPropagation()}
            onPointerDown={down}
            onPointerUp={up}
          >
            <button
              ref={close}
              type="button"
              className="ox-drawer__close"
              aria-label="Close the timeline"
              onClick={() => setOpen(false)}
            >
              <XIcon aria-hidden="true" />
            </button>
            {children}
          </div>
        </div>
      )}
    </>
  );
}
