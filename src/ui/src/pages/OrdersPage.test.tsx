import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as followUpsApi from "../api/followUps";
import * as listingsApi from "../api/listings";
import * as ordersApi from "../api/orders";
import type { OrderList } from "../api/orders";
import { NOW, orderRow } from "../test/orders";
import { listingDetail, listingEtsy } from "../test/listings";
import { OrdersPage } from "./OrdersPage";

/** A regular order with its shipped note due. */
const REGULAR = orderRow({
  receipt: 4238047463,
  custom: false,
  phase: "follow_ups",
  buyer_first_name: "Meagan",
  listing: "Accountant Christmas Shirt",
  variant: "Crimson · M",
  status: null,
  label: "Send shipped note",
  next: "Shipped 2 Dec with UPS",
  answers: {},
  photo: null,
  design: "accountant-christmas",
  ship_by: null,
  follow_up: {
    standing: "due",
    due: "shipped",
    message: "Hi Meagan,",
    conversation_id: null,
    reply_action: null,
    can_prepare_review_request: false,
  },
});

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
    REGULAR,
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

function group(name: string) {
  return screen.getByRole("region", { name });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
  vi.spyOn(ordersApi, "listOrders").mockResolvedValue(LIST);
  vi.spyOn(listingsApi, "getListing").mockResolvedValue(
    listingDetail({ media: ["common-media/cover.png"] }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("OrdersPage", () => {
  it("uses the first Etsy listing image for a regular order", async () => {
    const image = "https://i.etsystatic.com/il_570xN.123.jpg";
    vi.mocked(ordersApi.listOrders).mockResolvedValueOnce({
      ...LIST,
      orders: [{ ...REGULAR, listing_image_url: image }],
    });
    renderPage();

    const row = (await screen.findByText("#4238047463")).closest("tr");
    expect(row?.querySelector("img")).toHaveAttribute("src", image);
  });

  it("groups the orders by what they need next", async () => {
    renderPage();

    const needsYou = await screen.findByRole("region", { name: "Needs you" });
    expect(within(needsYou).getByText("#4271093384")).toBeInTheDocument();
    expect(within(needsYou).getByText("#4271402275")).toBeInTheDocument();
    expect(within(group("Waiting")).getByText("#4269902218")).toBeInTheDocument();
    expect(within(group("Done")).getByText("#4268000001")).toBeInTheDocument();
  });

  it("uses the purchased colour from the listing's variation mockups", async () => {
    vi.mocked(listingsApi.getListing).mockResolvedValueOnce(
      listingDetail({
        etsy: listingEtsy({ variation_images: "folded" }),
        media: [
          { template: "cover", colour: "ivory" },
          { template: "cover", colour: "crimson" },
          { template: "folded", colour: "crimson" },
        ],
      }),
    );
    renderPage();

    const row = (await screen.findByText("#4238047463")).closest("tr");
    await waitFor(() =>
      expect(row?.querySelector("img")).toHaveAttribute(
        "src",
        expect.stringContaining("template=folded&colour=crimson"),
      ),
    );
  });

  it("shows each row's listing, variant, status, next step and ship-by date", async () => {
    renderPage();

    const row = (await screen.findByText("#4271093384")).closest("tr") as HTMLElement;
    expect(within(row).getByText("Western Pet Portrait Tee · Ivory · L")).toBeInTheDocument();
    expect(within(row).getByText("Pick a proof")).toBeInTheDocument();
    expect(within(row).getByText("Pick the design for Hannah's proof")).toBeInTheDocument();
    expect(within(row).getByText("9 Dec")).toBeInTheDocument();
    expect(within(row).getByText("Hannah · Yesterday")).toBeInTheDocument();
  });

  it("shows each row's stages as a chain beside its status, naming the current one", async () => {
    renderPage();

    const row = (await screen.findByText("#4271093384")).closest("tr") as HTMLElement;
    const chain = within(row).getByRole("list", { name: "Order progress" });
    expect(within(chain).getAllByRole("listitem")).toHaveLength(5);
    expect(within(chain).getByLabelText("Proof: Your move")).toBeInTheDocument();
    expect(within(row).getByText("Proof", { selector: ".co-status__stage" })).toBeInTheDocument();
  });

  it("says when it last synced with Etsy", async () => {
    renderPage();

    expect(await screen.findByText("Synced with Etsy 14 minutes ago")).toBeInTheDocument();
  });

  it("searches by order, buyer and pet", async () => {
    renderPage();
    const search = await screen.findByPlaceholderText("Search by order, buyer, item or pet…");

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

  it("filters to custom orders, regular orders or one custom listing", async () => {
    renderPage();
    const show = await screen.findByRole("combobox", { name: "Show" });

    fireEvent.change(show, { target: { value: "listing:Metal Pet Tee" } });
    expect(screen.getByText("#4271402275")).toBeInTheDocument();
    expect(screen.queryByText("#4271093384")).not.toBeInTheDocument();

    fireEvent.change(show, { target: { value: "regular" } });
    expect(screen.getByText("#4238047463")).toBeInTheDocument();
    expect(screen.queryByText("#4271402275")).not.toBeInTheDocument();

    fireEvent.change(show, { target: { value: "custom" } });
    expect(screen.queryByText("#4238047463")).not.toBeInTheDocument();
    expect(
      within(show)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual([
      "All orders",
      "Custom orders",
      "Regular orders",
      "Metal Pet Tee",
      "Western Pet Portrait Tee",
    ]);
  });

  it("opens on the listing the Listings page's orders link names", async () => {
    renderPage("/orders?listing=Metal+Pet+Tee");
    expect(await screen.findByRole("combobox", { name: "Show" })).toHaveValue(
      "listing:Metal Pet Tee",
    );
    expect(screen.queryByText("#4271093384")).not.toBeInTheDocument();
  });

  it("tags each order custom or regular", async () => {
    renderPage();

    const custom = (await screen.findByText("#4271093384")).closest("tr") as HTMLElement;
    const regular = screen.getByText("#4238047463").closest("tr") as HTMLElement;
    expect(within(custom).getByText("Custom")).toBeInTheDocument();
    expect(within(regular).getByText("Regular")).toBeInTheDocument();
    await waitFor(() =>
      expect(regular.querySelector("img")).toHaveAttribute(
        "src",
        "/api/common-media/cover.png/file",
      ),
    );
  });

  it("shows the message due in a condensed Next card and sends it from the row", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderPage();
    const row = (await screen.findByText("#4238047463")).closest("tr") as HTMLElement;
    expect(within(row).getByText("Send Meagan the shipped note")).toBeInTheDocument();
    expect(within(row).getByText("Hi Meagan,")).toBeInTheDocument();

    await userEvent.click(within(row).getByRole("button", { name: "Send on Etsy" }));

    expect(open).toHaveBeenCalledWith(
      expect.stringMatching(/\/your\/orders\/sold\?order_id=4238047463#studio-assist=shipped$/),
      "_blank",
      "noopener",
    );
    expect(within(row).getByRole("button", { name: "Opened on Etsy" })).toBeInTheDocument();
    expect(screen.queryByText("order page")).not.toBeInTheDocument();
  });

  it("marks a message sent from the row, then loads the list again", async () => {
    const sent = vi.spyOn(followUpsApi, "markSent").mockResolvedValue({} as never);
    renderPage();
    const row = (await screen.findByText("#4238047463")).closest("tr") as HTMLElement;
    const loads = vi.mocked(ordersApi.listOrders).mock.calls.length;

    await userEvent.click(within(row).getByRole("button", { name: "Mark as sent" }));

    expect(sent).toHaveBeenCalledWith(4238047463, "shipped");
    await waitFor(() =>
      expect(vi.mocked(ordersApi.listOrders).mock.calls.length).toBeGreaterThan(loads),
    );
    expect(screen.queryByText("order page")).not.toBeInTheDocument();
  });

  it("asks whether a reply the app couldn't read is happy, right in the row", async () => {
    const read = vi.spyOn(followUpsApi, "readAs").mockResolvedValue({} as never);
    vi.mocked(ordersApi.listOrders).mockResolvedValue({
      ...LIST,
      orders: [
        {
          ...REGULAR,
          label: "Read Meagan's reply",
          next: "“The sleeves are too short”",
          follow_up: {
            standing: "reply_to_read",
            due: null,
            message: null,
            conversation_id: null,
            reply_action: "read",
            can_prepare_review_request: false,
          },
        },
      ],
    });
    renderPage();

    expect(await screen.findByText("Is Meagan happy?")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "They're happy" }));
    expect(read).toHaveBeenCalledWith(4238047463, "happy");
  });

  it("can prepare a review request from the order row", async () => {
    const prepare = vi.spyOn(followUpsApi, "prepareReviewRequest").mockResolvedValue({} as never);
    vi.mocked(ordersApi.listOrders).mockResolvedValueOnce({
      ...LIST,
      orders: [
        {
          ...REGULAR,
          group: "waiting",
          label: "Waiting for a reply",
          follow_up: {
            standing: "waiting_for_reply",
            due: null,
            message: null,
            conversation_id: 1489203317,
            reply_action: null,
            can_prepare_review_request: true,
          },
        },
      ],
    });
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Prepare review request" }));

    expect(prepare).toHaveBeenCalledWith(4238047463);
    expect(screen.queryByText("order page")).not.toBeInTheDocument();
  });

  it("presses a custom order's Next card button from the row", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    vi.mocked(ordersApi.listOrders).mockResolvedValue({
      ...LIST,
      orders: [
        orderRow({
          next_body: "Pick a version and check the mockup.",
          action: { label: "Send proof for approval", does: "etsy", message: "proof", url: null },
        }),
      ],
    });
    renderPage();

    expect(await screen.findByText("Pick a version and check the mockup.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Send proof for approval" }));

    expect(open).toHaveBeenCalledWith(
      expect.stringMatching(/order_id=4271093384#studio-assist=proof$/),
      "_blank",
      "noopener",
    );
  });

  it("folds away all but the latest finished orders", async () => {
    const done = Array.from({ length: 10 }, (_, i) =>
      orderRow({ receipt: 4260000000 + i, group: "done", label: "Reviewed", next: "Left 5 stars" }),
    );
    vi.mocked(ordersApi.listOrders).mockResolvedValue({ ...LIST, orders: done });
    renderPage();
    const finished = await screen.findByRole("region", { name: "Done" });
    expect(within(finished).getAllByRole("row")).toHaveLength(9);

    await userEvent.click(screen.getByRole("button", { name: "Show all 10 finished" }));

    expect(within(finished).getAllByRole("row")).toHaveLength(11);
  });

  it("switches to the follow-up messages and back", async () => {
    renderPage();
    await screen.findByText("#4271093384");

    expect(screen.getByRole("tab", { name: /Orders/ })).toHaveTextContent("Orders2");
    await userEvent.click(screen.getByRole("tab", { name: "Follow-up messages" }));

    expect(screen.getByRole("tab", { name: "Follow-up messages" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.queryByText("#4271093384")).not.toBeInTheDocument();
  });

  it("says when the last follow-ups sync couldn't finish", async () => {
    vi.mocked(ordersApi.listOrders).mockResolvedValue({
      ...LIST,
      sync_error: "Printify deliveries: down",
    });
    renderPage();

    expect(
      await screen.findByText(/couldn't finish everything: Printify deliveries: down/),
    ).toBeInTheDocument();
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

    expect(await screen.findByText("No orders yet")).toBeInTheDocument();
    expect(screen.getByText("Not synced with Etsy yet")).toBeInTheDocument();
  });
});
