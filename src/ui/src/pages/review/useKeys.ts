import { type MouseEvent, useEffect, useEffectEvent } from "react";

/** What each key does, by `KeyboardEvent.key`, with letters in lower case. */
export type Keys = Readonly<Record<string, () => void>>;

/** A video has keys for its own controls. */
const FIELD = "textarea, input, select, [contenteditable], video";
const PRESSABLE = "button, a, summary";
/** Those that go on for as long as they are held down. */
const REPEATS = /^(ArrowLeft|ArrowRight|[jk])$/i;

const on = (event: KeyboardEvent, what: string) =>
  event.target instanceof Element && event.target.closest(what) !== null;

const inField = (event: KeyboardEvent) => on(event, FIELD);

/** The press belongs to the browser, to the field or button that has the focus, or to a press
 * already made. */
function isAnothers(event: KeyboardEvent): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey || inField(event)) return true;
  if (event.repeat && !REPEATS.test(event.key)) return true;
  return /^( |Enter)$/.test(event.key) && on(event, PRESSABLE);
}

/** The keys of the page while it shows, wherever the focus is but in a field. A key held with
 * Ctrl, Alt or ⌘ is the browser's, and Enter and Space on a focused button or link press that.
 * Something that covers the page takes its keys away by giving a map without them. */
export function useKeys(keys: Keys): void {
  const press = useEffectEvent((event: KeyboardEvent) => {
    // A browser presses a focused button again for each repeat of a held Enter.
    if (event.repeat && event.key === "Enter" && !inField(event)) event.preventDefault();
    if (event.defaultPrevented || isAnothers(event)) return;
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

/** Keeps a click from leaving the button focused, so Enter goes on meaning the main button. For the
 * page's `onMouseDown`. */
export function keepEnterFree(event: MouseEvent): void {
  if (!(event.target instanceof Element) || !event.target.closest("button")) return;
  event.preventDefault();
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}
