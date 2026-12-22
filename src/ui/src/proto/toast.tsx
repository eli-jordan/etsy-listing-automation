/* eslint-disable react-refresh/only-export-components -- throwaway prototype, never merged */
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
type T = { id: number; text: ReactNode; undo?: () => void; key?: string } | null;
let now: T = null;
let n = 0;
const subs = new Set<() => void>();
const set = (t: T) => {
  now = t;
  subs.forEach((s) => s());
};
export function toast(text: ReactNode, undo?: () => void) {
  set({ id: ++n, text, ...(undo ? { undo } : {}) });
}
export function Toaster() {
  const t = useSyncExternalStore(
    (s) => (subs.add(s), () => subs.delete(s)),
    () => now,
  );
  useEffect(() => {
    if (!t) return;
    const timer = setTimeout(() => now?.id === t.id && set(null), 5000);
    const key = (e: KeyboardEvent) => {
      if (
        e.key.toLowerCase() === "z" &&
        t.undo &&
        !(e.target as Element).closest("input,textarea")
      ) {
        t.undo();
        set(null);
      }
    };
    window.addEventListener("keydown", key);
    return () => (clearTimeout(timer), window.removeEventListener("keydown", key));
  }, [t]);
  if (!t) return null;
  return createPortal(
    <div className="px-toast" role="status" key={t.id}>
      <span>{t.text}</span>
      {t.undo && (
        <button type="button" onClick={() => (t.undo?.(), set(null))}>
          Undo <kbd>Z</kbd>
        </button>
      )}
    </div>,
    document.body,
  );
}
