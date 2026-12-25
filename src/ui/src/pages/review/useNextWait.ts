import { useCallback, useEffect, useRef } from "react";
import { startWait, type Wait } from "../../telemetry/waits";
import { FIRST, type PictureBoard } from "./pictureBoard";
import type { Wording } from "./useWords";

/** `leave`, timed from the press until the first image of the listing it goes to is painted. */
export function useNextWait(row: string, board: PictureBoard, leave: Wording["leave"]) {
  const running = useRef<{ to: string; wait: Wait } | null>(null);

  useEffect(() => {
    function look(state = board.of(FIRST)) {
      if (running.current?.to !== row || !state || state === "loading") return;
      running.current.wait[state === "loaded" ? "done" : "unfinished"]();
      running.current = null;
    }
    // A listing without images has none to wait for. Later, none is one that gives way to another.
    look(board.of(FIRST) ?? "loaded");
    return board.subscribe(() => look());
  }, [row, board]);
  useEffect(() => () => running.current?.wait.unfinished(), []);

  return useCallback<Wording["leave"]>(
    (to, act) => {
      const wait = startWait("next listing");
      // Not before the page goes: it stays while the listing has words that can't be saved.
      leave(to, () => {
        act?.();
        if (to === row || to === "end") return;
        running.current?.wait.unfinished();
        running.current = { to, wait };
      });
    },
    [leave, row],
  );
}
