import { useEffect, useRef } from "react";
import { afterPaint } from "./paint";
import { picturesLoading, QuietWatch } from "./quiet";
import { report } from "./report";
import { pendingReads } from "./session";
import { openView, wasHiddenSince } from "./start";

export type WaitName =
  | "switch tab"
  | "open picture"
  | "redraw preview"
  | "pick version"
  | "save"
  | "open jump"
  | "next listing";

/** A wait for something a press or an edit asked for, inside a page already open. */
export interface Wait {
  /** The result is rendered: the wait ends once it is painted. */
  done: () => void;
  /** The person moved on, or the result never came. */
  unfinished: () => void;
  /** A newer edit took this one's place, so nobody waits for it: records nothing. */
  replaced: () => void;
}

const nothing = () => undefined;
const UNTIMED: Wait = { done: nothing, unfinished: nothing, replaced: nothing };

/** Reports how the wait ended; null while no page is timed. */
function timed(name: WaitName) {
  const view = openView();
  if (view === undefined) return null;
  const start = performance.now();
  return {
    start,
    ended: (endedAt: number, finished: boolean) =>
      report({
        kind: "wait",
        name,
        view: view.id,
        started_at: performance.timeOrigin + start,
        duration_ms: endedAt - start,
        attributes: {
          page: view.page.pattern,
          // A wait that outlived its page ended for nobody, but the next listing is a page itself.
          finished: finished && (name === "next listing" || openView() === view),
          hidden: wasHiddenSince(start),
        },
      }),
  };
}

export function startWait(name: WaitName): Wait {
  const wait = timed(name);
  if (wait === null) return UNTIMED;
  let over = false;
  const once = (run: () => void) => () => {
    if (over) return;
    over = true;
    run();
  };
  return {
    done: once(() => afterPaint(() => wait.ended(performance.now(), true))),
    unfinished: once(() => wait.ended(performance.now(), false)),
    replaced: once(nothing),
  };
}

let cancelQuiet: (() => void) | null = null;

/** Times from now until the calls and visible pictures a press set off have loaded, for a result
 * with no single moment of its own. One runs at a time. */
export function waitUntilQuiet(name: WaitName): void {
  cancelQuiet?.();
  const wait = timed(name);
  if (wait === null) return;
  const ended = (endedAt: number, finished: boolean) => {
    cancelQuiet = null;
    wait.ended(endedAt, finished);
  };
  const quiet = new QuietWatch(wait.start, {
    // The edits a tab saves as it is left are a wait of their own.
    loading: () => pendingReads() > 0 || picturesLoading(),
    onQuiet: (lastEnd) => ended(lastEnd, true),
    onGiveUp: () => ended(performance.now(), false),
  });
  cancelQuiet = () => {
    quiet.stop();
    ended(performance.now(), false);
  };
}

/** Times the wait for what `key` names, from when it is first given until it is null. Another key
 * before then, or leaving, ends the wait unfinished. */
export function useWait(name: WaitName, key: string | null): void {
  const running = useRef<{ key: string; wait: Wait } | null>(null);
  useEffect(() => {
    const before = running.current;
    if (before?.key === key) return;
    if (key === null) before?.wait.done();
    else before?.wait.unfinished();
    running.current = key === null ? null : { key, wait: startWait(name) };
  }, [name, key]);
  useEffect(
    () => () => {
      running.current?.wait.unfinished();
      running.current = null;
    },
    [],
  );
}
