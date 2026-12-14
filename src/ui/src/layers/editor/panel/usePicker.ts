import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { useMenuDismiss } from "../../../hooks/useMenuDismiss";

export function usePicker(height: number, width = 300) {
  const root = useRef<HTMLSpanElement>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const dismiss = useCallback(() => setPosition(null), []);
  const close = () => {
    dismiss();
    anchor.current?.focus();
  };
  useMenuDismiss(position !== null, root, dismiss);
  useEffect(() => {
    if (!position) return;
    const scrolled = (event: Event) => {
      if (!(event.target instanceof Node) || !root.current?.contains(event.target)) dismiss();
    };
    window.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", dismiss);
    return () => {
      window.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [position, dismiss]);
  const toggle = () => {
    if (position) return close();
    const rect = anchor.current?.getBoundingClientRect();
    if (!rect) return;
    const h = Math.min(height, window.innerHeight - 16);
    const w = Math.min(width, window.innerWidth - 16);
    setPosition({
      position: "fixed",
      width: w,
      maxHeight: h,
      top:
        rect.bottom + 6 + h <= window.innerHeight - 8
          ? rect.bottom + 6
          : Math.max(8, rect.top - 6 - h),
      left: Math.max(8, Math.min(rect.right - w, window.innerWidth - w - 8)),
    });
  };
  return { root, anchor, position, close, dismiss, toggle };
}
