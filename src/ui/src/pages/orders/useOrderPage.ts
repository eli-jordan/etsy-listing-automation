import { useIsMutating, useMutation, useMutationState } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { withTuples } from "../../api/client";
import { openOrderEvents, type OrderAnswer, type OrderPage } from "../../api/orders";
import { orderPageQuery } from "../../api/queries";
import { queryClient, showAnswer, useData } from "../../shell/query";
import { announceOrdersChanged } from "./useOrderList";
import { errorMessage } from "../../errors";

/** How long an order read ahead of time counts as current. Its stream replays the log and the
 * conversation since; the few facts neither holds wait for the next read. */
export const AHEAD_FRESH_MS = 60_000;

/** An order shown for less than this is only being passed, so five quick steps don't open five
 * streams: a browser allows a server about six connections. */
const STREAM_WAIT_MS = 300;

/** One order page, custom or regular, kept current by the order's event stream, which reopens after it drops
 * (the server restarted, the laptop slept), and by the refresh signal. Mount one per receipt
 * (`key`). `stepped`: the seller came from another order, which read this one ahead of time;
 * coming from anywhere else, where its listing may have changed, always reads it again. */
export function useOrderPage(receipt: number, { stepped = false } = {}) {
  const read = useData({
    ...orderPageQuery(receipt),
    meta: { refresh: "page" },
    refetchOnMount: (query) => !stepped || query.isStaleByTime(AHEAD_FRESH_MS),
  });

  useEffect(() => {
    let live = true;
    let close = () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = (fresh: boolean) =>
      queryClient.fetchQuery({ ...orderPageQuery(receipt), staleTime: fresh ? 0 : Infinity });
    const follow = () => {
      const page = queryClient.getQueryData<OrderPage>(orderPageQuery(receipt).queryKey);
      if (!live || !page) return;
      const stream = openOrderEvents(receipt, {
        lastEventId: page.timeline.length,
        heard: page.conversation_entries,
        onEvent: () => {
          void queryClient.invalidateQueries(orderPageQuery(receipt));
          announceOrdersChanged();
        },
        onDone: () => reopen(),
        onError: () => reopen(),
      });
      close = stream.close;
    };
    const reopen = () => {
      if (!live) return;
      timer = setTimeout(() => {
        load(true).then(
          // The server ends the stream once nothing more will happen to the order.
          (loaded) => !loaded.ended && follow(),
          () => reopen(),
        );
      }, STREAM_RETRY_MS);
    };
    // The page's own load says why it failed; the stream waits for one that works.
    load(false).then(
      () => {
        if (live) timer = setTimeout(follow, STREAM_WAIT_MS);
      },
      () => {},
    );
    return () => {
      live = false;
      clearTimeout(timer);
      close();
    };
  }, [receipt]);

  const expected = useExpected(receipt);
  const page = useMemo(
    () => (read.data && expected ? expected(read.data) : (read.data ?? null)),
    [read.data, expected],
  );
  const error =
    read.error && read.data === undefined
      ? errorMessage(read.error, `Order ${receipt} could not be loaded.`)
      : "";
  return { page, error };
}

const STREAM_RETRY_MS = 3000;

const writesTo = (receipt: number) => ["receipt-write", receipt];

/** What a write is sure to make of the page. */
export type Expected = (page: OrderPage) => OrderPage;

interface Write {
  send: () => OrderAnswer;
  expected: Expected | undefined;
}

const unsettled = (receipt: number) =>
  ({ mutationKey: writesTo(receipt), status: "pending" }) as const;

const writesOut = (receipt: number) =>
  queryClient
    .getMutationCache()
    .findAll(unsettled(receipt))
    .map((write) => write.state.variables as Write);

/** The page is shown through this until the write settles, whatever loads meanwhile. */
function useExpected(receipt: number): Expected | undefined {
  const all = useMutationState(
    {
      filters: unsettled(receipt),
      select: (write) => (write.state.variables as Write).expected,
    },
    queryClient,
  );
  return all.filter((each) => each !== undefined).at(-1);
}

/**
 * Every write to a receipt, whichever route it takes (`/api/orders/{receipt}/…`,
 * `/api/follow-ups/{receipt}/…`): shows the order page it answers with, or loads the page again
 * when it answers with nothing. A refusal means the page was out of date, so the page loads
 * again and the refusal throws. Either way the Orders list loads again.
 */
export async function writeReceipt(receipt: number, write: () => OrderAnswer): Promise<void> {
  const { queryKey } = orderPageQuery(receipt);
  try {
    const { data } = await write();
    if (data === undefined) void queryClient.invalidateQueries({ queryKey });
    else showAnswer(queryKey, withTuples<OrderPage>(data));
  } catch (failure) {
    await queryClient.invalidateQueries({ queryKey });
    throw failure;
  } finally {
    announceOrdersChanged();
  }
}

/** How many lines the order's log held when the page last loaded; `undefined` when no page
 * is loaded. */
function logLength(receipt: number): number | undefined {
  return queryClient.getQueryData<OrderPage>(orderPageQuery(receipt).queryKey)?.timeline.length;
}

/**
 * A card's way to act on a receipt. `run` writes through {@link writeReceipt}, one write per
 * receipt at a time: `busy` is true on every card of the receipt while one is out, and a `run`
 * pressed meanwhile does nothing. A refusal shows on the card that ran it until the next run or
 * until the order's log moves on, and the promise gives it too: empty once the order took it.
 *
 * A `run` given `optimistic` shows the page as that makes it from the press until the server
 * has answered. Pressed while another write is out, it waits for its turn, and only the last
 * one waiting is sent.
 */
export function useReceiptAction(receipt: number) {
  const mutationKey = writesTo(receipt);
  const busy = useIsMutating({ mutationKey }, queryClient) > 0;
  const { mutateAsync } = useMutation(
    {
      mutationKey,
      // One at a time, in the order pressed.
      scope: { id: mutationKey.join() },
      mutationFn: async (write: Write) => {
        const replaced = write.expected && writesOut(receipt).at(-1) !== write;
        if (!replaced) await writeReceipt(receipt, write.send);
      },
    },
    queryClient,
  );
  const log = useData({
    ...orderPageQuery(receipt),
    enabled: false,
    select: (page) => page.timeline.length,
  }).data;
  const [refused, setRefused] = useState<{ why: string; log: number | undefined } | null>(null);
  const run = useCallback(
    (send: () => OrderAnswer, optimistic?: Expected): Promise<string> => {
      if (!optimistic && writesOut(receipt).length > 0) return Promise.resolve("");
      setRefused(null);
      return mutateAsync({ send, expected: optimistic }).then(
        () => "",
        (failure: unknown) => {
          const why = errorMessage(failure, "The order did not take that.");
          // A later press has taken this one's place on the page.
          if (writesOut(receipt).length === 0) setRefused({ why, log: logLength(receipt) });
          return why;
        },
      );
    },
    [mutateAsync, receipt],
  );
  return { run, busy, refusal: refused && refused.log === log ? refused.why : "" };
}

export type RunOnReceipt = ReturnType<typeof useReceiptAction>["run"];

/** Opens the Design editor or the Mockup dialog. */
export type OpenTool = (tool: "design" | "mockup") => void;
