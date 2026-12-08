import { useEffect, useRef } from "react";
import { openOrderEvents } from "../../api/orders";

const STREAM_RETRY_MS = 3000;

/** A regular order's live updates: each fact its log streams calls `onEvent`, from the line
 * after `from` (the log's length when the page first loaded). The stream reopens after it
 * drops, from the last line heard, until it ends for an order that is `ended` (cancelled).
 * `from` is `null` until the page has loaded; later values only move `ended`. */
export function useOrderStream(
  receipt: number,
  from: number | null,
  ended: boolean,
  onEvent: () => void,
) {
  const latest = useRef({ onEvent, ended, from });
  useEffect(() => {
    latest.current = { onEvent, ended, from };
  });
  const loaded = from !== null;

  useEffect(() => {
    if (!loaded) return;
    let live = true;
    let close = () => {};
    let retry: ReturnType<typeof setTimeout> | undefined;
    let seen = latest.current.from ?? 0;
    const reopen = () => {
      if (live) retry = setTimeout(follow, STREAM_RETRY_MS);
    };
    function follow() {
      if (!live) return;
      const stream = openOrderEvents(receipt, {
        lastEventId: seen,
        onEvent: (event) => {
          seen = Math.max(seen, event.seq);
          latest.current.onEvent();
        },
        // The server ends a cancelled order's stream: nothing more will happen.
        onDone: () => !latest.current.ended && reopen(),
        onError: reopen,
      });
      close = stream.close;
    }
    follow();
    return () => {
      live = false;
      clearTimeout(retry);
      close();
    };
  }, [receipt, loaded]);
}
