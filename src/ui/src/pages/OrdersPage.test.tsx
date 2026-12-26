import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLocation } from "react-router-dom";
import type { paths } from "../api/schema";
import type { OrderList, OrderRow } from "../api/orders";
import { nextCard, NOW, orderRow, serveOrders, stepMessage } from "../test/orders";
import { listingDetail, listingEtsy, fakeListings } from "../test/listings";
import { OrdersPage } from "./OrdersPage";
import { renderAt } from "../test/router";
import { type FakeApi, refusal } from "../test/api";
import { must } from "../test/helpers";
import { choiceTexts, filterChoices, pickFilter, removeFilter } from "../test/filters";
import { drag, onPhone, swipeCardOpen } from "../test/touch";

/** A regular order with its shipped note due. */
/** A regular order, its shipped note due unless `overrides` say. */
const regular = (overrides: Partial<OrderRow> = {}) =>
  orderRow({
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
    ...overrides,
  });
const REGULAR = regular();

/** The shipped note the seller approved, on its way: `says` where it has got to. */
const onItsWay = (says: string): OrderRow["next_step"] => ({
  ...REGULAR.next_step,
  kind: "on_its_way",
  title: "Shipped note on its way to Sam",
  body: "Approved. Chrome sends it on Etsy.",
  primary: null,
  message: stepMessage("wait", { kind: "shipped", says }),
});

/** A custom order's proof to send, reviewed at the order. */
const PROOF_STEP: OrderRow["next_step"] = {
  kind: "custom",
  ...nextCard(),
  message: stepMessage("review", { kind: "proof", review: "Review the proof" }),
};

