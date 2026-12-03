import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./client";
import {
  OrdersApiError,
  getOrder,
  listOrders,
  orderEventsUrl,
  orderImageUrl,
  pickVersion,
  setOrderMockup,
  startDesignRun,
  syncOrders,
} from "./orders";

/* The orders API goes through the typed client's `api` seam. An order-page action answers
   the updated page, or a refusal the page shows (409 and 422); anything else throws. */

function answer(status: number, data?: unknown, error?: unknown) {
  return { data, error, response: new Response(null, { status }) } as never;
}

const PAGE = { order: { receipt: 1, status: "proof_ready" }, timeline: [], runs: [] };

afterEach(() => vi.restoreAllMocks());

describe("reading orders", () => {
  it("lists the orders with the needs-you count", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(answer(200, { orders: [], needs_you: 2 }));

    await expect(listOrders()).resolves.toEqual({ orders: [], needs_you: 2 });
  });

  it("throws the server's sentence for an order that isn't there", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(answer(404, undefined, { detail: "no custom order 1" }));

    await expect(getOrder(1)).rejects.toThrow(new OrdersApiError("no custom order 1"));
  });
});

describe("syncing", () => {
  it("takes in receipts now and answers the list", async () => {
    const list = {
      orders: [],
      needs_you: 0,
      synced_at: "2026-12-02T12:00:00Z",
      extension_alert: null,
    };
    const post = vi.spyOn(api, "POST").mockResolvedValue(answer(200, list));

    await expect(syncOrders()).resolves.toEqual(list);
    expect(post).toHaveBeenCalledWith("/api/orders/sync");
  });

  it("throws the server's sentence when the sync failed", async () => {
    vi.spyOn(api, "POST").mockResolvedValue(
      answer(502, undefined, { detail: "The sync with Etsy didn't finish." }),
    );

    await expect(syncOrders()).rejects.toThrow(
      new OrdersApiError("The sync with Etsy didn't finish."),
    );
  });
});

describe("order-page actions", () => {
  it("answers the updated page", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(answer(200, PAGE));

    await expect(pickVersion(1, "v2")).resolves.toEqual({ kind: "done", page: PAGE });
    expect(post).toHaveBeenCalledWith("/api/orders/{receipt}/current-version", {
      params: { path: { receipt: 1 } },
      body: { version: "v2" },
    });
  });

  it.each([409, 422])("answers a %i as a refusal with its reason", async (status) => {
    vi.spyOn(api, "POST").mockResolvedValue(
      answer(status, undefined, { detail: "order 1: version_picked cannot leave approved" }),
    );

    await expect(startDesignRun(1, { job: "edit", notes: "Greener eyes" })).resolves.toEqual({
      kind: "refused",
      message: "order 1: version_picked cannot leave approved",
    });
  });

  it("throws for any other failure", async () => {
    vi.spyOn(api, "POST").mockResolvedValue(answer(500, undefined, { detail: "Internal error" }));

    await expect(pickVersion(1, "v2")).rejects.toBeInstanceOf(OrdersApiError);
  });

  it("resets the mockup to the listing's with a DELETE", async () => {
    const remove = vi.spyOn(api, "DELETE").mockResolvedValue(answer(200, PAGE));

    await expect(setOrderMockup(1, null)).resolves.toEqual({ kind: "done", page: PAGE });
    expect(remove).toHaveBeenCalledWith("/api/orders/{receipt}/mockup", {
      params: { path: { receipt: 1 } },
    });
  });
});

describe("live updates", () => {
  it("streams from the order's events route", () => {
    expect(orderEventsUrl(4270811257)).toBe("/api/orders/4270811257/events");
  });
});

describe("pictures", () => {
  it("names a picture by its path in the order folder, each segment escaped", () => {
    expect(orderImageUrl(1, "photo/crop.png")).toBe("/api/orders/1/images/photo/crop.png/file");
    expect(orderImageUrl(1, "versions/v 2.png", "thumbnail")).toBe(
      "/api/orders/1/images/versions/v%202.png/thumbnail",
    );
  });
});
