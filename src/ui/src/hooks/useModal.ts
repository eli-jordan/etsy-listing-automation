import { type RefObject, useEffect, useEffectEvent } from "react";

const FOCUSABLE =
  'button, select, input, textarea, a[href], summary, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** Open modals, newest last: keys go to the newest only, so Escape closes one at a time. */
const openModals: symbol[] = [];

function nextFocus(at: number, count: number, backwards: boolean): number {
  if (at < 0) return backwards ? count - 1 : 0;
  return (at + (backwards ? -1 : 1) + count) % count;
}

/** A modal's keys: Escape calls `onClose` (none while it is null) and Tab stays inside `box`,
 * or is left alone without one.
 * The phone's back button, scroll lock and drag-to-dismiss come with `SheetGrabber`. */
export function useModal(
  box: RefObject<HTMLElement | null> | null,
  onClose: (() => void) | null,
  enabled = true,
) {
  const close = useEffectEvent(() => onClose?.());
  const dismissible = onClose !== null;
  useEffect(() => {
    if (!enabled) return;
    const me = Symbol("modal");
    openModals.push(me);
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (openModals[openModals.length - 1] !== me) return;
      if (event.key === "Escape") {
        if (!dismissible) return;
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab" || !box?.current) return;
      const focusable = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => !el.hasAttribute("disabled"),
      );
      if (focusable.length === 0) return;
      const at = focusable.indexOf(document.activeElement as HTMLElement);
      event.preventDefault();
      focusable[nextFocus(at, focusable.length, event.shiftKey)]?.focus();
    };
    // On window: a click on non-focusable dialog content leaves focus on body.
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      openModals.splice(openModals.indexOf(me), 1);
    };
  }, [box, enabled, dismissible]);
}
