import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/** Closes an open menu or popover on a press outside `rootRef` or on Escape. `close` should be
 * stable (a state setter or a `useCallback`). */
export function useMenuDismiss(
  open: boolean,
  rootRef: RefObject<HTMLElement | null>,
  close: () => void,
) {
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) close();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, rootRef, close]);
}

/** An open flag for a menu inside `root`, closed by `useMenuDismiss`. */
export function useMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useMenuDismiss(open, root, close);
  return { open, setOpen, close, root };
}
