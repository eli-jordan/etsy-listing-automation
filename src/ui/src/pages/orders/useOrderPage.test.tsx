import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { client } from "../../api/client";
import { markSent } from "../../api/followUps";
import { orderPath, type CustomOrderPage } from "../../api/orders";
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

describe("a write whose result is known before the server answers", () => {
  const CURRENT = "/api/orders/{receipt}/current-version";
  const [A, B, C] = ["v1", "v2", "v3"].map((current_version) => orderPage({ current_version }));
  const pages: Record<string, CustomOrderPage | undefined> = { v1: A, v2: B, v3: C };

  /** The order at A, picks the test answers by hand, and every version the page showed. */
  async function picking() {
    const { server, stream, view } = mount();
    let now = A;
    server.on("GET", "/api/orders/{receipt}", () => now);
    const shown: string[] = [];
    const answers: (() => void)[] = [];
    let refuse = false;
    server.on(
      "POST",
      CURRENT,
      ({ body }) =>
        new Promise((resolve) =>
          answers.push(() => {
            if (refuse) return resolve(refusal(409, "The proof was already sent."));
            now = pages[(body as { version: string }).version];
            resolve(now);
          }),
        ),
    );
    const watch = renderHook(() => {
      const page = useOrderPage(RECEIPT).page;
      const version = page?.custom?.order.current_version;
      if (version && version !== shown.at(-1)) shown.push(version);
      return version;
    });
    await waitFor(() => expect(watch.result.current).toBe("v1"));
    const pick = async (version: string) => {
      const picked: { over?: Promise<string> } = {};
      await act(async () => {
        picked.over = view.result.current.one.run(
          () =>
            client.POST(CURRENT, {
              ...orderPath(RECEIPT),
              body: { version },
            }),
          (page) => ({
            ...page,
            custom: page.custom && {
              ...page.custom,
              order: { ...page.custom.order, current_version: version },
            },
          }),
        );
      });
      return picked;
    };
    return {
      server,
      stream,
      view,
      shown,
      pick,
      current: () => watch.result.current,
      sent: () => server.sent("POST", `/api/orders/${RECEIPT}/current-version`).map((s) => s.body),
      answer: async () => {
        await waitFor(() => expect(answers.length).toBeGreaterThan(0));
        await act(async () => {
          answers.shift()?.();
          await delivered();
        });
      },
      refuse: () => (refuse = true),
      busy: () => view.result.current.other.busy,
    };
  }

  it("shows at once, and every card waits until it is saved", async () => {
    const { pick, current, busy, answer, shown } = await picking();

    await pick("v2");

    expect(current()).toBe("v2");
    expect(busy()).toBe(true);
    await answer();
    await waitFor(() => expect(busy()).toBe(false));
    expect(shown).toEqual(["v1", "v2"]);
  });

  it("is taken back when the server refuses it, which the card says", async () => {
    const { pick, current, answer, refuse, view } = await picking();
    refuse();

    const picked = await pick("v2");
    expect(current()).toBe("v2");
    await answer();

    await act(async () => {
      expect(await picked.over).toBe("The proof was already sent.");
    });
    expect(current()).toBe("v1");
    expect(view.result.current.one.refusal).toBe("The proof was already sent.");
  });

  it("sends the last of several quick ones once the first is saved, and shows no other", async () => {
    const { pick, sent, answer, busy, shown } = await picking();

    await pick("v2");
    await pick("v1");
    await pick("v3");
    await answer();
    await answer();

    await waitFor(() => expect(busy()).toBe(false));
    expect(sent()).toEqual([{ version: "v2" }, { version: "v3" }]);
    expect(shown).toEqual(["v1", "v2", "v1", "v3"]);
  });

  it("stays on show when an event loads the page before it is saved", async () => {
    const { pick, stream, server, answer, busy, shown } = await picking();
    await waitFor(() => expect(stream.opened).toBeGreaterThan(0));
    const loads = () => server.sent("GET", `/api/orders/${RECEIPT}`).length;

    await pick("v2");
    await pick("v3");
    const before = loads();
    act(() => stream.send({ ...orderEvent("changed", { what: "mockup" }), seq: 0 }));
    await waitFor(() => expect(loads()).toBeGreaterThan(before));
    await answer();
    await answer();

    await waitFor(() => expect(busy()).toBe(false));
    expect(shown).toEqual(["v1", "v2", "v3"]);
  });

  it("waits for another card's write, which would otherwise drop it", async () => {
    const { server, pick, current, sent, view, answer, busy, shown } = await picking();
    let retried: (page: typeof PAGE) => void = () => {};
    server.on(
      "POST",
      "/api/orders/{receipt}/retry",
      () => new Promise((resolve) => (retried = resolve)),
    );
    act(() => void view.result.current.other.run(retry));
    await waitFor(() => expect(busy()).toBe(true));

    await pick("v2");
    expect(current()).toBe("v2");
    expect(sent()).toEqual([]);
    await act(async () => {
      retried(PAGE);
      await delivered();
    });
    await answer();

    await waitFor(() => expect(busy()).toBe(false));
    expect(shown).toEqual(["v1", "v2"]);
  });

  it("says nothing of a refused one that another has already replaced", async () => {
    const { pick, answer, refuse, view, current, busy } = await picking();

    await pick("v2");
    await pick("v3");
    refuse();
    await answer();

    expect(current()).toBe("v3");
    expect(view.result.current.one.refusal).toBe("");
    await answer();
    await waitFor(() => expect(busy()).toBe(false));
    expect(current()).toBe("v1");
    expect(view.result.current.one.refusal).toBe("The proof was already sent.");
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
