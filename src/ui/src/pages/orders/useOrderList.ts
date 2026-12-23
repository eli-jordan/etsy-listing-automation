import type { OrderList } from "../../api/orders";
import { ordersQuery } from "../../api/queries";
import { queryClient, showAnswer, useData } from "../../shell/query";

/** Something changed an order's status here; lists and the nav badge load again. */
export function announceOrdersChanged(): void {
  void queryClient.invalidateQueries({ queryKey: ordersQuery.queryKey });
}

/** The extension sends a message, or gives up on it, with nobody at the app to announce it. */
const SENDING_POLL_MS = 10_000;

function isSending(list: OrderList | undefined): boolean {
  return list?.orders.some((row) => row.next_step.message?.does === "wait") ?? false;
}

/** The orders, loaded again whenever the app comes back to the front, the page is pulled
 * down, or an order changes here, and every few seconds while an approved message is on its
 * way. The shell's nav badge and the order page's strip pass `page: false`: the shell holds the
 * list on every page, so it doesn't make a page pullable, and reading it once more loads
 * nothing. */
export function useOrderList({ page = true } = {}) {
  const orders = useData({
    ...ordersQuery,
    refetchInterval: (query) => isSending(query.state.data) && SENDING_POLL_MS,
    refetchIntervalInBackground: false,
    meta: { refresh: page ? "page" : "shell" },
    refetchOnMount: page,
  });
  return {
    list: orders.data ?? null,
    /** Shows a list the server answered with, here and in the nav badge. */
    setList: (list: OrderList) => showAnswer(ordersQuery.queryKey, list),
    error: orders.error ? "The orders could not be loaded." : "",
  };
}
