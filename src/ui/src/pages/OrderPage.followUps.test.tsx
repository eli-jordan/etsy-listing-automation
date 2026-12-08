import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as followUpsApi from "../api/followUps";
import type { FollowUpRow, FollowUpStep } from "../api/followUps";
import * as listingsApi from "../api/listings";
import * as ordersApi from "../api/orders";
import type { Stage } from "../api/orders";
import { listingDetail } from "../test/listings";
import { NOW, orderEvent, orderPage, timelineEntry } from "../test/orders";
import { onPhone } from "../test/touch";
import { OrderPage } from "./OrderPage";

/** The order page once follow-ups have the order: a regular order's own page, and a shipped
 * custom order whose follow-ups take the Next card's place. The server merges the timeline and
 * says each stage's state; the page only lays them out. */

const RECEIPT = 4238047463;

const NAMES = ["Ordered", "Shipped", "Delivered", "Check-in", "Review"];

function stagesAre(...states: Stage["state"][]): Stage[] {
  return states.map((state, index) => ({ name: NAMES[index] ?? `Stage ${index}`, state }));
}

const ORDERED = timelineEntry(
  "order",
  { id: "follow-up-ordered", who: "Meagan", icon: "etsy", title: "Ordered", detail: "Crimson · M" },
  "2026-11-18T23:09:14Z",
);
const SHIPPED = timelineEntry(
  "status",
  { id: "follow-up-shipped", title: "Shipped with UPS", detail: "1Z999" },
  "2026-12-02T13:00:00Z",
);

function steps(states: [FollowUpStep["state"], FollowUpStep["state"], FollowUpStep["state"]]) {
  return [
    {
      kind: "shipped",
      title: "Shipped",
      state: states[0],
      note: "Shipped",
      at: NOW.toISOString(),
      skipped: null,
    },
    {
      kind: "delivered",
      title: "Delivered check-in",
      state: states[1],
      note: "After delivery",
      at: null,
      skipped: null,
    },
    {
      kind: "review-request",
      title: "Review request",
      state: states[2],
      note: "If they're happy",
      at: null,
      skipped: null,
    },
  ] satisfies FollowUpStep[];
}

function followUp(overrides: Partial<FollowUpRow> = {}): FollowUpRow {
  return {
    receipt: RECEIPT,
    buyer_first_name: "Meagan",
    product: "Accountant Christmas Shirt",
    items: [
      {
        title: "Accountant Christmas Shirt, Funny CPA Tee",
        variant: "Crimson · M",
        quantity: 1,
        listing: "accountant-christmas",
        listing_image_url: "https://i.etsystatic.com/il_570xN.123.jpg",
      },
    ],
    ordered_at: "2026-11-18T23:09:14Z",
    ship_by: null,
    shipped_at: "2026-12-02T13:00:00Z",
    delivered_at: null,
    parcels: [{ number: "1Z999", carrier: "UPS", url: "https://www.ups.com/track?tracknum=1Z999" }],
    custom: false,
    conversation_id: null,
    standing: "due",
    group: "needs_you",
    label: "Send shipped note",
    tone: "accent",
    next: "Shipped 2 Dec with UPS",
    due: "shipped",
    due_since: "2026-12-02T13:00:00Z",
    message: "Hi Meagan,\n\nYour shirt is on its way!",
    reply: null,
    reply_action: null,
    can_prepare_review_request: false,
    review: null,
    steps: steps(["now", "todo", "todo"]),
    stages: stagesAre("done", "done", "now", "todo", "todo"),
    entries: [ORDERED, SHIPPED],
    thread_link: null,
    logged: 2,
    ...overrides,
  };
}

const REPLY: NonNullable<FollowUpRow["reply"]> = {
  text: "The sleeves are too short",
  at: "2026-12-02T14:00:00Z",
  reading: "unhappy",
  read_by: "ai",
  note: "says the fit is wrong",
  read_error: null,
};

const CLOSED = followUp({
  standing: "closed",
  group: "done",
  label: "Closed",
  tone: "neutral",
  next: "Meagan's reply isn't happy",
  due: null,
  due_since: null,
  message: null,
  reply: REPLY,
  reply_action: null,
  steps: steps(["done", "done", "skipped"]),
});

