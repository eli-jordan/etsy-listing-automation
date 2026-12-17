import { afterEach, beforeEach, vi } from "vitest";
import type { OrderPage as Page, OrderStreamEvent } from "../api/orders";
import { OrderPage } from "../pages/OrderPage";
import { NOW, orderPage } from "./orders";
import { type FakeApi, fakeApi } from "./api";
import { renderAt } from "./router";

/** The order's event stream as the fake server serves it: what the page last opened it from,
 * and the test's hands on it. */
export interface OrderStream {
  /** How many times the page opened the stream. */
  opened: number;
  /** The `Last-Event-ID` the page last opened it with. */
  lastEventId: number | null;
  /** The server reports `event` on the open stream. */
  send: (event: OrderStreamEvent) => void;
  /** The connection drops. */
  drop: () => void;
  /** The server ends the stream. */
  end: () => void;
}

const encoder = new TextEncoder();

/** Answers `GET /api/orders/{receipt}/events` with a stream the returned box writes to. */
export function serveOrderStream(server: FakeApi): OrderStream {
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  const box: OrderStream = {
    opened: 0,
    lastEventId: null,
    send: (event) =>
      controller?.enqueue(encoder.encode(`id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`)),
    drop: () => controller?.error(new Error("network")),
    end: () => controller?.close(),
  };
  server.on("GET", "/api/orders/{receipt}/events", ({ headers, signal }) => {
    box.opened += 1;
    const last = headers.get("Last-Event-ID");
    box.lastEventId = last === null ? null : Number(last);
    const body = new ReadableStream<Uint8Array>({
      start: (opened) => {
        controller = opened;
      },
    });
    signal.addEventListener("abort", () => controller?.error(new Error("aborted")));
    return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
  });
  return box;
}

/**
 * The order page's surroundings for every test in the file: the clock at `NOW` and
 * `window.open` stubbed. The returned box is the order's event stream, once the page renders.
 */
export function fakeOrderPage(): OrderStream {
  const stream: { current: OrderStream | null } = { current: null };
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
    vi.spyOn(window, "open").mockReturnValue(null);
    stream.current = serveOrderStream(fakeApi());
  });
  afterEach(() => {
    stream.current = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const live = () => {
    if (!stream.current) throw new Error("No order stream outside a test");
    return stream.current;
  };
  return {
    get opened() {
      return live().opened;
    },
    get lastEventId() {
      return live().lastEventId;
    },
    send: (event) => live().send(event),
    drop: () => live().drop(),
    end: () => live().end(),
  };
}

/** The order page at the order's own address, the fake server answering it with `page`. A test
 * answers what comes next with `server.on`. */
export function renderOrderPage(page: Page = orderPage(), query = "") {
  const server = fakeApi().on("GET", "/api/orders/{receipt}", () => page);
  renderAt(`/orders/${page.receipt}${query}`, {
    "/orders/:receipt": <OrderPage />,
    "/orders": <p>orders list</p>,
  });
  return server;
}

/** The fake server's answer to the order page from now on. */
export function answerOrder(server: FakeApi, page: Page) {
  server.on("GET", "/api/orders/{receipt}", () => page);
}

/** How many times the page loaded the order. */
export function orderLoads(server: FakeApi, receipt: number): number {
  return server.sent("GET", `/api/orders/${receipt}`).length;
}
