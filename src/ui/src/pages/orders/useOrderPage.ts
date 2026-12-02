import { useCallback, useEffect, useRef, useState } from "react";
import {
  getOrder,
  openOrderEvents,
  type OrderActionResult,
  type OrderPage,
} from "../../api/orders";
import { announceOrdersChanged } from "./useOrderList";

function message(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/** One order page, kept current by the order's event stream. Every load and action is
 * numbered so a slow answer never replaces a newer one. Mount one per receipt (`key`). */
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

  useEffect(() => {
    let live = true;
    let close = () => {};
    show(getOrder(receipt))
      .then((loaded) => {
        if (!live) return;
        const stream = openOrderEvents(receipt, {
          lastEventId: loaded.timeline.length,
          onEvent: (event) => {
            if (event.kind === "status") announceOrdersChanged();
            show(getOrder(receipt)).catch(() => {});
          },
        });
        close = stream.close;
      })
      .catch((failure: unknown) => {
        if (live) setError(message(failure, `Order ${receipt} could not be loaded.`));
      });
    return () => {
      live = false;
      close();
    };
  }, [receipt, show]);

  /** An order-page action: shows the page it answers, or why the order refused it. The
   * promise gives a dialog the refusal to show too: empty once the order took it. */
  const act = useCallback(
    (action: () => Promise<OrderActionResult>): Promise<string> => {
      setRefusal("");
      const result = action().then((answer) => {
        if (answer.kind === "refused") throw new Error(answer.message);
        announceOrdersChanged();
        return answer.page;
      });
      return show(result).then(
        () => "",
        (failure: unknown) => {
          const why = message(failure, "The order did not take that.");
          setRefusal(why);
          return why;
        },
      );
    },
    [show],
  );

  return { page, error, refusal, act };
}

export type OrderActions = ReturnType<typeof useOrderPage>["act"];

/** Opens the Design editor or the Mockup dialog. */
export type OpenTool = (tool: "design" | "mockup") => void;
