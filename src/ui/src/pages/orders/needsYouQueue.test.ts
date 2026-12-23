import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { OrderRow } from "../../api/orders";
import { ordersQuery } from "../../api/queries";
import { queryClient } from "../../shell/query";
import { orderRow, serveOrders } from "../../test/orders";
import { needsYouQueue, useNeedsYouQueue } from "./needsYouQueue";

const due = (receipt: number, ship_by: string | null, more: Partial<OrderRow> = {}) =>
  orderRow({ receipt, ship_by, ...more });

const JO = due(1, "2026-12-05T12:00:00Z");
const MARCO = due(2, "2026-12-07T12:00:00Z");
const HANNAH = due(3, "2026-12-09T12:00:00Z");
const SAM = due(4, null);
const ALL = [SAM, HANNAH, JO, MARCO];

const waiting = (row: OrderRow): OrderRow => ({ ...row, group: "waiting" });
const receipts = (rows: OrderRow[] | undefined) => rows?.map((row) => row.receipt);

/** Who is either side of an order, and what the strip says of its place. */
function said(queue: ReturnType<typeof needsYouQueue>) {
  return queue && [queue.previous?.receipt, queue.count, queue.next?.receipt];
}

describe("the orders that need the seller", () => {
  it("go soonest ship-by date first, the ones without a date last", () => {
    const others = [waiting(due(9, "2026-12-01T12:00:00Z")), ...ALL];

    expect(receipts(needsYouQueue(others, 1, null)?.rows)).toEqual([1, 2, 3, 4]);
  });

  it("go by order date, then number, when their dates tie", () => {
    const day = "2026-12-09T12:00:00Z";
    const rows = [
      due(12, day, { ordered_at: "2026-12-02T10:00:00Z" }),
      due(11, day, { ordered_at: "2026-12-02T10:00:00Z" }),
      due(13, day, { ordered_at: "2026-12-01T10:00:00Z" }),
      due(22, null, { ordered_at: "2026-12-02T10:00:00Z" }),
      due(21, null, { ordered_at: "2026-12-01T10:00:00Z" }),
    ];

    expect(receipts(needsYouQueue(rows, 11, null)?.rows)).toEqual([13, 11, 12, 21, 22]);
  });
});

describe("an order's place among them", () => {
  it.each([
    ["the first", 1, [undefined, "1 of 4", 2]],
    ["one in the middle", 2, [1, "2 of 4", 3]],
    ["the last", 4, [3, "4 of 4", undefined]],
  ])("is counted for %s, with who is either side", (_, receipt, expected) => {
    expect(said(needsYouQueue(ALL, receipt, null))).toEqual(expected);
  });

  it("is before the first for an order that doesn't need the seller", () => {
    expect(said(needsYouQueue(ALL, 9, null))).toEqual([undefined, "4 need you", 1]);
    expect(said(needsYouQueue([JO], 9, null))).toEqual([undefined, "1 needs you", 1]);
  });

  it("is kept by an order that stopped needing the seller: next is who moved up into it", () => {
    const rows = [JO, waiting(MARCO), HANNAH, SAM];

    expect(said(needsYouQueue(rows, 2, MARCO))).toEqual([1, "3 left", 3]);
    expect(said(needsYouQueue([waiting(MARCO), HANNAH, SAM], 2, MARCO))).toEqual([
      undefined,
      "2 left",
      3,
    ]);
    expect(said(needsYouQueue([JO, MARCO, HANNAH, waiting(SAM)], 4, SAM))).toEqual([
      3,
      "3 left",
      undefined,
    ]);
  });

  it("is none when no other order needs the seller", () => {
    expect(needsYouQueue([JO], 1, null)).toBeNull();
    expect(needsYouQueue([waiting(JO)], 1, JO)).toBeNull();
    expect(needsYouQueue([], 1, null)).toBeNull();
  });
});

describe("the place an open order had", () => {
  async function open(receipt: number) {
    const server = serveOrders({ orders: ALL });
    const view = renderHook(({ at }) => useNeedsYouQueue(at), { initialProps: { at: receipt } });
    await waitFor(() => expect(view.result.current).not.toBeNull());
    const now = (orders: OrderRow[]) =>
      act(async () => {
        queryClient.setQueryData(ordersQuery.queryKey, (list) => list && { ...list, orders });
      });
    return { server, view, now, said: () => said(view.result.current) };
  }

  it("lasts while its page is open, through leaving the list, coming back and leaving again", async () => {
    const { now, said } = await open(2);
    expect(said()).toEqual([1, "2 of 4", 3]);

    await now([JO, waiting(MARCO), HANNAH, SAM]);
    expect(said()).toEqual([1, "3 left", 3]);

    await now(ALL);
    expect(said()).toEqual([1, "2 of 4", 3]);

    await now([waiting(JO), waiting(MARCO), HANNAH, SAM]);
    expect(said()).toEqual([undefined, "2 left", 3]);
  });

  it("is forgotten once the seller goes to another order", async () => {
    const { now, said, view } = await open(2);
    await now([JO, waiting(MARCO), HANNAH, SAM]);

    view.rerender({ at: 3 });
    expect(said()).toEqual([1, "2 of 3", 4]);
    view.rerender({ at: 2 });
    expect(said()).toEqual([undefined, "3 need you", 1]);
  });

  it("comes from the list the shell has already loaded", async () => {
    const { server, view } = await open(1);
    view.unmount();

    const again = renderHook(() => useNeedsYouQueue(2));

    expect(said(again.result.current)).toEqual([1, "2 of 4", 3]);
    await act(async () => {});
    expect(server.sent("GET", "/api/orders")).toHaveLength(1);
  });
});