function renderOrder(row: FollowUpRow | null) {
  vi.mocked(followUpsApi.getFollowUp).mockResolvedValue(row);
  return render(
    <MemoryRouter initialEntries={[`/orders/${row?.receipt ?? RECEIPT}`]}>
      <Routes>
        <Route path="/orders/:receipt" element={<OrderPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
  vi.spyOn(followUpsApi, "getFollowUp");
  vi.spyOn(ordersApi, "getOrder");
  vi.spyOn(ordersApi, "openOrderEvents").mockReturnValue({ close: vi.fn() });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a regular order", () => {
  it("loads again when its log streams a new fact, and follows on from it", async () => {
    let options: Parameters<typeof ordersApi.openOrderEvents>[1] | undefined;
    vi.mocked(ordersApi.openOrderEvents).mockImplementation((_receipt, given) => {
      options = given;
      return { close: vi.fn() };
    });
    renderOrder(followUp());
    await screen.findByRole("region", { name: "Next step" });
    await waitFor(() =>
      expect(ordersApi.openOrderEvents).toHaveBeenCalledWith(
        RECEIPT,
        expect.objectContaining({ lastEventId: 2 }),
      ),
    );
    vi.mocked(followUpsApi.getFollowUp).mockResolvedValue(
      followUp({ label: "Check-in on 8 Dec", standing: "check_in_scheduled" }),
    );

    act(() =>
      options?.onEvent({
        ...orderEvent("app", { fact: "delivered" }, "2026-12-05T10:00:00Z", "follow-up-delivered"),
        seq: 3,
      }),
    );

    expect((await screen.findAllByText("Check-in on 8 Dec"))[0]).toHaveClass("co-state");
    act(() => options?.onError?.(new Error("network")));
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(ordersApi.openOrderEvents).toHaveBeenLastCalledWith(
      RECEIPT,
      expect.objectContaining({ lastEventId: 3 }),
    );
  });

  it("stops following a cancelled order once its stream ends", async () => {
    let options: Parameters<typeof ordersApi.openOrderEvents>[1] | undefined;
    vi.mocked(ordersApi.openOrderEvents).mockImplementation((_receipt, given) => {
      options = given;
      return { close: vi.fn() };
    });
    renderOrder(followUp({ standing: "cancelled" }));
    await screen.findByRole("region", { name: "Next step" });

    act(() => options?.onDone?.());
    await act(() => vi.advanceTimersByTimeAsync(3000));

    expect(ordersApi.openOrderEvents).toHaveBeenCalledTimes(1);
  });

  it("links to the held order from the Next card", async () => {
    const url = "https://printify.com/app/store/123/orders/1?searchKey=123.4";
    renderOrder(
      followUp({
        shipped_at: null,
        standing: "printify_approval",
        label: "Approve in Printify",
        next: "Approve this order to start production.",
        printify_approval_url: url,
        due: null,
        message: null,
      }),
    );

    const next = await screen.findByRole("region", { name: "Next step" });
    expect(within(next).getByRole("link", { name: "Approve in Printify" })).toHaveAttribute(
      "href",
      url,
    );
  });

  it("shows the first workspace listing image when there is no Etsy photo", async () => {
    const gallery = vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      listingDetail({
        media: ["./intro.mp4", { template: "cover", colour: "white" }, "./second.png"],
      }),
    );
    renderOrder(
      followUp({
        items: [{ title: "Shirt", variant: "White", quantity: 1, listing: "accountant-christmas" }],
      }),
    );

    const item = await screen.findByRole("region", { name: "What they bought" });
    await waitFor(() =>
      expect(item.querySelector("img")).toHaveAttribute(
        "src",
        expect.stringContaining(
          "/api/listings/accountant-christmas/scene-preview?template=cover&colour=white",
        ),
      ),
    );
    expect(gallery).toHaveBeenCalledWith("accountant-christmas");
  });

  it("prefers the purchased colour to the Etsy cover photo for each item", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      listingDetail({
        media: [
          { template: "cover", colour: "ivory" },
          { template: "folded", colour: "blue-jean" },
          { template: "folded", colour: "grey" },
        ],
      }),
    );
    const [base] = followUp().items;
    if (!base) throw new Error("Expected an item in the order fixture");
    renderOrder(
      followUp({
        items: [
          { ...base, variant: "Blue Jean · S" },
          { ...base, variant: "3XL · Grey" },
        ],
      }),
    );

    const items = await screen.findByRole("region", { name: "What they bought" });
    await waitFor(() =>
      expect(
        Array.from(items.querySelectorAll("img"), (image) => image.getAttribute("src")),
      ).toEqual([
        expect.stringContaining("template=folded&colour=blue-jean"),
        expect.stringContaining("template=folded&colour=grey"),
      ]),
    );
  });

  it("links separately to the Etsy order and buyer conversation", async () => {
    renderOrder(followUp({ conversation_id: 1489203317 }));

    expect(await screen.findByRole("link", { name: "Open order on Etsy" })).toHaveAttribute(
      "href",
      `https://www.etsy.com/your/orders/sold?order_id=${RECEIPT}`,
    );
    expect(screen.getByRole("link", { name: "Open conversation on Etsy" })).toHaveAttribute(
      "href",
      "https://www.etsy.com/messages/1489203317",
    );
  });

  it("opens the tracking page from the tracking update", async () => {
    const title = "Sent tracking 9400 (USPS) to Etsy, which emailed the buyer.";
    const tracking = "https://tools.usps.com/go/TrackConfirmAction?tLabels=9400";
    renderOrder(
      followUp({
        entries: [timelineEntry("app", { title, title_link: tracking }, "2026-12-02T14:00:00Z")],
      }),
    );

    expect(await screen.findByRole("link", { name: title })).toHaveAttribute("href", tracking);
  });

  it("keeps the server's message order across date headings", async () => {
    renderOrder(
      followUp({
        entries: [
          timelineEntry(
            "seller_message",
            { id: "a", message: "First", time_known: false },
            "2026-12-01T14:00:00Z",
          ),
          timelineEntry("buyer_message", { id: "b", message: "Second" }, "2026-12-02T14:00:00Z"),
          timelineEntry("seller_message", { id: "c", message: "Third" }, "2026-12-01T14:00:00Z"),
        ],
      }),
    );

    const timeline = within(await screen.findByTestId("timeline-scroll"));
    expect(
      timeline.getAllByText(/^(First|Second|Third)$/).map((message) => message.textContent),
    ).toEqual(["First", "Second", "Third"]);
    expect(timeline.getByText("Time unavailable")).toBeInTheDocument();
  });

  it("shows what was bought, the message due, the three messages and the timeline", async () => {
    renderOrder(followUp());

    expect(await screen.findByRole("heading", { name: `#${RECEIPT}` })).toBeInTheDocument();
    expect(screen.getAllByText("Send shipped note")[0]).toHaveClass("co-state");
    expect(
      screen.getByRole("link", { name: "Accountant Christmas Shirt, Funny CPA Tee" }),
    ).toHaveAttribute("href", "/listings/accountant-christmas");
    const item = screen.getByRole("region", { name: "What they bought" });
    expect(item.querySelector("img")).toHaveAttribute(
      "src",
      "https://i.etsystatic.com/il_570xN.123.jpg",
    );
    const next = screen.getByRole("region", { name: "Next step" });
    expect(
      within(next).getByRole("heading", { name: "Send Meagan the shipped note" }),
    ).toBeInTheDocument();
    expect(within(next).getByText(/Your shirt is on its way!/)).toBeInTheDocument();
    const stages = within(screen.getByRole("list", { name: "Order progress" })).getAllByRole(
      "listitem",
    );
    expect(stages.map((s) => s.textContent)).toEqual([
      expect.stringContaining("Ordered"),
      expect.stringContaining("Shipped"),
      expect.stringContaining("Delivered"),
      expect.stringContaining("Check-in"),
      expect.stringContaining("Review"),
    ]);
    expect(stages[1]).toHaveClass("stage-chain__step--done");
    expect(stages[2]).toHaveAttribute("aria-current", "step");
    expect(screen.getByText("Shipped with UPS")).toBeInTheDocument();
    expect(ordersApi.getOrder).not.toHaveBeenCalled();
  });

  it("stops a cancelled order's stages where they were", async () => {
    renderOrder(
      followUp({
        standing: "cancelled",
        group: "done",
        label: "Cancelled",
        tone: "neutral",
        next: "Cancelled on Etsy",
        due: null,
        message: null,
        stages: stagesAre("done", "done", "todo", "todo", "todo"),
      }),
    );

    const progress = await screen.findByRole("list", { name: "Order progress" });
    const stages = within(progress).getAllByRole("listitem");
    expect(stages[1]).toHaveClass("stage-chain__step--done");
    expect(stages[2]).toHaveClass("stage-chain__step--todo");
  });

  it("sends on Etsy through Studio assist and says what happens next", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderOrder(followUp());

    await userEvent.click(await screen.findByRole("button", { name: "Send on Etsy" }));

    expect(open).toHaveBeenCalledWith(
      expect.stringMatching(/order_id=4238047463#studio-assist=shipped$/),
      "_blank",
      "noopener",
    );
    expect(screen.getByRole("status")).toHaveTextContent("use Studio assist to insert the message");
  });

  it("prepares the next message and opens the buyer's conversation for sending", async () => {
    const conversation_id = 1489203317;
    const prepare = vi
      .spyOn(followUpsApi, "prepareReviewRequest")
      .mockResolvedValue(
        followUp({ conversation_id, due: "review-request", message: "Would you leave a review?" }),
      );
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderOrder(
      followUp({
        conversation_id,
        standing: "waiting_for_reply",
        label: "Waiting for a reply",
        due: null,
        message: null,
        can_prepare_review_request: true,
      }),
    );

    await userEvent.click(await screen.findByRole("button", { name: "Prepare review request" }));
    expect(prepare).toHaveBeenCalledWith(RECEIPT);
    expect(await screen.findByText("Would you leave a review?")).toBeInTheDocument();
    expect(open).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Send on Etsy" }));
    expect(open).toHaveBeenCalledWith(
      `https://www.etsy.com/messages/${conversation_id}#studio-assist=review-request&order_id=${RECEIPT}`,
      "_blank",
      "noopener",
    );
  });

  it("marks a message sent or skips it, and shows the order as the server answers", async () => {
    const sent = vi.spyOn(followUpsApi, "markSent").mockResolvedValue(
      followUp({
        standing: "on_the_way",
        group: "waiting",
        label: "On the way",
        due: null,
        message: null,
      }),
    );
    const skip = vi.spyOn(followUpsApi, "skipMessage");
    renderOrder(followUp());

    await userEvent.click(await screen.findByRole("button", { name: "Mark as sent" }));

    expect(sent).toHaveBeenCalledWith(RECEIPT, "shipped");
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "On the way" })).toBeInTheDocument(),
    );
    expect(skip).not.toHaveBeenCalled();
  });

  it("says why an action was refused", async () => {
    vi.spyOn(followUpsApi, "skipMessage").mockRejectedValue(new Error("It wasn't skipped."));
    renderOrder(followUp());

    await userEvent.click(await screen.findByRole("button", { name: "Skip this message" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("It wasn't skipped.");
  });

  it("closes the order after a reply that isn't happy, and takes the seller's word over it", async () => {
    const read = vi.spyOn(followUpsApi, "readAs").mockResolvedValue(CLOSED);
    renderOrder(CLOSED);

    expect(await screen.findByRole("heading", { name: "Closed" })).toBeInTheDocument();
    const next = screen.getByRole("region", { name: "Next step" });
    expect(within(next).getByText("“The sleeves are too short”")).toBeInTheDocument();
    expect(within(next).getByText("Not happy")).toBeInTheDocument();
    expect(within(next).queryByRole("link", { name: "Reply on Etsy" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "They're happy after all" }));
    expect(read).toHaveBeenCalledWith(RECEIPT, "happy");
  });

  it("asks whether a reply the app couldn't read is happy", async () => {
    const read = vi.spyOn(followUpsApi, "readAs").mockResolvedValue(CLOSED);
    renderOrder({
      ...CLOSED,
      standing: "reply_to_read",
      group: "needs_you",
      label: "Read Meagan's reply",
      reply_action: "read",
      reply: { ...REPLY, reading: null, read_by: null, note: null, read_error: "no provider" },
    });

    expect(await screen.findByRole("heading", { name: "Is Meagan happy?" })).toBeInTheDocument();
    expect(screen.getByText(/no provider/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Not happy" }));

    expect(read).toHaveBeenCalledWith(RECEIPT, "unhappy");
  });

  it("links the T3 Code thread a reply is being read in", async () => {
    const link = "http://localhost:3773/t/abc";
    renderOrder(
      followUp({
        standing: "reading",
        group: "waiting",
        label: "Reading reply",
        due: null,
        message: null,
        thread_link: link,
        entries: [
          timelineEntry(
            "buyer_message",
            { id: "m1", who: "Meagan", icon: "buyer", message: "Love it, thanks!", link },
            "2026-12-05T09:00:00Z",
          ),
        ],
      }),
    );

    expect(
      await screen.findByRole("link", { name: "Open the order's thread in T3 Code" }),
    ).toHaveAttribute("href", link);
    const timeline = screen.getByTestId("timeline-scroll");
    expect(within(timeline).getByRole("link", { name: "Open agent session" })).toHaveAttribute(
      "href",
      link,
    );
  });

  it("shows the messages and replies in the timeline, each reply with how it reads", async () => {
    renderOrder(
      followUp({
        entries: [
          ORDERED,
          timelineEntry(
            "seller_message",
            {
              id: "e1",
              who: "You",
              icon: "seller",
              tag: "Shipped note",
              message: "Hi Meagan, it's on its way",
            },
            "2026-12-02T13:30:00Z",
          ),
          timelineEntry(
            "buyer_message",
            {
              id: "m1",
              who: "Meagan",
              icon: "buyer",
              message: "Love it, thanks!",
              reply_reading: "happy",
              detail: "says they love it",
            },
            "2026-12-05T09:00:00Z",
          ),
        ],
      }),
    );

    const timeline = await screen.findByTestId("timeline-scroll");
    expect(within(timeline).getByText("Hi Meagan, it's on its way")).toHaveClass("ox-tl__msg");
    expect(within(timeline).getByText("Shipped note")).toHaveClass("tag");
    expect(within(timeline).getByText("Love it, thanks!")).toHaveClass("ox-tl__msg");
    expect(within(timeline).getByText("Happy")).toHaveClass("ox-chip");
    expect(within(timeline).getByText("→ Ask for a review")).toBeInTheDocument();
  });

  it("shows where a finished order stands, its review and an undo for a skip", async () => {
    const unskip = vi.spyOn(followUpsApi, "unskipMessage").mockResolvedValue(followUp());
    renderOrder(
      followUp({
        standing: "reviewed",
        group: "done",
        label: "Reviewed",
        tone: "ok",
        next: "Left 5 stars on 4 Dec",
        due: null,
        message: null,
        review: { rating: 5, text: "Love it", at: "2026-12-04T10:00:00Z" },
        steps: [
          {
            kind: "shipped",
            title: "Shipped",
            state: "skipped",
            note: "Skipped",
            at: null,
            skipped: "seller",
          },
          ...steps(["done", "done", "done"]).slice(1),
        ],
      }),
    );

    expect(await screen.findByRole("heading", { name: "Reviewed" })).toBeInTheDocument();
    expect(screen.getByLabelText("5 stars")).toBeInTheDocument();
    expect(screen.getByText("“Love it”")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Undo skipping the shipped message" }),
    );
    expect(unskip).toHaveBeenCalledWith(RECEIPT, "shipped");
  });

  it("tracks a parcel on its way", async () => {
    renderOrder(
      followUp({
        standing: "on_the_way",
        group: "waiting",
        label: "On the way",
        due: null,
        message: null,
      }),
    );

    expect(await screen.findByRole("link", { name: "Track on UPS" })).toHaveAttribute(
      "href",
      "https://www.ups.com/track?tracknum=1Z999",
    );
  });
});

describe("on a phone", () => {
  beforeEach(() => onPhone());

  it("passes a regular order's Etsy receipt to the Printify shortcut on iPhone", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("iPhone");
    const url = "https://printify.com/app/store/123/orders/1?searchKey=123.4";
    renderOrder(
      followUp({
        shipped_at: null,
        standing: "printify_approval",
        label: "Approve in Printify",
        printify_approval_url: url,
        due: null,
        message: null,
      }),
    );

    expect(await screen.findByRole("link", { name: "Approve in Printify" })).toHaveAttribute(
      "href",
      `shortcuts://run-shortcut?name=OpenPrintifyOrder&input=text&text=${RECEIPT}`,
    );
    expect(screen.getByRole("link", { name: "Open in browser" })).toHaveAttribute("href", url);
  });

  it("copies the message and opens the conversation in the Sell on Etsy app", async () => {
    const execCommand = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
    renderOrder(followUp({ conversation_id: 1489203317 }));

    const open = await screen.findByRole("link", { name: "Copy & open in Etsy" });
    expect(open).toHaveAttribute("href", "https://www.etsy.com/messages/1489203317");
    open.addEventListener("click", (event) => event.preventDefault());
    await userEvent.click(open);

    expect(execCommand).toHaveBeenCalledWith("copy");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Copied."));
    expect(screen.queryByRole("button", { name: "Send on Etsy" })).not.toBeInTheDocument();
  });

  it("opens All Messages when the conversation isn't known yet", async () => {
    renderOrder(followUp());

    expect(await screen.findByRole("link", { name: "Copy & open in Etsy" })).toHaveAttribute(
      "href",
      "https://www.etsy.com/messages/all",
    );
  });
});

describe("a custom order", () => {
  it("keeps its own Next card until it ships", async () => {
    vi.mocked(ordersApi.getOrder).mockResolvedValue(orderPage({ receipt: RECEIPT }));
    renderOrder(followUp({ custom: true }));

    expect(
      await screen.findByRole("button", { name: "Send proof for approval" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send on Etsy" })).not.toBeInTheDocument();
  });

  it("hands its Next card to the follow-ups once it ships", async () => {
    const carried = [
      ...["Photo", "Proof", "Buyer approval", "Printing", "Shipped"].map((name) => ({
        name,
        state: "done" as const,
      })),
      ...stagesAre("done", "done", "now", "todo", "todo").slice(2),
    ];
    const sent = timelineEntry(
      "seller_message",
      { who: "You", icon: "seller", title: "Shipped message sent", tag: "Shipped note" },
      "2026-12-02T13:30:00Z",
    );
    vi.mocked(ordersApi.getOrder).mockResolvedValue(
      orderPage(
        { receipt: RECEIPT, status: "shipped" },
        { phase: "follow_ups", stages: carried, entries: [sent] },
      ),
    );
    renderOrder(followUp({ custom: true }));

    expect(await screen.findByRole("button", { name: "Send on Etsy" })).toBeInTheDocument();
    const stages = within(screen.getByRole("list", { name: "Order progress" })).getAllByRole(
      "listitem",
    );
    expect(stages.map((s) => s.textContent)).toEqual([
      expect.stringContaining("Photo"),
      expect.stringContaining("Proof"),
      expect.stringContaining("Buyer approval"),
      expect.stringContaining("Printing"),
      expect.stringContaining("Shipped"),
      expect.stringContaining("Delivered"),
      expect.stringContaining("Check-in"),
      expect.stringContaining("Review"),
    ]);
    expect(screen.getByText("Shipped message sent")).toBeInTheDocument();
    expect(screen.getAllByText("Send shipped note")[0]).toHaveClass("co-state");
  });

  it("shows the receipt's timeline as the server merged it, and reloads it after a follow-up action", async () => {
    const entries = [
      timelineEntry(
        "seller_message",
        { id: "e1", who: "You", icon: "seller", tag: "Shipped note", message: "On its way" },
        "2026-12-02T13:31:00Z",
      ),
      timelineEntry(
        "buyer_message",
        {
          id: "m9",
          who: "Meagan",
          icon: "buyer",
          message: "The sleeves are too short",
          reply_reading: "unhappy",
        },
        "2026-12-05T09:00:00Z",
      ),
    ];
    vi.mocked(ordersApi.getOrder).mockResolvedValue(
      orderPage({ receipt: RECEIPT, status: "shipped" }, { phase: "follow_ups", entries }),
    );
    vi.spyOn(followUpsApi, "markSent").mockResolvedValue(followUp({ custom: true, due: null }));
    renderOrder(followUp({ custom: true }));

    const timeline = await screen.findByTestId("timeline-scroll");
    expect(within(timeline).getAllByText("On its way")).toHaveLength(1);
    expect(within(timeline).getByText("Shipped note")).toHaveClass("tag");
    expect(within(timeline).getAllByText("The sleeves are too short")).toHaveLength(1);
    expect(within(timeline).getByText("→ Order closed, no review request")).toBeInTheDocument();
    const loads = vi.mocked(ordersApi.getOrder).mock.calls.length;
    await userEvent.click(screen.getByRole("button", { name: "Mark as sent" }));
    await waitFor(() =>
      expect(vi.mocked(ordersApi.getOrder).mock.calls.length).toBeGreaterThan(loads),
    );
  });

  it("is shown as a custom order when follow-ups don't know it yet", async () => {
    vi.mocked(ordersApi.getOrder).mockResolvedValue(orderPage({ receipt: RECEIPT }));
    renderOrder(null);

    expect(
      await screen.findByRole("button", { name: "Send proof for approval" }),
    ).toBeInTheDocument();
  });
});
