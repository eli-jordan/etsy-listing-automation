import { useEffect, useState } from "react";
import { listOrders } from "../../api/orders";
import type { ListingSummary } from "../../types";

/** interactions, *Listings page*: which listings the Kind filter keeps, and each custom
 * listing's open orders for its orders link. */

export type Kind = "all" | "stock" | "custom";
export const KINDS: Kind[] = ["all", "stock", "custom"];
export const KIND_LABELS: Record<Kind, string> = {
  all: "All kinds",
  stock: "Stock",
  custom: "Custom designs",
};

export function isKind(kind: Kind, row: ListingSummary): boolean {
  return kind === "all" || (row.kind === "custom") === (kind === "custom");
}

export interface OrderCount {
  open: number;
  needsYou: number;
}

/** Each custom listing's orders not yet done, and how many of them need the seller. Asked
 * only when the table has a custom listing. */
export function useOrderCounts(rows: ListingSummary[] | null): Map<string, OrderCount> {
  const [counts, setCounts] = useState(new Map<string, OrderCount>());
  const anyCustom = (rows ?? []).some((row) => row.kind === "custom");
  useEffect(() => {
    if (!anyCustom) return;
    let current = true;
    listOrders()
      .then((list) => {
        const next = new Map<string, OrderCount>();
        for (const order of list.orders) {
          if (order.group === "done") continue;
          const count = next.get(order.listing) ?? { open: 0, needsYou: 0 };
          count.open += 1;
          if (order.group === "needs_you") count.needsYou += 1;
          next.set(order.listing, count);
        }
        if (current) setCounts(next);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [anyCustom]);
  return counts;
}
