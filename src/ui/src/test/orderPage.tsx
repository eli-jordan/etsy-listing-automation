import { afterEach, beforeEach, vi } from "vitest";
import * as ordersApi from "../api/orders";
import type { OrderPage as Page, OrderStreamEvent } from "../api/orders";
import type { EventStreamOptions } from "../api/sse";
import { OrderPage } from "../pages/OrderPage";
import { NOW, orderPage } from "./orders";
import { renderAt } from "./router";

/**
 * The order page's surroundings for every test in the file: the clock at `NOW`, `getOrder`
 * spied, `window.open` stubbed, and the order's event stream caught. The returned box holds
 * the options the page last opened its stream with.
 */
export function fakeOrderPage() {
  const stream: { current: EventStreamOptions<OrderStreamEvent> | null } = { current: null };
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
    vi.spyOn(ordersApi, "getOrder");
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

/** The order page at the order's own address, `getOrder` answering `page`. */
export function renderOrderPage(page: Page = orderPage()) {
  vi.mocked(ordersApi.getOrder).mockResolvedValue(page);
  return renderAt(`/orders/${page.receipt}`, {
    "/orders/:receipt": <OrderPage />,
    "/orders": <p>orders list</p>,
  });
}
