import { describe, expect, it } from "vitest";
import { fakeApi } from "../test/api";
import { ApiError } from "./client";
import { getOrder, orderEventsUrl, orderImageUrl, setOrderMockup } from "./orders";

const PAGE = { order: { receipt: 1, status: "proof_ready" }, timeline: [], runs: [] };

describe("reading an order", () => {
  it("throws the server's sentence for an order that isn't there", async () => {
    fakeApi().on("GET", "/api/orders/{receipt}", () =>
      Response.json({ detail: "no custom order 1" }, { status: 404 }),
    );

    await expect(getOrder(1)).rejects.toThrow(new ApiError(404, "no custom order 1"));
  });
});

describe("the order's mockup", () => {
  it("sets the order's own mockup with a PUT and resets it to the listing's with a DELETE", async () => {
    const server = fakeApi().otherwise(() => PAGE);
    const mockup = { template: "flat-lay" };

    await expect(setOrderMockup(1, mockup)).resolves.toMatchObject({ data: PAGE });
    await setOrderMockup(1, null);

    expect(server.taken.map((t) => [t.method, t.path, t.body])).toEqual([
      ["PUT", "/api/orders/1/mockup", mockup],
      ["DELETE", "/api/orders/1/mockup", undefined],
    ]);
  });
});

describe("addresses", () => {
  it("streams from the order's events route", () => {
    expect(orderEventsUrl(4270811257)).toBe("/api/orders/4270811257/events");
  });

  it("names a picture by its path in the order folder", () => {
    expect(orderImageUrl(1, "photo/crop.png")).toBe("/api/files/orders/1/photo%2Fcrop.png");
    expect(orderImageUrl(1, "versions/v 2.png", "thumbnail")).toBe(
      "/api/files/orders/1/versions%2Fv%202.png?thumbnail=1",
    );
    expect(orderImageUrl(1, "versions/v2.png", "editor", "2026-12-02T14:10:00Z")).toBe(
      "/api/files/orders/1/versions%2Fv2.png?editor=1&v=2026-12-02T14%3A10%3A00Z",
    );
  });
});
