import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as ordersApi from "../api/orders";
import type { OrderList } from "../api/orders";
import { NOW, orderRow } from "../test/orders";
import { CustomOrdersPage } from "./CustomOrdersPage";

const LIST: OrderList = {
  needs_you: 2,
  synced_at: "2026-12-02T14:46:00Z",
  extension_alert: null,
  orders: [
    orderRow(),
    orderRow({
      receipt: 4271402275,
      buyer_first_name: "Noor",
      listing: "Metal Pet Tee",
      status: "blocked",
      label: "Blocked",
      next: "Start T3 Code",
      answers: { photo: "photo/1.jpg", name: "Maple" },
    }),
    orderRow({
      receipt: 4269902218,
      buyer_first_name: "Lena",
      status: "proof_sent",
      label: "Proof sent",
      group: "waiting",
      next: "Waiting for Lena to reply",
      answers: {},
    }),
    orderRow({
      receipt: 4268000001,
      buyer_first_name: "Ava",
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
        <Route path="/orders" element={<CustomOrdersPage />} />
        <Route path="/orders/:receipt" element={<p>order page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

function group(name: string) {
  return screen.getByRole("region", { name });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
  vi.spyOn(ordersApi, "listOrders").mockResolvedValue(LIST);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("CustomOrdersPage", () => {
  it("groups the orders by what they need next", async () => {
    renderPage();

    const needsYou = await screen.findByRole("region", { name: "Needs you" });
    expect(within(needsYou).getByText("#4271093384")).toBeInTheDocument();
    expect(within(needsYou).getByText("#4271402275")).toBeInTheDocument();
    expect(within(group("Waiting")).getByText("#4269902218")).toBeInTheDocument();
    expect(within(group("Done")).getByText("#4268000001")).toBeInTheDocument();
  });

  it("shows each row's listing, variant, status, next step and ship-by date", async () => {
    renderPage();

    const row = (await screen.findByText("#4271093384")).closest("tr") as HTMLElement;
    expect(within(row).getByText("Western Pet Portrait Tee")).toBeInTheDocument();
    expect(within(row).getByText("Ivory · L")).toBeInTheDocument();
    expect(within(row).getByText("Pick a proof")).toBeInTheDocument();
    expect(within(row).getByText("Pick the design for Hannah's proof")).toBeInTheDocument();
    expect(within(row).getByText("9 Dec")).toBeInTheDocument();
    expect(within(row).getByText("Hannah · Yesterday")).toBeInTheDocument();
  });

  it("says when it last synced with Etsy", async () => {
    renderPage();

    expect(await screen.findByText("Synced with Etsy 14 minutes ago")).toBeInTheDocument();
  });

  it("searches by order, buyer and pet", async () => {
    renderPage();
    const search = await screen.findByPlaceholderText("Search by order, buyer or pet…");

    fireEvent.change(search, { target: { value: "maple" } });
    expect(screen.getByText("#4271402275")).toBeInTheDocument();
    expect(screen.queryByText("#4271093384")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Waiting" })).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "lena" } });
    expect(screen.getByText("#4269902218")).toBeInTheDocument();

    fireEvent.change(search, { target: { value: "42710933" } });
    expect(screen.getByText("#4271093384")).toBeInTheDocument();
    expect(screen.queryByText("#4271402275")).not.toBeInTheDocument();
  });

  it("filters to one custom listing", async () => {
    renderPage();
    const listing = await screen.findByRole("combobox", { name: "Listing" });

    fireEvent.change(listing, { target: { value: "Metal Pet Tee" } });

    expect(screen.getByText("#4271402275")).toBeInTheDocument();
    expect(screen.queryByText("#4271093384")).not.toBeInTheDocument();
    expect(
      within(listing)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["All custom listings", "Metal Pet Tee", "Western Pet Portrait Tee"]);
  });

  it("opens on the listing the Listings page's orders link names", async () => {
    renderPage("/orders?listing=Metal+Pet+Tee");
    expect(await screen.findByRole("combobox", { name: "Listing" })).toHaveValue("Metal Pet Tee");
    expect(screen.queryByText("#4271093384")).not.toBeInTheDocument();
  });

  it("opens an order from anywhere on its row", async () => {
    renderPage();

    fireEvent.click(await screen.findByText("Pick the design for Hannah's proof"));

    expect(await screen.findByText("order page")).toBeInTheDocument();
  });

  it("syncs with Etsy now and shows what came in", async () => {
    const synced: OrderList = {
      ...LIST,
      synced_at: NOW.toISOString(),
      orders: [...LIST.orders, orderRow({ receipt: 4272000000, buyer_first_name: "Sam" })],
    };
    const sync = vi.spyOn(ordersApi, "syncOrders").mockResolvedValue(synced);
    renderPage();
    await screen.findByRole("button", { name: "Sync orders" });
    const loads = vi.mocked(ordersApi.listOrders).mock.calls.length;
    vi.mocked(ordersApi.listOrders).mockResolvedValue(synced);

    await userEvent.click(screen.getByRole("button", { name: "Sync orders" }));

    expect(sync).toHaveBeenCalledOnce();
    // Every list loads again, the nav's count of orders that need the seller included.
    await waitFor(() =>
      expect(vi.mocked(ordersApi.listOrders).mock.calls.length).toBeGreaterThan(loads),
    );
    expect(await screen.findByText("#4272000000")).toBeInTheDocument();
    expect(screen.getByText("Synced with Etsy a moment ago")).toBeInTheDocument();
  });

  it("says why a sync failed", async () => {
    vi.spyOn(ordersApi, "syncOrders").mockRejectedValue(
      new ordersApi.OrdersApiError("The sync with Etsy didn't finish."),
    );
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Sync orders" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("The sync with Etsy didn't finish.");
  });

  it("loads the orders again when the window regains focus", async () => {
    const list = vi.mocked(ordersApi.listOrders);
    renderPage();
    await screen.findByText("#4271093384");
    list.mockResolvedValue({ ...LIST, orders: [orderRow({ receipt: 4273000000 })] });

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(() => expect(screen.getByText("#4273000000")).toBeInTheDocument());
  });

  it("shows the extension's capture alert", async () => {
    const alert =
      "The extension found no messages on an Etsy conversation. Etsy may have changed its page; buyer replies aren't reaching the app.";
    vi.mocked(ordersApi.listOrders).mockResolvedValue({ ...LIST, extension_alert: alert });
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(alert);
  });

  it("shows the intake alert with Sync now, which clears it once a sync works", async () => {
    const alert =
      "The last 3 order syncs with Etsy failed, so new orders and cancellations may be missing: Etsy is down";
    vi.mocked(ordersApi.listOrders)
      .mockResolvedValueOnce({ ...LIST, intake_alert: alert })
      .mockResolvedValue({ ...LIST, intake_alert: null });
    const sync = vi
      .spyOn(ordersApi, "syncOrders")
      .mockResolvedValue({ ...LIST, intake_alert: null });
    renderPage();

    const banner = await screen.findByText(alert);
    await userEvent.click(
      within(banner.closest(".co-intake-alert") as HTMLElement).getByRole("button", {
        name: "Sync now",
      }),
    );

    expect(sync).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByText(alert)).toBeNull());
  });

  it("explains an empty page", async () => {
    vi.mocked(ordersApi.listOrders).mockResolvedValue({
      orders: [],
      needs_you: 0,
      synced_at: null,
      extension_alert: null,
    });
    renderPage();

    expect(await screen.findByText("No custom orders yet")).toBeInTheDocument();
    expect(screen.getByText("Not synced with Etsy yet")).toBeInTheDocument();
  });
});
