import { useCallback, useLayoutEffect, useRef } from "react";

/** A press this soon after the page changed was meant for what was there before. */
const SETTLED_MS = 450;

/** Whether the page has stood still long enough for a press to be meant for what is under it.
 * `look` is another text whenever something else to press takes a place. */
export function useSettled(look: string) {
  const since = useRef(0);
  const settle = useCallback(() => {
    since.current = performance.now();
  }, []);
  useLayoutEffect(settle, [look, settle]);
  const isSettled = (ms = SETTLED_MS) => performance.now() - since.current >= ms;
  return {
    isSettled,
    /** The wait begins again. */
    settle,
    /** Does it if it is, and begins the wait again. */
    once: (act: () => void) => {
      if (!isSettled()) return;
      settle();
      act();
    },
  };
}