const LIST: OrderList = {
  needs_you: 2,
  synced_at: "2026-12-02T14:46:00Z",
  extension_alert: null,
  orders: [
    orderRow(),
    orderRow({
      receipt: 4271402275,
      buyer_first_name: "Noor",
      people: { buyer: "Noor", recipient: "Noor" },
      listing: "Metal Pet Tee",
      status: "blocked",
      label: "Blocked",
      next: "Start T3 Code",
      answers: { photo: "photo/1.jpg", name: "Maple" },
    }),
    orderRow({
      receipt: 4269902218,
      buyer_first_name: "Lena",
      people: { buyer: "Lena", recipient: "Lena" },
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

/** The order page's stand-in says where in the page it opened. */
function OrderStandIn() {
  return <p>order page{useLocation().hash}</p>;
}

function renderPage(path = "/orders") {
  return renderAt(path, {
    "/orders": <OrdersPage />,
    "/orders/:receipt": <OrderStandIn />,
  });
}

/** The phone's section headings with their counts. */
const headings = () =>
  screen
    .getAllByRole("heading", { level: 2 })
    .filter((heading) => heading.closest("[role=dialog]") === null)
    .map((heading) => heading.textContent);

let server: FakeApi;

const listLoads = () => server.sent("GET", "/api/orders").length;

/** Meagan's order's follow-ups take a write at `route`, answering with no page (a 204), and
 * the list the page loads next shows her order as `after`. */
function moves(route: keyof paths, after: OrderRow) {
  server.on("POST", route, () => {
    server.on("GET", "/api/orders", () => ({ ...LIST, orders: [after] }));
    return new Response(null, { status: 204 });
  });
}

/** The writes Meagan's order's follow-ups took at `route`, with their bodies. */
const taken = (route: string) =>
  server.sent("POST", `/api/follow-ups/4238047463/${route}`).map((request) => request.body);

const WAITING_FOR_REPLY = {
  standing: "waiting_for_reply",
  due: null,
  message: null,
  conversation_id: 1489203317,
  reply_action: null,
  can_prepare_review_request: true,
} as const;

function group(name: string) {
  return screen.getByRole("region", { name });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
  server = serveOrders(LIST);
  fakeListings().getListing.mockResolvedValue(listingDetail({ media: ["common-media/cover.png"] }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("OrdersPage", () => {
  it("uses the first Etsy listing image for a regular order", async () => {
    const image = "https://i.etsystatic.com/il_570xN.123.jpg";
    serveOrders({
      ...LIST,
      orders: [regular({ listing_image_url: image })],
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
    fakeListings().getListing.mockResolvedValueOnce(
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
    expect(within(row).getByText(/^Western Pet Portrait Tee · Ivory · L/)).toBeInTheDocument();
    expect(within(row).getByText("Pick a proof")).toBeInTheDocument();
    expect(within(row).getByText("Pick the design for Hannah's proof")).toBeInTheDocument();
    expect(within(row).getByText("In 7 days")).toBeInTheDocument();
    expect(within(row).getByText(/ · Yesterday$/)).toBeInTheDocument();
  });

  it("shows each row's stages as a chain under its status, without naming a stage beside it", async () => {
    renderPage();

    const row = (await screen.findByText("#4271093384")).closest("tr") as HTMLElement;
    const chain = within(row).getByRole("list", { name: "Order progress" });
    expect(within(chain).getAllByRole("listitem")).toHaveLength(5);
    expect(within(chain).getByLabelText("Proof: Your move")).toBeInTheDocument();
    expect(row.querySelector(".co-status__stage")).toBeNull();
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
    await screen.findByText("#4271093384");

    expect(choiceTexts("Custom listing").map((text) => text.replace(/\d/g, ""))).toEqual([
      "Any",
      "Metal Pet Tee",
      "Western Pet Portrait Tee",
    ]);
    pickFilter("Custom listing", "Metal Pet Tee");
    expect(screen.getByText("#4271402275")).toBeInTheDocument();
    expect(screen.queryByText("#4271093384")).not.toBeInTheDocument();

    removeFilter("listing:Metal Pet Tee");
    pickFilter("Type", "Regular");
    expect(screen.getByText("#4238047463")).toBeInTheDocument();
    expect(screen.queryByText("#4271402275")).not.toBeInTheDocument();

    pickFilter("Type", "Custom");
    expect(screen.queryByText("#4238047463")).not.toBeInTheDocument();
    expect(screen.getByText("#4271402275")).toBeInTheDocument();
  });

  it("filters by status, keeping the desktop's groups", async () => {
    renderPage();
    await screen.findByText("#4271093384");

    pickFilter("Status", "Waiting");
    expect(group("Waiting")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Needs you" })).not.toBeInTheDocument();
  });

  it("opens on the listing the Listings page's orders link names", async () => {
    renderPage("/orders?listing=Metal+Pet+Tee");
    expect(
      await screen.findByRole("button", { name: "Remove listing:Metal Pet Tee" }),
    ).toBeInTheDocument();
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
        "/api/files/common-media/shop/cover.png?thumbnail=1",
      ),
    );
  });

  it("shows the message due in a condensed Next card and opens the order at it to send", async () => {
    renderPage();
    const row = (await screen.findByText("#4238047463")).closest("tr") as HTMLElement;
    expect(within(row).getByText("Send Meagan the shipped note")).toBeInTheDocument();
    expect(within(row).getByText("Hi Meagan,")).toBeInTheDocument();
    expect(
      within(row).queryByRole("button", { name: /Send on Etsy|Copy/ }),
    ).not.toBeInTheDocument();

    await userEvent.click(within(row).getByRole("link", { name: "Review & send" }));

    expect(screen.getByText("order page#outgoing")).toBeInTheDocument();
  });

  it("says how a message the seller approved is going, in place of its send button", async () => {
    serveOrders({ ...LIST, orders: [{ ...REGULAR, next_step: onItsWay("Sending…") }] });
    renderPage();
    const row = (await screen.findByText("#4238047463")).closest("tr") as HTMLElement;

    expect(within(row).getByText("Shipped note on its way to Sam")).toBeInTheDocument();
    expect(within(row).getByText("Sending…")).toBeInTheDocument();
    expect(within(row).queryByRole("link", { name: "Review & send" })).not.toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: "Mark as sent" })).not.toBeInTheDocument();
  });

  it.each(["standing", "reply", "review_request"] as const)(
    "says a message didn't send on a %s row, whose step sends nothing",
    async (kind) => {
      const step = {
        ...REGULAR.next_step,
        kind,
        primary: null,
        message: stepMessage("settle", { kind: "shipped", says: "Not sent: open the order" }),
      };
      serveOrders({ ...LIST, orders: [{ ...REGULAR, next_step: step }] });
      renderPage();
      const row = (await screen.findByText("#4238047463")).closest("tr") as HTMLElement;

      expect(within(row).getByText("Not sent: open the order")).toHaveClass("text-danger");
    },
  );

  it("marks a message sent from the row, then loads the list again", async () => {
    moves(
      "/api/follow-ups/{receipt}/sent",
      regular({
        group: "waiting",
        label: "On the way",
        next: "Delivery expected 6 Dec",
        follow_up: {
          ...WAITING_FOR_REPLY,
          standing: "on_the_way",
          can_prepare_review_request: false,
        },
      }),
    );
    renderPage();
    const row = (await screen.findByText("#4238047463")).closest("tr") as HTMLElement;
    const loads = listLoads();

    await userEvent.click(within(row).getByRole("button", { name: "Mark as sent" }));

    expect(await screen.findByText("Delivery expected 6 Dec")).toBeInTheDocument();
    expect(taken("sent")).toEqual([{ kind: "shipped" }]);
    expect(listLoads()).toBeGreaterThan(loads);
    expect(screen.queryByText("order page")).not.toBeInTheDocument();
  });

  it("asks whether a reply the app couldn't read is happy, right in the row", async () => {
    moves("/api/follow-ups/{receipt}/reading", regular({ follow_up: WAITING_FOR_REPLY }));
    serveOrders({
      ...LIST,
      orders: [
        regular({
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
        }),
      ],
    });
    renderPage();

    expect(await screen.findByText("Is Meagan happy?")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "They're happy" }));

    expect(
      await screen.findByRole("button", { name: "Prepare review request" }),
    ).toBeInTheDocument();
    expect(taken("reading")).toEqual([{ reading: "happy" }]);
    expect(screen.queryByText("Is Meagan happy?")).not.toBeInTheDocument();
  });

  it("can prepare a review request from the order row", async () => {
    moves(
      "/api/follow-ups/{receipt}/prepare-review-request",
      regular({
        follow_up: {
          ...WAITING_FOR_REPLY,
          standing: "due",
          due: "review-request",
          message: "Would you leave a review?",
          can_prepare_review_request: false,
        },
      }),
    );
    serveOrders({
      ...LIST,
      orders: [
        regular({ group: "waiting", label: "Waiting for a reply", follow_up: WAITING_FOR_REPLY }),
      ],
    });
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Prepare review request" }));

    expect(await screen.findByText("Would you leave a review?")).toBeInTheDocument();
    expect(taken("prepare-review-request")).toHaveLength(1);
    expect(screen.queryByText("order page")).not.toBeInTheDocument();
  });

  it("opens a custom order at its proof to send from the row", async () => {
    serveOrders({
      ...LIST,
      orders: [orderRow({ next_step: PROOF_STEP })],
    });
    renderPage();

    expect(await screen.findByText("Pick a version and check the mockup.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Review & send" }));

    expect(screen.getByText("order page#outgoing")).toBeInTheDocument();
  });

  it("folds away all but the latest finished orders", async () => {
    const done = Array.from({ length: 10 }, (_, i) =>
      orderRow({ receipt: 4260000000 + i, group: "done", label: "Reviewed", next: "Left 5 stars" }),
    );
    serveOrders({ ...LIST, orders: done });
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
    serveOrders({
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
    server.on("POST", "/api/orders/sync", () => synced);
    renderPage();
    await screen.findByRole("button", { name: "Sync orders" });
    const loads = listLoads();

    await userEvent.click(screen.getByRole("button", { name: "Sync orders" }));

    expect(server.sent("POST", "/api/orders/sync")).toHaveLength(1);
    expect(await screen.findByText("#4272000000")).toBeInTheDocument();
    // The synced list is the one every list reads, the nav's count included: none loads again.
    expect(listLoads()).toBe(loads);
    expect(screen.getByText("Synced with Etsy a moment ago")).toBeInTheDocument();
  });

  it("says why a sync failed", async () => {
    server.on("POST", "/api/orders/sync", () => refusal(502, "The sync with Etsy didn't finish."));
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Sync orders" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("The sync with Etsy didn't finish.");
  });

  it("loads the orders again when the window regains focus", async () => {
    renderPage();
    await screen.findByText("#4271093384");
    serveOrders({ ...LIST, orders: [orderRow({ receipt: 4273000000 })] });

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(() => expect(screen.getByText("#4273000000")).toBeInTheDocument());
  });

  it("shows the extension's capture alert", async () => {
    const alert =
      "The extension found no messages on an Etsy conversation. Etsy may have changed its page; buyer replies aren't reaching the app.";
    serveOrders({ ...LIST, extension_alert: alert });
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(alert);
  });

  it("shows the intake alert with Sync now, which clears it once a sync works", async () => {
    const alert =
      "The last 3 order syncs with Etsy failed, so new orders and cancellations may be missing: Etsy is down";
    serveOrders({ ...LIST, intake_alert: alert });
    server.on("POST", "/api/orders/sync", () => {
      serveOrders({ ...LIST, intake_alert: null });
      return { ...LIST, intake_alert: null };
    });
    renderPage();

    const banner = await screen.findByText(alert);
    await userEvent.click(
      within(banner.closest(".co-intake-alert") as HTMLElement).getByRole("button", {
        name: "Sync now",
      }),
    );

    expect(server.sent("POST", "/api/orders/sync")).toHaveLength(1);
    await waitFor(() => expect(screen.queryByText(alert)).toBeNull());
  });

  it("explains an empty page", async () => {
    serveOrders({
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

/** Orders on a phone (interactions, *Phone*): one card per order, swiped for what its Next
 * step can do from the list. */
describe("Orders on a phone", () => {
  beforeEach(() => onPhone());

  it("opens on what needs you, one card per order with its status, item, next step and ship-by", async () => {
    renderPage();

    const list = await screen.findByRole("list", { name: "Needs you orders" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    const row = must(rows.find((r) => within(r).queryByText("Hannah") !== null));
    expect(within(row).getAllByText("Pick a proof")).toHaveLength(1);
    expect(within(row).getByText("Western Pet Portrait Tee")).toBeInTheDocument();
    expect(within(row).getByText("· Ivory · L")).toBeInTheDocument();
    expect(within(row).getByTitle(/^Etsy's ship-by date/)).toHaveTextContent("Due in 7 days");
    const blocked = must(rows.find((r) => within(r).queryByText("Noor") !== null));
    expect(within(blocked).getByText("Start T3 Code")).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: /Send/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("heads a card with its status, not the name of a stage still to come", async () => {
    serveOrders({
      ...LIST,
      orders: [
        orderRow({
          custom: false,
          phase: "follow_ups",
          label: "Waiting to ship",
          group: "waiting",
          next: "",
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

    const list = await screen.findByRole("list", { name: "Waiting orders" });
    const card = must(within(list).getAllByRole("listitem")[0]);
    expect(within(card).getAllByText("Waiting to ship")).toHaveLength(1);
    expect(within(card).queryByText("Shipped")).not.toBeInTheDocument();
  });

  it("swipes a due message's card to Send, which opens the order at the message", async () => {
    serveOrders({ ...LIST, orders: [REGULAR] });
    renderPage();

    const list = await screen.findByRole("list", { name: "Needs you orders" });
    swipeCardOpen(must(within(list).getAllByRole("listitem")[0]));
    await userEvent.click(screen.getByRole("button", { name: "Review & send" }));

    expect(screen.getByText("order page#outgoing")).toBeInTheDocument();
  });

  it("swipes a proof to send to the order, where the seller looks at it before sending", async () => {
    serveOrders({
      ...LIST,
      orders: [orderRow({ next_step: PROOF_STEP })],
    });
    renderPage();

    const list = await screen.findByRole("list", { name: "Needs you orders" });
    swipeCardOpen(must(within(list).getAllByRole("listitem")[0]));
    await userEvent.click(screen.getByRole("button", { name: "Review & send" }));

    expect(screen.getByText("order page#outgoing")).toBeInTheDocument();
  });

  it("swipes a message that didn't send only to the order", async () => {
    const message = stepMessage("settle", { kind: "shipped", review: "Review the note" });
    serveOrders({
      ...LIST,
      orders: [{ ...REGULAR, next_step: { ...REGULAR.next_step, message } }],
    });
    renderPage();

    const list = await screen.findByRole("list", { name: "Needs you orders" });
    swipeCardOpen(must(within(list).getAllByRole("listitem")[0]));
    await userEvent.click(screen.getByRole("button", { name: "Open the order" }));

    expect(screen.getByText("order page")).toBeInTheDocument();
  });

  it("swipes an unread reply's card to Happy or Not happy", async () => {
    moves(
      "/api/follow-ups/{receipt}/reading",
      regular({ group: "waiting", label: "Waiting for a reply", follow_up: WAITING_FOR_REPLY }),
    );
    serveOrders({
      ...LIST,
      orders: [
        regular({
          follow_up: {
            standing: "reply_to_read",
            due: null,
            message: null,
            conversation_id: null,
            reply_action: "read",
            can_prepare_review_request: false,
          },
        }),
      ],
    });
    renderPage();

    const list = await screen.findByRole("list", { name: "Needs you orders" });
    swipeCardOpen(must(within(list).getAllByRole("listitem")[0]));
    expect(screen.getByRole("button", { name: "Not happy" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "They're happy" }));

    expect(await screen.findByText("Waiting for a reply")).toBeInTheDocument();
    expect(taken("reading")).toEqual([{ reading: "happy" }]);
  });

  it("has no swipe on an order with nothing to do", async () => {
    serveOrders({ ...LIST, orders: LIST.orders.filter((row) => row.group === "done") });
    renderPage();

    const list = await screen.findByRole("list", { name: "Done orders" });
    swipeCardOpen(must(within(list).getAllByRole("listitem")[0]));
    expect(within(list).queryAllByRole("button", { name: /Open|Retry|Send/ })).toHaveLength(0);
  });

  it("filters by status in a sheet, each with its count", async () => {
    renderPage();
    await screen.findByRole("list", { name: "Needs you orders" });

    const chips = filterChoices("Status");
    expect(chips.getByRole("radio", { name: /^Needs you/ })).toBeChecked();
    expect(chips.getByRole("radio", { name: /^Needs you/ })).toHaveTextContent("Needs you3");
    pickFilter("Status", "Any");
    expect(screen.getByRole("status")).toHaveTextContent("Showing 5 of 5 orders");
    expect(headings()).toEqual(["Needs you 3", "Waiting 1", "Done 1"]);
    pickFilter("Status", "Waiting");
    expect(screen.getAllByText("Lena")[0]).toBeInTheDocument();
    expect(screen.queryByText("Hannah")).not.toBeInTheDocument();
  });

  it("opens all orders when none needs you", async () => {
    serveOrders({ ...LIST, orders: LIST.orders.filter((row) => row.group !== "needs_you") });
    renderPage();

    await screen.findByRole("list", { name: "Waiting orders" });
    expect(headings()).toEqual(["Waiting 1", "Done 1"]);
    expect(screen.getByRole("button", { name: "Search and filter orders" })).toBeInTheDocument();
  });

  it("searches every status from the button's sheet, and clears it from the list", async () => {
    renderPage();
    await userEvent.click(
      await screen.findByRole("button", { name: "Search and filter orders (on)" }),
    );

    await userEvent.type(screen.getByRole("searchbox", { name: "Search orders" }), "lena{Enter}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(headings()).toEqual(["Waiting 1"]);
    await userEvent.click(screen.getByRole("button", { name: "Clear the search" }));
    expect(headings()).toEqual(["Needs you 3"]);
  });

  it("keeps a search to the status the seller picked, and clears both when nothing matches", async () => {
    renderPage("/orders?status=done");
    await screen.findByRole("list", { name: "Done orders" });
    await userEvent.click(screen.getByRole("button", { name: /^Search and filter/ }));
    await userEvent.type(screen.getByRole("searchbox", { name: "Search orders" }), "lena{Enter}");

    expect(screen.getByText("No orders match.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear search and filters" }));

    expect(headings()).toEqual(["Needs you 3"]);
  });

  it("puts late orders first, then the ones that need a look", async () => {
    const people = (name: string) => ({ buyer: name, recipient: name });
    serveOrders({
      ...LIST,
      orders: [
        orderRow({ receipt: 1, people: people("Plain") }),
        orderRow({ receipt: 2, people: people("Stuck"), tone: "error", label: "Blocked" }),
        orderRow({
          receipt: 3,
          people: people("Late"),
          ship_by_risk: "It's still on hold in Printify",
        }),
      ],
    });
    renderPage();

    const list = await screen.findByRole("list", { name: "Needs you orders" });
    const cards = within(list).getAllByRole("listitem");
    expect(cards.map((card) => within(card).getByText(/^(Plain|Stuck|Late)$/).textContent)).toEqual(
      ["Late", "Stuck", "Plain"],
    );
  });

  it("switches to the follow-up messages from its title, without the orders' search", async () => {
    renderPage();
    await screen.findByRole("button", { name: /^Search and filter/ });

    await userEvent.click(screen.getByRole("tab", { name: "Follow-ups" }));

    expect(screen.queryByRole("button", { name: /^Search and filter/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Sync orders" })).toBeInTheDocument();
  });

  it("opens an order from its card", async () => {
    renderPage();

    await userEvent.click(await screen.findByRole("link", { name: /Hannah/ }));

    expect(screen.getByText("order page")).toBeInTheDocument();
  });

  it("syncs orders from the round button, which says how long ago it last did", async () => {
    server.on("POST", "/api/orders/sync", () => LIST);
    renderPage();

    expect(await screen.findByText("14m ago")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Sync orders" }));

    await waitFor(() => expect(server.sent("POST", "/api/orders/sync")).toHaveLength(1));
  });

  it("says under the head why a sync failed", async () => {
    server.on("POST", "/api/orders/sync", () => refusal(502, "Etsy didn't answer."));
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Sync orders" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Etsy didn't answer.");
  });

  it("shows the listing the Listings page opened it on, which can be cleared", async () => {
    renderPage("/orders?listing=Metal%20Pet%20Tee");

    const list = await screen.findByRole("list", { name: "Needs you orders" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(within(list).getAllByText("Noor")[0]).toBeInTheDocument();
    removeFilter("Metal Pet Tee");
    expect(screen.getAllByText("Hannah Webb")[0]).toBeInTheDocument();
  });
});

describe("an order's menu", () => {
  const ORDER = orderRow();
  const PRINTIFY = "https://printify.com/app/store/123/orders/1?searchKey=123.4";

  afterEach(() => vi.restoreAllMocks());

  async function rightClick(row = ORDER) {
    serveOrders({ ...LIST, orders: [row] });
    renderPage();
    const link = await screen.findByRole("link", { name: `#${row.receipt}` });
    fireEvent.contextMenu(link, { clientX: 300, clientY: 200 });
    return link;
  }

  it("opens the order on Etsy or in Printify from a right click", async () => {
    await rightClick();

    const etsy = screen.getByRole("menuitem", { name: "Open on Etsy" });
    expect(etsy).toHaveFocus();
    expect(etsy).toHaveAttribute(
      "href",
      `https://www.etsy.com/your/orders/sold?order_id=${ORDER.receipt}`,
    );
    const printify = screen.getByRole("menuitem", { name: "Open in Printify" });
    expect(printify).toHaveAttribute("href", PRINTIFY);
    expect(printify).toHaveAttribute("target", "_blank");
  });

  it("moves by arrow key and closes on Escape or a press outside, opening nothing", async () => {
    const link = await rightClick();
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Open in Printify" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();

    fireEvent.contextMenu(link);
    fireEvent.mouseDown(must(screen.getByRole("menu").parentElement?.parentElement));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.queryByText("order page")).toBeNull();
  });

  it("says when Printify has no order yet", async () => {
    await rightClick({ ...ORDER, printify_url: null });
    expect(screen.getByRole("menuitem", { name: "Not in Printify yet" })).toBeDisabled();
  });

  async function hold(move = 0) {
    onPhone();
    serveOrders({ ...LIST, orders: [ORDER] });
    renderPage();
    const card = await screen.findByRole("link", { name: /^Hannah/ });
    act(() => drag(card, [100, 100], [100, 100 + move], { lift: false }));
    act(() => vi.advanceTimersByTime(600));
  }

  it.each([
    ["iPhone", `shortcuts://run-shortcut?name=OpenPrintifyOrder&input=text&text=${ORDER.receipt}`],
    ["Android", /^intent:\/\/printify\.com.*package=com\.printify\.printify/],
  ])("opens the apps from a long press on %s", async (platform, href) => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(platform);
    await hold();

    const printify = screen.getByRole("menuitem", { name: "Open in Printify" });
    expect(printify.getAttribute("href")).toEqual(
      typeof href === "string" ? href : expect.stringMatching(href),
    );
    expect(printify).not.toHaveAttribute("target");
    expect(screen.getByRole("menuitem", { name: "Open on Etsy" })).toBeInTheDocument();
  });

  it("takes a moving finger for a scroll", async () => {
    await hold(40);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("ship-by dates and recipients in the list", () => {
  const LATE = orderRow({
    receipt: 4271500001,
    buyer_first_name: "Sarah",
    people: { buyer: "Sarah Miller", recipient: "Dana Price" },
    ship_by: "2026-12-21T12:00:00Z",
    ship_by_risk: "Printify expects to ship it Sat 26 Dec",
    printify_ships_at: "2026-12-26T12:00:00Z",
    next: "",
    next_step: { kind: "ship_by", ...nextCard({ title: "Ship-by date at risk", primary: null }) },
  });

  it("names both people, and finds the order by either", async () => {
    serveOrders({ ...LIST, orders: [LATE, REGULAR] });
    renderPage();
    const row = must((await screen.findByText("Dana Price", { exact: false })).closest("tr"));
    expect(row).toHaveTextContent("Etsy buyer Sarah Miller");
    expect(row).toHaveTextContent("Recipient Dana Price");

    for (const name of ["dana", "miller"]) {
      await userEvent.clear(screen.getByRole("searchbox"));
      await userEvent.type(screen.getByRole("searchbox"), name);
      expect(screen.getByText(/Dana Price/)).toBeInTheDocument();
      expect(screen.queryByText(/Meagan/)).toBeNull();
    }
  });

  it("says how the message on its way is going, in place of Extend", async () => {
    const message = stepMessage("wait", { kind: "proof", says: "Not sent yet, trying again" });
    serveOrders({ ...LIST, orders: [{ ...LATE, next_step: { ...LATE.next_step, message } }] });
    renderPage();

    expect(await screen.findByText("Not sent yet, trying again")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Extend ship-by date" })).toBeNull();
  });

  it("marks a date at risk beside Printify's, and opens the order to extend it", async () => {
    serveOrders({ ...LIST, orders: [LATE] });
    renderPage();
    expect(
      await screen.findByRole("img", { name: "At risk: Printify expects to ship it Sat 26 Dec" }),
    ).toBeInTheDocument();
    expect(screen.getByTitle("Etsy's ship-by date: Mon 21 Dec")).toHaveTextContent("In 19 days");
    expect(screen.getByTitle("Printify expects to ship it: Sat 26 Dec")).toHaveTextContent(
      "In 24 days",
    );
    expect(screen.getByText("5 days late")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Extend ship-by date" }));
    expect(await screen.findByText("order page")).toBeInTheDocument();
  });

  it("names both on every order, and says when a name isn't known", async () => {
    const people = { buyer: "Nik", recipient: "Nikolas Webb" };
    serveOrders({
      ...LIST,
      orders: [
        { ...REGULAR, people },
        { ...LATE, people: { buyer: "Judy", recipient: null } },
      ],
    });
    renderPage();
    const same = must((await screen.findByText("Nik")).closest("tr"));
    expect(same).toHaveTextContent("Etsy buyer Nik");
    expect(same).toHaveTextContent("Recipient Nikolas Webb");
    expect(must(screen.getByText("Judy").closest("tr"))).toHaveTextContent(
      "Recipient name not known",
    );
  });

  it("opens the order ready to move its date from how late it is", async () => {
    serveOrders({ ...LIST, orders: [{ ...LATE, ship_by_risk: null }] });
    renderPage();
    const late = await screen.findByRole("link", { name: "5 days late" });
    expect(late).toHaveAttribute("href", `/orders/${LATE.receipt}?extend`);
    await userEvent.click(late);
    expect(await screen.findByText("order page")).toBeInTheDocument();
  });

  it("names both people on a phone's card", async () => {
    onPhone();
    serveOrders({ ...LIST, orders: [LATE] });
    renderPage();
    expect(await screen.findByText("Etsy buyer")).toBeInTheDocument();
    expect(screen.getByText("Recipient")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /: Extend ship-by date$/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "5 days late" })).toHaveAttribute(
      "href",
      `/orders/${LATE.receipt}?extend`,
    );
  });

  it("names one person once on a phone's card", async () => {
    onPhone();
    serveOrders({
      ...LIST,
      orders: [{ ...LATE, people: { buyer: "Sarah Miller", recipient: "Sarah Miller" } }],
    });
    renderPage();
    expect(await screen.findAllByText("Sarah Miller")).toHaveLength(1);
    expect(screen.queryByText("Recipient")).toBeNull();
  });

  it("shows both dates and how early it is when Printify ships in time", async () => {
    serveOrders({
      ...LIST,
      orders: [{ ...LATE, ship_by_risk: null, printify_ships_at: "2026-12-19T12:00:00Z" }],
    });
    renderPage();
    expect(await screen.findByTitle("Printify expects to ship it: Sat 19 Dec")).toHaveTextContent(
      "In 17 days",
    );
    expect(screen.getByText("2 days early")).toBeInTheDocument();
    expect(screen.queryByText(/late/)).toBeNull();
  });

  it("doesn't call an order early when something else puts it at risk", async () => {
    serveOrders({
      ...LIST,
      orders: [
        {
          ...LATE,
          ship_by_risk: "It's still on hold in Printify",
          printify_ships_at: "2026-12-19T12:00:00Z",
        },
      ],
    });
    renderPage();
    expect(await screen.findByText("At risk")).toBeInTheDocument();
    expect(screen.queryByText(/early/)).toBeNull();
  });

  it.each([
    ["2026-11-29T12:00:00Z", "3 days ago"],
    ["2026-12-01T12:00:00Z", "Yesterday"],
    ["2026-12-02T12:00:00Z", "Today"],
    ["2026-12-03T12:00:00Z", "Tomorrow"],
    ["2026-12-04T12:00:00Z", "In 2 days"],
  ])("shows %s as %s", async (ship_by, words) => {
    serveOrders({ ...LIST, orders: [{ ...LATE, ship_by, printify_ships_at: null }] });
    renderPage();
    expect(await screen.findByTitle(/^Etsy's ship-by date/)).toHaveTextContent(words);
  });

  it.each([
    ["2026-12-20T12:00:00Z", "1 day early"],
    ["2026-12-21T12:00:00Z", "On time"],
    ["2026-12-23T12:00:00Z", "2 days late"],
  ])("shows an order shipped %s as %s", async (shipped_at, words) => {
    serveOrders({
      ...LIST,
      orders: [{ ...LATE, shipped_at, ship_by_risk: null, printify_ships_at: null }],
    });
    renderPage();
    expect(await screen.findByTitle(/^Shipped: /)).toHaveTextContent(
      `Shipped ${Number(shipped_at.slice(8, 10))} Dec`,
    );
    expect(screen.getByTitle("Etsy's ship-by date: Mon 21 Dec")).toHaveTextContent(words);
    expect(screen.queryByRole("link", { name: words })).toBeNull();
  });

  it("says who carries a shipped order without repeating the day", async () => {
    const shipped_at = "2026-12-20T12:00:00Z";
    onPhone();
    serveOrders({
      ...LIST,
      orders: [{ ...LATE, shipped_at, ship_by_risk: null, next: "Shipped 20 Dec with UPS" }],
    });
    renderPage();
    expect(await screen.findByTitle("Shipped: Sun 20 Dec")).toHaveTextContent(
      "Shipped 20 Dec, UPS",
    );
    expect(screen.queryByText(/with UPS/i)).toBeNull();
  });

  it("shows only when an order shipped if its ship-by date isn't known", async () => {
    const shipped = { shipped_at: "2026-12-20T12:00:00Z", ship_by: null, ship_by_risk: null };
    onPhone();
    serveOrders({ ...LIST, orders: [{ ...LATE, ...shipped }] });
    renderPage();
    expect(await screen.findByTitle("Shipped: Sun 20 Dec")).toBeInTheDocument();
    expect(screen.queryByText(/early|late$|On time/)).toBeNull();
  });

  it("says when Printify gives no date", async () => {
    serveOrders({
      ...LIST,
      orders: [
        {
          ...LATE,
          ship_by_risk: "Printify gives no ship date",
          printify_ships_at: null,
        },
      ],
    });
    renderPage();
    expect(await screen.findByText("No date")).toBeInTheDocument();
    expect(screen.getByText("At risk")).toBeInTheDocument();
  });
});
