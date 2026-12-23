import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { client } from "../../api/client";
import { markSent } from "../../api/followUps";
import { orderPath } from "../../api/orders";
import { orderPageQuery, ordersQuery } from "../../api/queries";
import { queryClient } from "../../shell/query";
import { delivered, fakeApi, refusal } from "../../test/api";
import { serveOrderStream } from "../../test/orderPage";
import { orderEvent, orderPage } from "../../test/orders";
import { useOrderPage, useReceiptAction } from "./useOrderPage";

/** The rules every write to a receipt follows, whichever card runs it and whichever route it
 * takes: what the page shows after it, where a refusal shows, and one write at a time. */

const PAGE = orderPage();
const RECEIPT = PAGE.receipt;
const MOVED = orderPage({ status: "proof_sent" });

/** The order page and two cards on it, against the fake server. */
function mount() {
  const server = fakeApi().on("GET", "/api/orders/{receipt}", () => PAGE);
  const stream = serveOrderStream(server);
  const view = renderHook(() => ({
    page: useOrderPage(RECEIPT),
    one: useReceiptAction(RECEIPT),
    other: useReceiptAction(RECEIPT),
  }));
  const loads = () => server.sent("GET", `/api/orders/${RECEIPT}`).length;
  return { server, stream, view, loads };
}

const retry = () => client.POST("/api/orders/{receipt}/retry", orderPath(RECEIPT));

/** The Orders list as loaded before the write, so a test sees whether the write invalidated it. */
function seedOrdersList() {
  queryClient.setQueryData(ordersQuery.queryKey, { orders: [] } as never);
}

const ordersListStale = () => queryClient.getQueryState(ordersQuery.queryKey)?.isInvalidated;

describe("the order's event stream", () => {
  beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => void vi.useRealTimers());

  it("opens a moment after the order is shown, from what the page holds by then", async () => {
    const { server, stream, view } = mount();
    await waitFor(() => expect(view.result.current.page.page).toEqual(PAGE));
    expect(stream.opened).toBe(0);
    const later = { ...MOVED, timeline: [orderEvent("status")], conversation_entries: 4 };
    server.on("POST", "/api/orders/{receipt}/retry", () => later);
    await act(() => view.result.current.one.run(retry));

    await act(() => vi.advanceTimersByTimeAsync(300));

    expect(stream.opened).toBe(1);
    expect(stream.lastEventId).toBe(1);
    expect(stream.heard).toBe(4);
  });

  it("never opens for an order left before then", async () => {
    const { stream, view } = mount();
    await waitFor(() => expect(view.result.current.page.page).toEqual(PAGE));

    view.unmount();
    await act(() => vi.advanceTimersByTimeAsync(1000));

    expect(stream.opened).toBe(0);
  });
});

describe("an order read ahead of time", () => {
  const read = (ago: number) =>
    queryClient.setQueryData(orderPageQuery(RECEIPT).queryKey, PAGE, {
      updatedAt: Date.now() - ago,
    });
  const open = (stepped: boolean) => {
    const server = fakeApi().on("GET", "/api/orders/{receipt}", () => MOVED);
    serveOrderStream(server);
    const view = renderHook(() => useOrderPage(RECEIPT, { stepped }));
    return { view, loads: () => server.sent("GET", `/api/orders/${RECEIPT}`).length };
  };

  it("shows at once when the seller steps to it, with nothing to load", async () => {
    read(10_000);
    const { view, loads } = open(true);

    expect(view.result.current.page).toEqual(PAGE);
    await act(delivered);
    expect(loads()).toBe(0);
  });

  it.each([
    ["the seller comes from another page, where they may have changed its listing", false, 10_000],
    ["it was read a while ago", true, 90_000],
  ])("shows at once and loads again when %s", async (_, stepped, ago) => {
    read(ago);
    const { view, loads } = open(stepped);

    expect(view.result.current.page).toEqual(PAGE);
    await waitFor(() => expect(view.result.current.page).toEqual(MOVED));
    expect(loads()).toBe(1);
  });
});

