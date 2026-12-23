import { useState } from "react";
import type { OrderRow } from "../../api/orders";
import { useOrderList } from "./useOrderList";

/** The orders that need the seller, in the order they are worked through, and where the order on
 * screen is among them. */
export interface NeedsYouQueue {
  rows: OrderRow[];
  previous: OrderRow | undefined;
  next: OrderRow | undefined;
  /** "3 of 6"; "5 left" once this one is dealt with; "6 need you" from an order that isn't one. */
  count: string;
}

const time = (iso: string | null) => (iso === null ? Infinity : Date.parse(iso));

/** Soonest ship-by date first, the ones without a date last, then the oldest order. */
function inTurn(a: OrderRow, b: OrderRow): number {
  const [dueA, dueB] = [time(a.ship_by), time(b.ship_by)];
  if (dueA !== dueB) return dueA - dueB;
  return time(a.ordered_at) - time(b.ordered_at) || a.receipt - b.receipt;
}

/** The orders that need the seller, in the order they are worked through. */
export const needingOrders = (orders: OrderRow[]) =>
  orders.filter((row) => row.group === "needs_you").sort(inTurn);

/** `was`: this order's row when it last needed the seller while open, which keeps its place once
 * it leaves the list. Null when no other order needs the seller. */
export function needsYouQueue(
  orders: OrderRow[],
  receipt: number,
  was: OrderRow | null,
): NeedsYouQueue | null {
  const rows = needingOrders(orders);
  const others = rows.filter((row) => row.receipt !== receipt);
  if (others.length === 0) return null;
  const at = rows.findIndex((row) => row.receipt === receipt);
  if (at >= 0)
    return {
      rows,
      previous: rows[at - 1],
      next: rows[at + 1],
      count: `${at + 1} of ${rows.length}`,
    };
  if (was === null)
    return {
      rows,
      previous: undefined,
      next: rows[0],
      count: `${rows.length} ${rows.length === 1 ? "needs" : "need"} you`,
    };
  const place = rows.filter((row) => inTurn(row, was) < 0).length;
  return { rows, previous: rows[place - 1], next: rows[place], count: `${rows.length} left` };
}

/** Where `receipt` is among the orders that need the seller. The place it had is remembered while
 * it stays the order asked about. */
export function useNeedsYouQueue(receipt: number): NeedsYouQueue | null {
  const orders = useOrderList({ page: false }).list?.orders ?? [];
  const [kept, setKept] = useState<{ receipt: number; row: OrderRow | null }>({
    receipt,
    row: null,
  });
  const needing = orders.find((row) => row.receipt === receipt && row.group === "needs_you");
  const row = needing ?? (kept.receipt === receipt ? kept.row : null);
  if (kept.receipt !== receipt || kept.row !== row) setKept({ receipt, row });
  return needsYouQueue(orders, receipt, row);
}
