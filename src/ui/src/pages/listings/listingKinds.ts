import type { OrderList } from "../../api/orders";
import { ordersQuery } from "../../api/queries";
import { useData } from "../../shell/query";
import type { ListingSummary } from "../../types";

/** interactions, *Listings page*: the type filter's choices, and each custom listing's open
 * orders for its orders link. */

export const KIND_LABELS = { stock: "Stock", custom: "Custom" };

export interface OrderCount {
  open: number;
  needsYou: number;
}

/** Each custom listing's orders not yet done, and how many of them need the seller. Asked
 * only when the table has a custom listing. */
const NO_COUNTS = new Map<string, OrderCount>();

function countOrders(list: OrderList): Map<string, OrderCount> {
  const counts = new Map<string, OrderCount>();
  for (const order of list.orders) {
    if (order.group === "done") continue;
    const count = counts.get(order.listing) ?? { open: 0, needsYou: 0 };
    count.open += 1;
    if (order.group === "needs_you") count.needsYou += 1;
    counts.set(order.listing, count);
  }
  return counts;
}

export function useOrderCounts(rows: ListingSummary[] | null): Map<string, OrderCount> {
  const anyCustom = (rows ?? []).some((row) => row.kind === "custom");
  return useData({ ...ordersQuery, enabled: anyCustom, select: countOrders }).data ?? NO_COUNTS;
}
