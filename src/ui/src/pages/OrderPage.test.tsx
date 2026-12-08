import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as followUpsApi from "../api/followUps";
import * as ordersApi from "../api/orders";
import type { NextCard, OrderPage as Page, OrderStreamEvent } from "../api/orders";
import type { EventStreamOptions } from "../api/sse";
import { nextCard, NOW, orderEvent, orderPage, presentation, timelineEntry } from "../test/orders";
import { OrderPage } from "./OrderPage";

const RECEIPT = 4271093384;

let stream: EventStreamOptions<OrderStreamEvent> | null = null;
let streamFrom: number | undefined;

function renderOrder(page: Page = orderPage()) {
  vi.mocked(ordersApi.getOrder).mockResolvedValue(page);
  return render(
    <MemoryRouter initialEntries={[`/orders/${page.order.receipt}`]}>
      <Routes>
        <Route path="/orders/:receipt" element={<OrderPage />} />
        <Route path="/orders" element={<p>orders list</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

function withCard(card: Partial<NextCard>, order: Parameters<typeof orderPage>[0] = {}): Page {
  const page = orderPage(order);
  return { ...page, presentation: { ...page.presentation, next: nextCard(card) } };
}

beforeEach(() => {
  vi.spyOn(followUpsApi, "getFollowUp").mockResolvedValue(null);
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
  vi.spyOn(ordersApi, "getOrder");
  vi.spyOn(ordersApi, "openOrderEvents").mockImplementation((_receipt, options) => {
    stream = options;
    streamFrom = options.lastEventId;
    return { close: vi.fn() };
  });
  vi.spyOn(window, "open").mockReturnValue(null);
});

afterEach(() => {
  stream = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the head", () => {
  it("names the order, its status, buyer, listing, variant and ship-by date", async () => {
    renderOrder();

    expect(await screen.findByRole("heading", { name: "#4271093384" })).toBeInTheDocument();
    expect(screen.getAllByText("Pick a proof")[0]).toHaveClass("co-state");
    expect(
      screen.getByText("Hannah · Western Pet Portrait Tee · Ivory · L · ship by 9 Dec"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Orders" })).toHaveAttribute("href", "/orders");
  });

  it("shows the stages as the server says the order stands", async () => {
    renderOrder();

    const steps = await screen.findByRole("list", { name: "Order progress" });
    const items = within(steps).getAllByRole("listitem");
    expect(items[0]).toHaveClass("stage-chain__step--done");
    expect(items[1]).toHaveAttribute("aria-current", "step");
    expect(items[1]).toHaveClass("stage-chain__step--now");
    expect(items[2]).toHaveClass("stage-chain__step--todo");
  });

  it("marks a blocked order's stage as a warning", async () => {
    const page = orderPage({ status: "blocked" });
    const stages = page.stages.map((s) =>
      s.name === "Proof" ? { ...s, state: "warn" as const } : s,
    );
    renderOrder({ ...page, stages });

    const steps = await screen.findByRole("list", { name: "Order progress" });
    expect(within(steps).getAllByRole("listitem")[1]).toHaveClass("stage-chain__step--warn");
  });
});

describe("the Next card", () => {
  const ETSY = {
    label: "Send proof for approval",
    does: "etsy" as const,
    message: "proof" as const,
  };
  it.each([
    ["Pick a proof", ETSY, ["Refine design", "Adjust mockup"]],
    ["Proof sent", { label: "Send a reminder now", does: "etsy" as const }, []],
    [
      "Review revision",
      { label: "Send revision 1 for approval", does: "etsy" as const },
      ["Edit again"],
    ],
    [
      "Needs a clearer photo",
      { label: "Ask for a new photo", does: "etsy" as const },
      ["Generate anyway"],
    ],
    ["Buyer asked a question", { label: "Answer on Etsy", does: "etsy" as const }, ["Edit again"]],
    ["Approve in Printify", { label: "Approve in Printify", does: "printify" as const }, []],
    ["Shipped", { label: "Track on UPS", does: "track" as const }, []],
    ["Blocked", { label: "Retry now", does: "retry" as const }, []],
  ])("shows %s's main button and its tools", async (title, primary, tools) => {
    const secondary = tools.map((label) => ({ label, tool: "design" as const }));
    renderOrder(withCard({ title, body: `${title} body.`, primary, secondary }));

    const card = await screen.findByRole("region", { name: "Next step" });
    expect(within(card).getByRole("heading", { name: title })).toBeInTheDocument();
    expect(within(card).getByText(`${title} body.`)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: primary.label })).toBeEnabled();
    for (const tool of tools)
      expect(within(card).getByRole("button", { name: tool })).toBeEnabled();
  });

  it("shows Generating as a disabled wait", async () => {
    renderOrder(
      withCard({
        title: "The design agent is working",
        primary: { label: "Generating…", does: "wait" },
        secondary: [],
      }),
    );

    expect(await screen.findByRole("button", { name: "Generating…" })).toBeDisabled();
  });

  it("shows Preparing print as a disabled wait", async () => {
    renderOrder(
      withCard(
        {
          title: "Approved: making the print file",
          primary: { label: "Preparing print…", does: "wait" },
          secondary: [],
        },
        { status: "finishing" },
      ),
    );

    expect(await screen.findByRole("button", { name: "Preparing print…" })).toBeDisabled();
  });

  it("offers Reply with price and makes an extra revision anyway on the server", async () => {
    const extra = withCard(
      {
        title: "Hannah asked for an extra revision",
        primary: { label: "Reply with price", does: "etsy", message: "extra-revision-price" },
        secondary: [],
        make_anyway: true,
      },
      { status: "extra_revision_requested", revisions_used: 3 },
    );
    const back = withCard({ title: "The design agent is working", make_anyway: false });
    const make = vi
      .spyOn(ordersApi, "makeExtraRevision")
      .mockResolvedValue({ kind: "done", page: back });
    renderOrder(extra);

    const card = await screen.findByRole("region", { name: "Next step" });
    expect(within(card).getByRole("button", { name: "Reply with price" })).toBeEnabled();
    await userEvent.click(within(card).getByRole("button", { name: "Make it anyway" }));

    // The server starts the edit on the stored change notes, as an automatic revision does.
    expect(make).toHaveBeenCalledWith(RECEIPT);
    expect(
      await screen.findByRole("heading", { name: "The design agent is working" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Make it anyway" })).not.toBeInTheDocument();
  });

  it.each(["In production", "Cancelled"])("shows %s with no button", async (title) => {
    renderOrder(withCard({ title, body: "Nothing to do.", primary: null, secondary: [] }));

    const card = await screen.findByRole("region", { name: "Next step" });
    expect(within(card).queryByRole("button")).not.toBeInTheDocument();
  });

  it("opens the order's Etsy conversation for a send, and says what happens next", async () => {
    renderOrder();

    await userEvent.click(await screen.findByRole("button", { name: "Send proof for approval" }));

    // The fragment names the message for the extension's panel (plan PR 14).
    expect(window.open).toHaveBeenCalledWith(
      "https://www.etsy.com/your/orders/sold?order_id=4271093384#studio-assist=proof",
      "_blank",
      "noopener",
    );
    expect(screen.getByText(/Opened the order on Etsy in a new tab/)).toBeInTheDocument();
  });

  it("opens Etsy with no message named when the seller writes the reply", async () => {
    renderOrder(
      withCard(
        {
          title: "Answer Hannah's question",
          primary: { label: "Answer on Etsy", does: "etsy", message: null },
        },
        { status: "question" },
      ),
    );

    await userEvent.click(await screen.findByRole("button", { name: "Answer on Etsy" }));

    expect(window.open).toHaveBeenCalledWith(
      "https://www.etsy.com/your/orders/sold?order_id=4271093384",
      "_blank",
      "noopener",
    );
  });

  it("opens the order in Printify for Approve in Printify", async () => {
    const url =
      "https://printify.com/app/store/28877318/orders/1?sort=-created_at&searchKey=28877318.6";
    renderOrder(
      withCard(
        {
          title: "Approve the order in Printify",
          primary: { label: "Approve in Printify", does: "printify", url },
        },
        { status: "on_hold_in_printify", printify_order_id: "6b0f4ef6771a6333bd0cad52" },
      ),
    );

    await userEvent.click(await screen.findByRole("button", { name: "Approve in Printify" }));

    expect(window.open).toHaveBeenCalledWith(url, "_blank", "noopener");
  });

  it("opens Printify's order list when the card names no order link", async () => {
    renderOrder(
      withCard(
        {
          title: "Approve the order in Printify",
          primary: { label: "Approve in Printify", does: "printify" },
        },
        { status: "on_hold_in_printify", printify_order_id: "6748F2C1" },
      ),
    );

    await userEvent.click(await screen.findByRole("button", { name: "Approve in Printify" }));

    expect(window.open).toHaveBeenCalledWith(
      "https://printify.com/app/orders",
      "_blank",
      "noopener",
    );
  });

  it("tracks the parcel with its carrier", async () => {
    renderOrder(
      withCard(
        { title: "Shipped", primary: { label: "Track on UPS", does: "track" } },
        { status: "shipped", tracking: [{ number: "1Z999", carrier: "UPS" }] },
      ),
    );

    await userEvent.click(await screen.findByRole("button", { name: "Track on UPS" }));

    expect(window.open).toHaveBeenCalledWith(
      "https://www.ups.com/track?tracknum=1Z999",
      "_blank",
      "noopener",
    );
  });

  it("retries a blocked order now and shows where it went", async () => {
    const blocked = withCard(
      { title: "Start T3 Code", primary: { label: "Retry now", does: "retry" }, secondary: [] },
      { status: "blocked" },
    );
    const back = withCard({
      title: "Checking the photo",
      primary: { label: "Generating…", does: "wait" },
    });
    const retry = vi.spyOn(ordersApi, "retryOrder").mockResolvedValue({ kind: "done", page: back });
    renderOrder(blocked);

    await userEvent.click(await screen.findByRole("button", { name: "Retry now" }));

    expect(retry).toHaveBeenCalledWith(RECEIPT);
    expect(await screen.findByRole("heading", { name: "Checking the photo" })).toBeInTheDocument();
  });

  it("offers the print file fixes and prints anyway once the seller confirms the checks", async () => {
    const problem = "3.1% of it is semi-transparent.";
    const blocked = withCard(
      {
        title: "The print file needs fixing",
        primary: { label: "Retry now", does: "retry" },
        secondary: [],
        print_file: { problems: [problem] },
      },
      { status: "blocked" },
    );
    const back = withCard({ title: "Creating the Printify order", print_file: null });
    const supply = vi
      .spyOn(ordersApi, "supplyPrintFile")
      .mockResolvedValue({ kind: "refused", message: "still too small" });
    const session = vi
      .spyOn(ordersApi, "startPrintFileRun")
      .mockResolvedValue({ kind: "done", page: blocked });
    const anyway = vi
      .spyOn(ordersApi, "printAnyway")
      .mockResolvedValue({ kind: "done", page: back });
    renderOrder(blocked);

    const file = new File(["png"], "print.png", { type: "image/png" });
    await userEvent.upload(await screen.findByLabelText("Print file"), file);
    expect(supply).toHaveBeenCalledWith(RECEIPT, file);
    expect(await screen.findByRole("alert")).toHaveTextContent("still too small");

    await userEvent.click(screen.getByRole("button", { name: "Fix with an agent" }));
    expect(session).toHaveBeenCalledWith(RECEIPT);

    await userEvent.click(screen.getByRole("button", { name: "Print anyway" }));
    const dialog = await screen.findByRole("dialog", { name: "Print the file anyway?" });
    expect(within(dialog).getByText(problem)).toBeInTheDocument();
    expect(anyway).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", { name: "Print anyway" }));

    expect(anyway).toHaveBeenCalledWith(RECEIPT);
    expect(
      await screen.findByRole("heading", { name: "Creating the Printify order" }),
    ).toBeInTheDocument();
  });

  it("says why a retry was refused", async () => {
    vi.spyOn(ordersApi, "retryOrder").mockResolvedValue({
      kind: "refused",
      message: "order 4271093384 isn't blocked",
    });
    renderOrder(
      withCard({ title: "Start T3 Code", primary: { label: "Retry now", does: "retry" } }),
    );

    await userEvent.click(await screen.findByRole("button", { name: "Retry now" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("isn't blocked");
    // A refusal means the page was out of date: it loads the order again.
    await waitFor(() => expect(ordersApi.getOrder).toHaveBeenCalledTimes(2));
  });

  it("finishes a design run that carried on in its T3 thread after asking", async () => {
    const run = {
      id: `${RECEIPT}-2`,
      receipt: RECEIPT,
      job: "generate" as const,
      notes: "",
      state: "asking" as const,
      queued_at: "2026-12-02T13:00:00Z",
      resumed_at: "2026-12-02T14:30:00Z",
      link: "t3://thread/abc",
      log: [],
      versions: ["v1"],
      messages: [],
    };
    const finish = vi
      .spyOn(ordersApi, "finishDesignRun")
      .mockResolvedValue({ kind: "done", page: orderPage() });
    renderOrder(orderPage({}, { runs: [run] }));

    await userEvent.click(await screen.findByRole("button", { name: "Finish the run" }));

    expect(finish).toHaveBeenCalledWith(RECEIPT, `${RECEIPT}-2`);
  });
});

describe("design and versions", () => {
  it("shows the current design beside its mockup on the ordered colour", async () => {
    renderOrder();

    const design = await screen.findByRole("img", { name: "Candidate A" });
    expect(design).toHaveAttribute("src", "/api/orders/4271093384/images/versions/v1.png/file");
    const mockup = screen.getByRole("img", { name: "Candidate A on the Ivory mockup" });
    const src = new URL(mockup.getAttribute("src") ?? "", "https://app.test");
    expect(src.pathname).toBe("/api/mockup-preview");
    expect(src.searchParams.get("design")).toBe("orders/4271093384/versions/v1.png");
    expect(src.searchParams.get("template")).toBe("flat-lay-01");
    expect(src.searchParams.get("colour")).toBe("ivory");
    expect(screen.getByText("Ivory · L · listing's mockup")).toBeInTheDocument();
  });

  it("opens the design and its mockup full size in the lightbox", async () => {
    renderOrder();

    await userEvent.click(
      await screen.findByRole("button", { name: "View Candidate A full size" }),
    );

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Candidate A · design")).toBeInTheDocument();
    expect(within(dialog).getAllByRole("img")[0]?.getAttribute("src")).toBe(
      "/api/orders/4271093384/images/versions/v1.png/file",
    );
    await userEvent.keyboard("{ArrowRight}");
    expect(within(dialog).getByText("Candidate A · Ivory mockup")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen.getByRole("button", { name: "View Candidate A on the Ivory mockup full size" }),
    ).toBeInTheDocument();
  });

  it("makes a picked version current while picking a proof", async () => {
    const picked = orderPage({ current_version: "v2" });
    const pick = vi
      .spyOn(ordersApi, "pickVersion")
      .mockResolvedValue({ kind: "done", page: picked });
    renderOrder();

    await userEvent.click(await screen.findByRole("radio", { name: /Candidate B/ }));

    expect(pick).toHaveBeenCalledWith(RECEIPT, "v2");
    expect(await screen.findByRole("img", { name: "Candidate B" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Candidate B/ })).toBeChecked();
  });

  it("warns about a failed check in the strip, and under the design when it is current", async () => {
    renderOrder(orderPage({ current_version: "v2" }));

    const strip = await screen.findByRole("radiogroup", { name: "Versions" });
    expect(within(strip).getByLabelText("Failed a check")).toBeInTheDocument();
    expect(screen.getByText("Stray text in the corner")).toBeInTheDocument();
  });

  it("keeps the strip read-only once the proof is sent", async () => {
    renderOrder(
      orderPage(
        { status: "proof_sent" },
        { presentation: presentation({ tools: { can_pick: false } }) },
      ),
    );

    expect(await screen.findByRole("radio", { name: /Candidate B/ })).toBeDisabled();
  });

  it("names the versions as the server does, and the version the buyer saw", async () => {
    renderOrder(
      orderPage(
        {
          status: "proof_ready",
          proofs_sent: [{ at: "2026-12-02T14:20:00Z", version: "v1" }],
          versions: [
            { id: "v1", model: "nano-banana-2.1", made_at: "2026-12-02T14:10:00Z", role: "sent" },
            { id: "v2", model: "gpt-image-2", made_at: "2026-12-02T14:10:00Z", role: "candidate" },
            {
              id: "v3",
              model: "nano-banana-2.1",
              made_at: "2026-12-02T14:40:00Z",
              role: "candidate",
            },
          ],
          current_version: "v3",
        },
        {
          presentation: presentation({
            version_labels: { v1: "Revision 0", v2: "Candidate B", v3: "Revision 1" },
          }),
        },
      ),
    );

    expect(
      await screen.findByRole("radio", { name: /Revision 0.*Buyer saw this/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Revision 1/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Candidate B/ })).toBeInTheDocument();
  });

  it("shows the buyer's photo and the problem when it needs a clearer photo", async () => {
    renderOrder(
      orderPage({
        status: "needs_photo",
        versions: [],
        current_version: null,
        photo_problem: "Too dark.",
      }),
    );

    expect(await screen.findByRole("img", { name: "The buyer's photo" })).toBeInTheDocument();
    expect(screen.getByText(/Too dark\. Nothing was generated\./)).toBeInTheDocument();
  });

  it("says nothing was generated while blocked", async () => {
    renderOrder(
      orderPage({
        status: "blocked",
        versions: [],
        current_version: null,
        blocked_reason: {
          cause: "t3_not_running",
          detail: "T3 Code isn't running.",
          resume: "photo_check",
          problems: [],
        },
      }),
    );

    expect(
      await screen.findByText(
        "Nothing generated yet: the design agent couldn't start because T3 Code isn't running.",
      ),
    ).toBeInTheDocument();
  });
});

describe("the buyer", () => {
  it("lists the answers under the listing's question labels", async () => {
    renderOrder(orderPage({ answers: { photo: "photo/1.jpg", name: "Biscuit" } }));

    const buyer = await screen.findByRole("region", { name: "From the buyer" });
    expect(within(buyer).getByText("Name on shirt")).toBeInTheDocument();
    expect(within(buyer).getByText("Biscuit")).toBeInTheDocument();
    expect(within(buyer).getByText("Ivory · L")).toBeInTheDocument();
    expect(within(buyer).getByRole("link", { name: "Western Pet Portrait Tee" })).toHaveAttribute(
      "href",
      "/listings/Western%20Pet%20Portrait%20Tee",
    );
  });

  it("says when a question went unanswered", async () => {
    renderOrder(orderPage({ answers: { photo: "photo/1.jpg" } }));

    const buyer = await screen.findByRole("region", { name: "From the buyer" });
    expect(within(buyer).getByText("None given")).toBeInTheDocument();
  });
});

/** The timeline as the server presents it: Etsy's order line, the buyer's checkout note, a
 * finished run and the seller's reply. */
const TIMELINE = [
  timelineEntry(
    "order",
    { who: "Etsy", icon: "etsy", title: "Order placed", detail: "Ivory · L · 1 photo" },
    "2026-12-01T10:00:00Z",
  ),
  timelineEntry(
    "buyer_message",
    { who: "Hannah", icon: "buyer", message: "Can his ears stay floppy?", at_checkout: true },
    "2026-12-01T10:00:00Z",
  ),
  timelineEntry(
    "agent_run",
    {
      title: "Design agent run · 2 versions",
      detail: "Two versions; one regenerated for stray text. · $0.11",
      link: "https://t3.example/thread/abc",
      versions: ["v1", "v2"],
    },
    "2026-12-02T14:17:00Z",
  ),
  timelineEntry(
    "seller_message",
    { who: "You", icon: "seller", message: "Thanks Hannah!" },
    "2026-12-02T15:02:00Z",
  ),
];

/** The stored log behind `TIMELINE`, whose messages are the conversation's: the stream counts
 * its lines. */
const LOG = TIMELINE.flatMap((e) =>
  e.kind === "buyer_message" || e.kind === "seller_message"
    ? []
    : [orderEvent(e.kind, {}, e.at, e.id)],
);

describe("the timeline", () => {
  /** The first day's heading `top` px from the scroll area's top edge. */
  function firstDayAt(top: number) {
    return vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      return { top: this.classList.contains("ox-tl__date") ? top : 0 } as DOMRect;
    });
  }

  it("opens scrolled to the newest entry", async () => {
    const height = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900);
    const rect = firstDayAt(-400);
    renderOrder(orderPage({}, { entries: TIMELINE }));

    const scroller = await screen.findByTestId("timeline-scroll");
    await waitFor(() => expect(scroller.scrollTop).toBe(900));
    expect(screen.getByText("Scroll up for older")).toBeInTheDocument();
    height.mockRestore();
    rect.mockRestore();
  });

  it("offers no older entries when every entry fits", async () => {
    const rect = firstDayAt(16);
    renderOrder(orderPage({}, { entries: TIMELINE }));

    await screen.findByText("Order placed");
    expect(screen.queryByText("Scroll up for older")).toBeNull();
    rect.mockRestore();
  });

  it("shows the photos an entry carries, and no hidden entry", async () => {
    const entries = [
      timelineEntry(
        "app",
        {
          title: "The buyer sent a new photo in Etsy Messages; the photo check runs again.",
          photos: [
            { path: "photo/message-1.jpg", alt: "The photo the buyer sent" },
            { path: "photo/1.jpg", alt: "The photo it replaced" },
          ],
        },
        "2026-12-02T15:00:00Z",
      ),
      timelineEntry("changed", { title: "mockup", hidden: true }, "2026-12-02T15:01:00Z"),
    ];
    renderOrder(orderPage({}, { entries }));

    const sent = await screen.findByRole("img", { name: "The photo the buyer sent" });
    expect(sent.getAttribute("src")).toContain("photo/message-1.jpg");
    expect(screen.getByRole("img", { name: "The photo it replaced" })).toBeInTheDocument();
    expect(screen.queryByText("mockup")).toBeNull();
  });

  it("opens a timeline picture full size in the lightbox", async () => {
    const entries = [
      timelineEntry(
        "app",
        {
          title:
            "The app upscaled and cut out the approved design; the print file passed its checks.",
          photos: [
            { path: "print/upscaled.png", alt: "The upscaled design" },
            { path: "print/print.png", alt: "The print file" },
          ],
        },
        "2026-12-02T15:00:00Z",
      ),
    ];
    renderOrder(orderPage({}, { entries }));

    await userEvent.click(
      await screen.findByRole("button", { name: "View The upscaled design full size" }),
    );

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("The upscaled design")).toBeInTheDocument();
    const shown = within(dialog).getAllByRole("img")[0];
    expect(shown?.getAttribute("src")).toContain("print/upscaled.png/file");
  });

  it("shows messages and the app's steps by day", async () => {
    renderOrder(orderPage({}, { entries: TIMELINE }));

    expect(await screen.findByText("Can his ears stay floppy?")).toBeInTheDocument();
    expect(screen.getByText("Before the order")).toBeInTheDocument();
    expect(screen.getByText("Order placed")).toBeInTheDocument();
    expect(screen.getByText("Ivory · L · 1 photo")).toBeInTheDocument();
    expect(screen.getByText("Design agent run · 2 versions")).toBeInTheDocument();
    expect(screen.getByText("Thanks Hannah!")).toBeInTheDocument();
    expect(screen.getByText("Tue 1 Dec")).toBeInTheDocument();
    expect(screen.getByText("Wed 2 Dec")).toBeInTheDocument();
    expect(
      screen.getByText(
        new Date("2026-12-02T15:02:00Z").toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      ),
    ).toBeInTheDocument();
  });

  it("links an agent run to its session", async () => {
    renderOrder(orderPage({}, { entries: TIMELINE }));

    const link = await screen.findByRole("link", { name: "Open agent session" });
    expect(link).toHaveAttribute("href", "https://t3.example/thread/abc");
    expect(link).toHaveAttribute("target", "_blank");
    expect(
      screen.getByText("Two versions; one regenerated for stray text. · $0.11"),
    ).toBeInTheDocument();
  });

  it("filters to messages or the app's steps", async () => {
    renderOrder(orderPage({}, { entries: TIMELINE }));
    await screen.findByText("Order placed");

    fireEvent.click(screen.getByRole("radio", { name: "Messages" }));
    expect(screen.getByText("Thanks Hannah!")).toBeInTheDocument();
    expect(screen.queryByText("Order placed")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "App" }));
    expect(screen.getByText("Order placed")).toBeInTheDocument();
    expect(screen.queryByText("Thanks Hannah!")).not.toBeInTheDocument();
  });

  it("leaves out the progress lines the server folds into a run's summary", async () => {
    const step = timelineEntry("app", { title: "Checking likeness" }, "2026-12-02T14:15:00Z");
    renderOrder(orderPage({}, { entries: [step] }));
    expect(await screen.findByText("Checking likeness")).toBeInTheDocument();

    renderOrder(orderPage({}, { entries: [{ ...step, hidden: true }, ...TIMELINE] }));
    await screen.findAllByText("Design agent run · 2 versions");
    expect(screen.getAllByText("Checking likeness")).toHaveLength(1);
  });

  it("shows how a buyer message reads, under the message", async () => {
    const reply = timelineEntry(
      "buyer_message",
      {
        who: "Hannah",
        icon: "buyer",
        message: "Could his collar be red?",
        reading: {
          classification: "changes",
          action: "Revision 1 of 2 free: the design agent edits it",
        },
      },
      "2026-12-02T14:30:00Z",
    );
    renderOrder(orderPage({}, { entries: [reply] }));

    expect(await screen.findByText("Changes requested")).toBeInTheDocument();
    expect(
      screen.getByText("→ Revision 1 of 2 free: the design agent edits it"),
    ).toBeInTheDocument();
  });

  it("shows a sent proof's design beside the message", async () => {
    const proof = timelineEntry(
      "seller_message",
      { who: "You", icon: "seller", message: "Here is your proof", versions: ["v1"] },
      "2026-12-02T14:40:00Z",
    );
    renderOrder(orderPage({}, { entries: [proof] }));

    const sent = (await screen.findByText("Here is your proof")).closest("li");
    expect(sent?.querySelector("img")).toHaveAttribute(
      "src",
      expect.stringContaining("versions/v1.png"),
    );
  });

  it("links to the Etsy order when the conversation is unknown", async () => {
    renderOrder();

    expect(await screen.findByRole("link", { name: "Open order on Etsy" })).toHaveAttribute(
      "href",
      "https://www.etsy.com/your/orders/sold?order_id=4271093384",
    );
    expect(screen.queryByRole("link", { name: "Open conversation on Etsy" })).toBeNull();
  });
});

describe("live updates", () => {
  it("follows the order's stream from the last event the page holds", async () => {
    renderOrder(orderPage({}, { timeline: LOG, entries: TIMELINE }));

    await screen.findByText("Order placed");
    expect(ordersApi.openOrderEvents).toHaveBeenCalledWith(RECEIPT, expect.anything());
    expect(streamFrom).toBe(LOG.length);
  });

  it("reopens the stream after it drops, from the events the page then holds", async () => {
    renderOrder(orderPage({}, { timeline: LOG, entries: TIMELINE }));
    await screen.findByText("Order placed");
    const first = stream;

    act(() => first?.onError?.(new Error("network")));
    await act(() => vi.advanceTimersByTimeAsync(3000));

    await waitFor(() => expect(ordersApi.openOrderEvents).toHaveBeenCalledTimes(2));
    expect(streamFrom).toBe(LOG.length);
  });

  it("loads the order again when the window regains focus", async () => {
    renderOrder();
    await screen.findByRole("heading", { name: "Pick the design for Hannah's proof" });

    act(() => void window.dispatchEvent(new Event("focus")));

    await waitFor(() => expect(ordersApi.getOrder).toHaveBeenCalledTimes(2));
  });

  it("updates the page when the order's status changes", async () => {
    renderOrder();
    await screen.findByRole("heading", { name: "Pick the design for Hannah's proof" });
    const sent = orderPage(
      { status: "proof_sent" },
      {
        presentation: presentation({
          label: "Proof sent",
          tone: "neutral",
          group: "waiting",
          stage: 2,
          next: nextCard({ title: "Waiting for Hannah to reply", primary: null, secondary: [] }),
        }),
      },
    );
    vi.mocked(ordersApi.getOrder).mockResolvedValue(sent);

    act(() => {
      stream?.onEvent({
        ...orderEvent("status", { from: "proof_ready", to: "proof_sent", trigger: "proof_sent" }),
        seq: 1,
      });
    });

    expect(
      await screen.findByRole("heading", { name: "Waiting for Hannah to reply" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Proof sent")[0]).toHaveClass("co-state");
  });
});

it("says when the order cannot be loaded", async () => {
  vi.mocked(ordersApi.getOrder).mockRejectedValue(
    new ordersApi.OrdersApiError("No such custom order"),
  );
  render(
    <MemoryRouter initialEntries={["/orders/1"]}>
      <Routes>
        <Route path="/orders/:receipt" element={<OrderPage />} />
      </Routes>
    </MemoryRouter>,
  );

  expect(await screen.findByRole("alert")).toHaveTextContent("No such custom order");
});

describe("an order cleared by retention", () => {
  // Technical design, *Retention and backups*: 90 days after delivery the photo, the
  // versions and the proofs are deleted, so the page asks for none of them.
  // The server leaves a cleared order's entries without thumbnails.
  const cleared = (status: Page["order"]["status"] = "closed") =>
    orderPage(
      { status, buyer_data_deleted_at: "2027-03-10T09:00:00Z" },
      { entries: TIMELINE.map((e) => ({ ...e, versions: [] })) },
    );
  const pictures = () =>
    Array.from(document.querySelectorAll("img")).map((img) => img.getAttribute("src") ?? "");

  it("shows a placeholder where the design, the mockup and the photo were", async () => {
    renderOrder(cleared());

    const stage = await screen.findByRole("region", { name: "Design" });
    expect(stage).toHaveTextContent("Removed 90 days after delivery");
    expect(stage).toHaveTextContent("The print file is kept for reprints.");
    expect(screen.getByRole("region", { name: "From the buyer" })).toHaveTextContent(
      "Photo removed 90 days after delivery",
    );
    expect(screen.queryByRole("radiogroup", { name: "Versions" })).not.toBeInTheDocument();
  });

  it("requests no deleted picture, the timeline's run thumbnails included", async () => {
    renderOrder(cleared());

    await screen.findByRole("link", { name: "Open agent session" });
    expect(pictures().filter((src) => src.includes(`/api/orders/${RECEIPT}/`))).toEqual([]);
    expect(pictures().filter((src) => src.includes("/api/mockup-previews"))).toEqual([]);
  });

  it("says a cancelled order's data went 90 days after cancellation", async () => {
    renderOrder(cleared("cancelled"));

    const stage = await screen.findByRole("region", { name: "Design" });
    expect(stage).toHaveTextContent("Removed 90 days after cancellation");
  });
});