describe("a write to a receipt", () => {
  it("shows the page it answers with, loads nothing more, and tells the Orders list", async () => {
    const { server, view, loads } = mount();
    await waitFor(() => expect(view.result.current.page.page).toEqual(PAGE));
    server.on("POST", "/api/orders/{receipt}/retry", () => MOVED);
    seedOrdersList();

    let why: string | undefined;
    await act(async () => {
      why = await view.result.current.one.run(retry);
    });

    expect(why).toBe("");
    expect(view.result.current.page.page).toEqual(MOVED);
    expect(loads()).toBe(1);
    expect(ordersListStale()).toBe(true);
  });

  it("loads the page again when the write answers with nothing", async () => {
    const { server, view, loads } = mount();
    await waitFor(() => expect(view.result.current.page.page).toEqual(PAGE));
    server.on(
      "POST",
      "/api/orders/{receipt}/messages/{message}/kind",
      () => new Response(null, { status: 204 }),
    );

    await act(() =>
      view.result.current.one.run(() =>
        client.POST("/api/orders/{receipt}/messages/{message}/kind", {
          params: { path: { receipt: RECEIPT, message: "s1" } },
          body: { kind: "own_words" },
        }),
      ),
    );

    await waitFor(() => expect(loads()).toBe(2));
  });

  it("refused, says why on the card that ran it alone, and loads the page and the list again", async () => {
    const { server, view, loads } = mount();
    await waitFor(() => expect(view.result.current.page.page).toEqual(PAGE));
    server.on("POST", "/api/follow-ups/{receipt}/sent", () => refusal(409, "Already sent."));
    seedOrdersList();

    let why: string | undefined;
    await act(async () => {
      why = await view.result.current.one.run(() => markSent(RECEIPT, "shipped"));
    });

    expect(why).toBe("Already sent.");
    expect(view.result.current.one.refusal).toBe("Already sent.");
    expect(view.result.current.other.refusal).toBe("");
    expect(loads()).toBe(2);
    expect(ordersListStale()).toBe(true);
  });

  it("keeps a refusal until the next run, or until the order's log moves on", async () => {
    const { server, stream, view } = mount();
    await waitFor(() => expect(stream.opened).toBe(1));
    server.on("POST", "/api/orders/{receipt}/retry", () => refusal(409, "Not blocked."));

    await act(() => view.result.current.one.run(retry));
    expect(view.result.current.one.refusal).toBe("Not blocked.");

    const event = orderEvent("status", { from: "proof_ready", to: "proof_sent" });
    server.on("GET", "/api/orders/{receipt}", () => ({
      ...MOVED,
      timeline: [...PAGE.timeline, event],
    }));
    act(() => stream.send({ ...event, seq: PAGE.timeline.length }));

    await waitFor(() => expect(view.result.current.one.refusal).toBe(""));
  });

  it("runs one at a time: every card is busy, and a second run sends nothing", async () => {
    const { server, view } = mount();
    await waitFor(() => expect(view.result.current.page.page).toEqual(PAGE));
    let answer: (page: typeof MOVED) => void = () => {};
    server.on(
      "POST",
      "/api/orders/{receipt}/retry",
      () => new Promise((resolve) => (answer = resolve)),
    );

    let first: Promise<string> | undefined;
    act(() => {
      first = view.result.current.one.run(retry);
    });
    await waitFor(() => expect(view.result.current.other.busy).toBe(true));
    await act(() => view.result.current.other.run(retry));

    expect(server.sent("POST", `/api/orders/${RECEIPT}/retry`)).toHaveLength(1);
    await act(async () => {
      answer(MOVED);
      await first;
    });
    expect(view.result.current.one.busy).toBe(false);
  });
});

describe("the order's event stream", () => {
  it("tells the Orders list and the nav badge about each event", async () => {
    const { stream } = mount();
    await waitFor(() => expect(stream.opened).toBe(1));
    seedOrdersList();

    const event = orderEvent("changed", { what: "outbox" });
    act(() => stream.send({ ...event, seq: PAGE.timeline.length + 1 }));

    await waitFor(() => expect(ordersListStale()).toBe(true));
  });
});
