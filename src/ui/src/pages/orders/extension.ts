import type { OrderPage } from "../../api/orders";

/** In an order page's address, opens it with its ship-by date ready to move. */
export const EXTEND = "extend";

export type ShipBy = NonNullable<OrderPage["ship_by"]>;

/** Why the date can't move now, or null while it can. */
export function blocked(shipBy: ShipBy): string | null {
  if (shipBy.moved_from)
    return "You already moved this date, and Etsy takes one change per order. Message the buyer instead.";
  if (!shipBy.can_extend)
    return "The date has passed, so Etsy no longer lets you move it. Message the buyer instead.";
  if (shipBy.dates.length === 0)
    return "Etsy moves a date by at most 21 days, and Printify expects to ship it after that.";
  return null;
}

/** Whether to offer moving a date that isn't at risk. */
export function canExtend(shipBy: ShipBy): boolean {
  return !shipBy.risk && blocked(shipBy) === null;
}
