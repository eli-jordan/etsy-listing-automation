import { afterEach, beforeEach, vi } from "vitest";
import * as ordersApi from "../api/orders";
import type { OrderPage as Page, OrderStreamEvent } from "../api/orders";
import type { EventStreamOptions } from "../api/sse";
import { OrderPage } from "../pages/OrderPage";
import { NOW, orderPage } from "./orders";
import { fakeApi } from "./api";
import { renderAt } from "./router";

/**
 * The order page's surroundings for every test in the file: the clock at `NOW`, `window.open`
 * stubbed, and the order's event stream caught. The returned box holds
 * the options the page last opened its stream with.
 */
export function fakeOrderPage() {
  const stream: { current: EventStreamOptions<OrderStreamEvent> | null } = { current: null };
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
    vi.spyOn(ordersApi, "openOrderEvents").mockImplementation((_receipt, options) => {
      stream.current = options;
      return { close: vi.fn() };
    });
    vi.spyOn(window, "open").mockReturnValue(null);
  });
  afterEach(() => {
    stream.current = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  return stream;
}

/** The order page at the order's own address, the fake server answering it with `page`. A test
 * answers what comes next with `server.on`. */
export function renderOrderPage(page: Page = orderPage()) {
  const server = fakeApi().on("GET", "/api/orders/{receipt}", () => page);
  renderAt(`/orders/${page.receipt}`, {
    "/orders/:receipt": <OrderPage />,
    "/orders": <p>orders list</p>,
  });
  return server;
}

/** The fake server's answer to the order page from now on. */
export function answerOrder(server: ReturnType<typeof fakeApi>, page: Page) {
  server.on("GET", "/api/orders/{receipt}", () => page);
}

/** How many times the page loaded the order. */
export function orderLoads(server: ReturnType<typeof fakeApi>, receipt: number): number {
  return server.sent("GET", `/api/orders/${receipt}`).length;
}
