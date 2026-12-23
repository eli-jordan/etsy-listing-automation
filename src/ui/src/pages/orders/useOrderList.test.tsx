import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderList, OrderRow } from "../../api/orders";
import { fakeApi } from "../../test/api";
import { orderRow, stepMessage } from "../../test/orders";
import { useOrderList } from "./useOrderList";

const list = (row: OrderRow): OrderList => ({
  orders: [row],
  needs_you: row.group === "needs_you" ? 1 : 0,
  synced_at: null,
  extension_alert: null,
});

const step = orderRow().next_step;
const ON_ITS_WAY = orderRow({
  group: "waiting",
  next_step: { ...step, message: stepMessage("wait", { says: "Approved, sending soon" }) },
});
const FAILED = orderRow({ next_step: { ...step, message: stepMessage("settle") } });

describe("the orders", () => {
  beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => void vi.useRealTimers());

  function mount(first: OrderRow) {
    const server = fakeApi().on("GET", "/api/orders", () => list(first));
    const view = renderHook(() => useOrderList());
    return { server, view, loads: () => server.sent("GET", "/api/orders").length };
  }

  it("load again while the extension has a message to send, until it is settled", async () => {
    const { server, view, loads } = mount(ON_ITS_WAY);
    await waitFor(() => expect(view.result.current.list?.needs_you).toBe(0));

    server.on("GET", "/api/orders", () => list(FAILED));
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    await waitFor(() => expect(view.result.current.list?.needs_you).toBe(1));

    const settled = loads();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(loads()).toBe(settled);
  });

  it("wait for a change when no message is on its way", async () => {
    const { view, loads } = mount(orderRow());
    await waitFor(() => expect(view.result.current.list).not.toBeNull());
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(loads()).toBe(1);
  });
});
