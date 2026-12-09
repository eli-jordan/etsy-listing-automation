import { useCallback, useEffect, useRef, useState } from "react";
import {
  getOrder,
  openOrderEvents,
  type OrderActionResult,
  type OrderPage,
} from "../../api/orders";
import { onRefresh } from "../../shell/refresh";
import { announceOrdersChanged } from "./useOrderList";

function message(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/** One order page, custom or regular, kept current by the order's event stream, which reopens after it drops
 * (the server restarted, the laptop slept), and by a reload whenever the window regains focus.
 * Every load is numbered so a slow answer never replaces a newer one. Mount one per receipt
 * (`key`). */
export function useOrderPage(receipt: number) {
  const [page, setPage] = useState<OrderPage | null>(null);
  const [error, setError] = useState("");
  const [refusal, setRefusal] = useState("");
  const latest = useRef(0);

  const show = useCallback((next: Promise<OrderPage>) => {
    const ticket = ++latest.current;
    return next.then((loaded) => {
      if (ticket === latest.current) setPage(loaded);
      return loaded;
    });
  }, []);

  const reload = useCallback(() => show(getOrder(receipt)), [receipt, show]);

  /** Shows the page an action answered with, numbered when it arrives so a refresh already on
   * its way can't put the old status back. */
  const shown = useCallback((next: OrderPage) => {
    latest.current += 1;
    setPage(next);
  }, []);

  useEffect(() => {
    let live = true;
    let close = () => {};
    let retry: ReturnType<typeof setTimeout> | undefined;
    const follow = (seen: number) => {
      if (!live) return;
      const stream = openOrderEvents(receipt, {
        lastEventId: seen,
        onEvent: (event) => {
          if (event.kind === "status") announceOrdersChanged();
          setRefusal(""); // the order changed, so an earlier refusal no longer says why
          reload().catch(() => {});
        },
        onDone: () => reopen(),
        onError: () => reopen(),
      });
      close = stream.close;
    };
    const reopen = () => {
      if (!live) return;
      retry = setTimeout(() => {
        reload().then(
          // The server ends the stream once nothing more will happen to the order.
          (loaded) => !loaded.ended && follow(loaded.timeline.length),
          () => reopen(),
        );
      }, STREAM_RETRY_MS);
    };
    reload()
      .then((loaded) => follow(loaded.timeline.length))
      .catch((failure: unknown) => {
        if (live) setError(message(failure, `Order ${receipt} could not be loaded.`));
      });
    const stopRefreshing = onRefresh(() => reload().catch(() => {}));
    return () => {
      live = false;
      clearTimeout(retry);
      stopRefreshing();
      close();
    };
  }, [receipt, reload]);

  /** An order-page action: shows the page it answers, or why the order refused it, and then
   * reloads, since a refusal means the page was out of date. The promise gives a dialog the
   * refusal to show too: empty once the order took it. */
  const act = useCallback(
    (action: () => Promise<OrderActionResult>): Promise<string> => {
      setRefusal("");
      const refused = (why: string) => {
        setRefusal(why);
        reload().catch(() => {});
        return why;
      };
      return action().then(
        (answer) => {
          if (answer.kind === "refused") return refused(answer.message);
          announceOrdersChanged();
          shown(answer.page);
          return "";
        },
        (failure: unknown) => refused(message(failure, "The order did not take that.")),
      );
    },
    [reload, shown],
  );

  return { page, error, refusal, act, shown, reload };
}

const STREAM_RETRY_MS = 3000;

export type OrderActions = ReturnType<typeof useOrderPage>["act"];

/** Opens the Design editor or the Mockup dialog. */
export type OpenTool = (tool: "design" | "mockup") => void;
