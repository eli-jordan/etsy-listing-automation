import { useEffect, useEffectEvent } from "react";

/** What each key does, by `KeyboardEvent.key`, with letters in lower case. */
export type Keys = Readonly<Record<string, () => void>>;

const FIELD = "textarea, input, select, [contenteditable]";
const PRESSABLE = "button, a, summary";

/** The keys of the page while it shows, wherever the focus is but in a field. A key held with
 * Ctrl, Alt or ⌘ is the browser's, and Enter and Space on a focused button or link press that. */
export function useKeys(keys: Keys): void {
  const press = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const on = event.target instanceof Element ? event.target : null;
    if (on?.closest(FIELD)) return;
    if (/^( |Enter)$/.test(event.key) && on?.closest(PRESSABLE)) return;
    const run = keys[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (run === undefined) return;
    event.preventDefault();
    run();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => press(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);
}
