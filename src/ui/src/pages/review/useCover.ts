import { type RefObject, useEffect } from "react";
import { useModal } from "../../hooks/useModal";

/** For what is open over the page: Esc closes it, Tab stays in it, and the focus is in it until it
 * goes, then back where it was. */
export function useCover(panel: RefObject<HTMLElement | null>, onClose: () => void): void {
  useModal(panel, onClose);
  useEffect(() => {
    const opener = document.activeElement;
    panel.current?.focus({ preventScroll: true });
    return () => {
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, [panel]);
}
