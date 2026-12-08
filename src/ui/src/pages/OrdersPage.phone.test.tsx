import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as ordersApi from "../api/orders";
import type { OrderList } from "../api/orders";
import { must } from "../test/helpers";
import { NOW, orderRow } from "../test/orders";
import { onPhone } from "../test/touch";
import { OrdersPage } from "./OrdersPage";

/** Orders on a phone (interactions, *Phone*): one card per order, filtered by the status
 * chips. */

const LIST: OrderList = {
  needs_you: 1,
  synced_at: "2026-12-02T14:46:00Z",
  extension_alert: null,
  orders: [
    orderRow(),
    orderRow({
      receipt: 4269902218,
      buyer_first_name: "Lena",
      listing: "Metal Pet Tee",
      status: "proof_sent",
      label: "Proof sent",
      group: "waiting",
      next: "Waiting for Lena to reply",
      answers: {},
    }),
    orderRow({
      receipt: 4268000001,
      status: "shipped",
      label: "Shipped",
      group: "done",
      next: "Shipped",
      answers: {},
    }),
  ],
};

function renderPage(path = "/orders") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/orders/:receipt" element={<p>order page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
  vi.spyOn(ordersApi, "listOrders").mockResolvedValue(LIST);
  onPhone();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Orders on a phone", () => {
  it("opens on what needs you, one card per order with its status, item, next step and ship-by", async () => {
    renderPage();

    const list = await screen.findByRole("list", { name: "Needs you orders" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    const row = must(rows[0]);
    expect(within(row).getByText("Hannah")).toBeInTheDocument();
    expect(within(row).getAllByText("Pick a proof")).toHaveLength(1);
    expect(within(row).getByText("Western Pet Portrait Tee · Ivory · L")).toBeInTheDocument();
    expect(within(row).getByText("Pick the design for Hannah's proof")).toBeInTheDocument();
    expect(within(row).getByText("Ship by 9 Dec")).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: /Send/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("heads a card with its status, not the name of a stage still to come", async () => {
    vi.mocked(ordersApi.listOrders).mockResolvedValue({
      ...LIST,
      orders: [
        orderRow({
          custom: false,
          phase: "follow_ups",
          label: "Waiting to ship",
          group: "waiting",
          next: "Printify ships it by 12 Dec",
          stages: [
            { name: "Ordered", state: "done" },
            { name: "Shipped", state: "now" },
            { name: "Delivered", state: "todo" },
            { name: "Check-in", state: "todo" },
            { name: "Review", state: "todo" },
          ],
        }),
      ],
    });
    renderPage();

    const list = await screen.findByRole("list", { name: "All orders" });
    const card = must(within(list).getAllByRole("listitem")[0]);
    expect(within(card).getAllByText("Waiting to ship")).toHaveLength(1);
    expect(within(card).queryByText("Shipped")).not.toBeInTheDocument();
  });

  it("sends a due message from the order its card's Send button opens", async () => {
    vi.mocked(ordersApi.listOrders).mockResolvedValue({
      ...LIST,
      orders: [
        orderRow({
          receipt: 4238047463,
          custom: false,
          phase: "follow_ups",
          buyer_first_name: "Meagan",
          label: "Send shipped note",
          ship_by: null,
          follow_up: {
            standing: "due",
            due: "shipped",
            message: "Hi Meagan,",
            conversation_id: null,
            reply_action: null,
            can_prepare_review_request: false,
          },
        }),
      ],
    });
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Send" }));

    expect(screen.getByText("order page")).toBeInTheDocument();
  });

  it("filters by the status chips, each with its count", async () => {
    renderPage();

    const chips = await screen.findByRole("radiogroup", { name: "Status" });
    expect(within(chips).getByRole("radio", { name: /^Needs you/ })).toBeChecked();
    expect(within(chips).getByRole("radio", { name: /^Needs you/ })).toHaveTextContent(
      "Needs you1",
    );
    await userEvent.click(within(chips).getByRole("radio", { name: /^All/ }));
    expect(
      within(screen.getByRole("list", { name: "All orders" })).getAllByRole("listitem"),
    ).toHaveLength(3);
    await userEvent.click(within(chips).getByRole("radio", { name: /^Waiting/ }));
    expect(screen.getByText("Lena")).toBeInTheDocument();
    expect(screen.queryByText("Hannah")).not.toBeInTheDocument();
  });

  it("opens all orders when none needs you", async () => {
    vi.mocked(ordersApi.listOrders).mockResolvedValue({
      ...LIST,
      orders: LIST.orders.filter((row) => row.group !== "needs_you"),
    });
    renderPage();

    expect(await screen.findByRole("list", { name: "All orders" })).toBeInTheDocument();
  });

  it("opens an order from its row", async () => {
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: /Hannah/ }));

    expect(screen.getByText("order page")).toBeInTheDocument();
  });

  it("syncs orders", async () => {
    vi.spyOn(ordersApi, "syncOrders").mockResolvedValue(LIST);
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Sync orders" }));

    expect(ordersApi.syncOrders).toHaveBeenCalled();
  });

  it("shows the listing the Listings page opened it on, which can be cleared", async () => {
    renderPage("/orders?listing=Metal%20Pet%20Tee");

    const list = await screen.findByRole("list", { name: "All orders" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(within(list).getByText("Lena")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Metal Pet Tee: show every order" }));
    expect(screen.getByText("Hannah")).toBeInTheDocument();
  });
});
