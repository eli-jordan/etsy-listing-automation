import { type RefObject, useEffect } from "react";

export function useModalKeys(dialog: RefObject<HTMLElement | null>, onCancel: () => void) {
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancel();
        return;
      }
      if (event.key !== "Tab" || !dialog.current) return;
      const focusable = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => !el.hasAttribute("disabled"),
      );
      if (focusable.length === 0) return;
      const at = focusable.indexOf(document.activeElement as HTMLElement);
      const next = nextFocus(at, focusable.length, event.shiftKey);
      event.preventDefault();
      focusable[next]?.focus();
    };
    // On window: a click on non-focusable dialog content leaves focus on body.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [dialog, onCancel]);
}

const FOCUSABLE =
  'button, select, input, textarea, a[href], [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

function nextFocus(at: number, count: number, backwards: boolean): number {
  if (at < 0) return backwards ? count - 1 : 0;
  return (at + (backwards ? -1 : 1) + count) % count;
}
