import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { fakeApi, refusal } from "../test/api";
import type { NextCard, CustomOrderPage as Page } from "../api/orders";
import { answerOrder, fakeOrderPage, orderLoads, renderOrderPage } from "../test/orderPage";
import {
  nextCard,
  orderEvent,
  orderPage,
  presentation,
  timelineEntry,
  TWO_VERSIONS,
  choosingPage,
} from "../test/orders";
import { renderAt } from "../test/router";
import { must } from "../test/helpers";
import { onPhone } from "../test/touch";
import { OrderPage } from "./OrderPage";

const RECEIPT = 4271093384;

const stream = fakeOrderPage();

function withCard(card: Partial<NextCard>, order: Parameters<typeof orderPage>[0] = {}): Page {
  const page = orderPage(order);
  return orderPage(order, { presentation: { ...page.custom.presentation, next: nextCard(card) } });
}

describe("the head", () => {
  it("names the order, its status, listing and variant, and the buyer", async () => {
    renderOrderPage();

    expect(await screen.findByRole("heading", { name: "#4271093384" })).toBeInTheDocument();
    expect(screen.getAllByText("Pick a proof")[0]).toHaveClass("co-state");
    expect(screen.getByText("Western Pet Portrait Tee · Ivory · L")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Buyer and ship dates" })).toHaveTextContent(
      "Hannah Etsy buyer",
    );
    expect(screen.getByRole("link", { name: "Orders" })).toHaveAttribute("href", "/orders");
  });

  it("shows the stages as the server says the order stands", async () => {
    renderOrderPage();

    const steps = await screen.findByRole("list", { name: "Order progress" });
    const items = within(steps).getAllByRole("listitem");
    expect(items[0]).toHaveClass("stage-chain__step--done");
    expect(items[1]).toHaveAttribute("aria-current", "step");
    expect(items[1]).toHaveClass("stage-chain__step--now");
    expect(items[2]).toHaveClass("stage-chain__step--todo");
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
      { label: "Send the revision for approval", does: "etsy" as const },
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
    renderOrderPage(withCard({ title, body: `${title} body.`, primary, secondary }));

    const card = await screen.findByRole("region", { name: "Next step" });
    expect(within(card).getByRole("heading", { name: title })).toBeInTheDocument();
    expect(within(card).getByText(`${title} body.`)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: primary.label })).toBeEnabled();
    for (const tool of tools)
      expect(within(card).getByRole("button", { name: tool })).toBeEnabled();
  });

  it.each([
    ["Generating…", "The design agent is working", {}],
    ["Preparing print…", "Approved: making the print file", { status: "finishing" as const }],
  ])("shows %s as a disabled wait", async (label, title, order) => {
    renderOrderPage(withCard({ title, primary: { label, does: "wait" }, secondary: [] }, order));

    expect(await screen.findByRole("button", { name: label })).toBeDisabled();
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
    const server = renderOrderPage(extra).on(
      "POST",
      "/api/orders/{receipt}/extra-revision",
      () => back,
    );

    const card = await screen.findByRole("region", { name: "Next step" });
    expect(within(card).getByRole("button", { name: "Reply with price" })).toBeEnabled();
    await userEvent.click(within(card).getByRole("button", { name: "Make it anyway" }));

    // The server starts the edit on the stored change notes, as an automatic revision does.
    expect(server.sent("POST", `/api/orders/${RECEIPT}/extra-revision`)).toHaveLength(1);
    expect(
      await screen.findByRole("heading", { name: "The design agent is working" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Make it anyway" })).not.toBeInTheDocument();
  });

  it.each(["In production", "Cancelled"])("shows %s with no button", async (title) => {
    renderOrderPage(withCard({ title, body: "Nothing to do.", primary: null, secondary: [] }));

    const card = await screen.findByRole("region", { name: "Next step" });
    expect(within(card).queryByRole("button")).not.toBeInTheDocument();
  });

  it("hands a send off to Etsy, and says what happens next", async () => {
    renderOrderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Send proof for approval" }));

    expect(screen.getByText(/Opened the order on Etsy in a new tab/)).toBeInTheDocument();
  });

  it.each([
    [
      "the order",
      "https://printify.com/app/store/28877318/orders/1?sort=-created_at&searchKey=28877318.6",
      "https://printify.com/app/store/28877318/orders/1?sort=-created_at&searchKey=28877318.6",
    ],
    [
      "its order list when the card names no order link",
      undefined,
      "https://printify.com/app/orders",
    ],
  ])("opens Printify at %s for Approve in Printify", async (_, url, opens) => {
    renderOrderPage(
      withCard(
        {
          title: "Approve the order in Printify",
          primary: { label: "Approve in Printify", does: "printify", ...(url ? { url } : {}) },
        },
        { status: "on_hold_in_printify", printify_order_id: "6b0f4ef6771a6333bd0cad52" },
      ),
    );

    await userEvent.click(await screen.findByRole("button", { name: "Approve in Printify" }));

    expect(window.open).toHaveBeenCalledWith(opens, "_blank", "noopener");
  });

  it("tracks the parcel with its carrier", async () => {
    renderOrderPage(
      withCard(
        { title: "Shipped", primary: { label: "Track on UPS", does: "track" } },
        { status: "shipped", parcels: [{ number: "1Z999", carrier: "UPS" }] },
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
    const server = renderOrderPage(blocked).on("POST", "/api/orders/{receipt}/retry", () => back);

    await userEvent.click(await screen.findByRole("button", { name: "Retry now" }));

    expect(server.sent("POST", `/api/orders/${RECEIPT}/retry`)).toHaveLength(1);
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
    const server = renderOrderPage(blocked)
      .on("POST", "/api/orders/{receipt}/print-file", () => refusal(422, "still too small"))
      .on("POST", "/api/orders/{receipt}/print-file-run", () => blocked)
      .on("POST", "/api/orders/{receipt}/print-anyway", () => back);
    const anyway = () => server.sent("POST", `/api/orders/${RECEIPT}/print-anyway`);

    const file = new File(["png"], "print.png", { type: "image/png" });
    await userEvent.upload(await screen.findByLabelText("Print file"), file);
    expect(await screen.findByRole("alert")).toHaveTextContent("still too small");
    expect(server.sent("POST", `/api/orders/${RECEIPT}/print-file`)).toHaveLength(1);

    await userEvent.click(screen.getByRole("button", { name: "Fix with an agent" }));
    expect(server.sent("POST", `/api/orders/${RECEIPT}/print-file-run`)).toHaveLength(1);

    await userEvent.click(screen.getByRole("button", { name: "Print anyway" }));
    const dialog = await screen.findByRole("dialog", { name: "Print the file anyway?" });
    expect(within(dialog).getByText(problem)).toBeInTheDocument();
    expect(anyway()).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole("button", { name: "Print anyway" }));

    expect(anyway()).toHaveLength(1);
    expect(
      await screen.findByRole("heading", { name: "Creating the Printify order" }),
    ).toBeInTheDocument();
  });

  it("says on the Next card why a retry was refused", async () => {
    renderOrderPage(
      withCard({ title: "Start T3 Code", primary: { label: "Retry now", does: "retry" } }),
    ).on("POST", "/api/orders/{receipt}/retry", () =>
      refusal(409, "order 4271093384 isn't blocked"),
    );

    await userEvent.click(await screen.findByRole("button", { name: "Retry now" }));

    const next = screen.getByRole("region", { name: "Next step" });
    expect(await within(next).findByRole("alert")).toHaveTextContent("isn't blocked");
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
    const server = renderOrderPage(orderPage({}, { runs: [run] })).on(
      "POST",
      "/api/orders/{receipt}/runs/{run}/finish",
      () => orderPage(),
    );

    await userEvent.click(await screen.findByRole("button", { name: "Finish the run" }));

    await waitFor(() =>
      expect(server.sent("POST", `/api/orders/${RECEIPT}/runs/${RECEIPT}-2/finish`)).toHaveLength(
        1,
      ),
    );
  });
});

describe("design and versions", () => {
  it("shows the current design beside its mockup on the ordered colour", async () => {
    renderOrderPage();

    const design = await screen.findByRole("img", { name: "Candidate A" });
    expect(design).toHaveAttribute(
      "src",
      "/api/files/orders/4271093384/versions%2Fv1.png?editor=1&v=2026-12-02T14%3A10%3A00Z",
    );
    const mockup = screen.getByRole("img", { name: "Candidate A on the Ivory mockup" });
    const src = new URL(mockup.getAttribute("src") ?? "", "https://app.test");
    expect(src.pathname).toBe("/api/mockup-preview");
    expect(src.searchParams.get("design")).toBe("orders/4271093384/versions/v1.png");
    expect(src.searchParams.get("template")).toBe("flat-lay-01");
    expect(src.searchParams.get("colour")).toBe("ivory");
    expect(src.searchParams.get("scale")).toBe("editor");
    expect(src.searchParams.get("v")).toBe("2026-12-02T14:10:00Z");
    expect(screen.getByText("Ivory · L · listing's mockup")).toBeInTheDocument();
  });

  it("opens the design and its mockup full size in the lightbox", async () => {
    renderOrderPage();

    await userEvent.click(
      await screen.findByRole("button", { name: "View Candidate A full size" }),
    );

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Candidate A · design")).toBeInTheDocument();
    expect(within(dialog).getAllByRole("img")[0]?.getAttribute("src")).toBe(
      "/api/files/orders/4271093384/versions%2Fv1.png?editor=1&v=2026-12-02T14%3A10%3A00Z",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "1:1" }));
    expect(within(dialog).getAllByRole("img")[0]?.getAttribute("src")).toBe(
      "/api/files/orders/4271093384/versions%2Fv1.png",
    );
    await userEvent.keyboard("{ArrowRight}");
    expect(within(dialog).getByText("Candidate A · Ivory mockup")).toBeInTheDocument();
    const mockupUrl = new URL(
      within(dialog).getAllByRole("img")[0]?.getAttribute("src") ?? "",
      "https://app.test",
    );
    expect(mockupUrl.searchParams.get("scale")).toBeNull();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen.getByRole("button", { name: "View Candidate A on the Ivory mockup full size" }),
    ).toBeInTheDocument();
  });

  it("warns about a failed check in the strip, and under the design when it is current", async () => {
    renderOrderPage(orderPage({ versions: TWO_VERSIONS, current_version: "v2" }));

    const strip = await screen.findByRole("radiogroup", { name: "Versions" });
    expect(within(strip).getByLabelText("Failed a check")).toBeInTheDocument();
    expect(screen.getByText("Stray text in the corner")).toBeInTheDocument();
  });

  it("keeps the strip read-only once the proof is sent", async () => {
    renderOrderPage(
      orderPage(
        { status: "proof_sent", versions: TWO_VERSIONS },
        { presentation: presentation({ tools: { can_pick: false } }) },
      ),
    );

    expect(await screen.findByRole("radio", { name: /Candidate B/ })).toBeDisabled();
  });

  it("names the versions as the server does, and the version the buyer saw", async () => {
    renderOrderPage(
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
    renderOrderPage(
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
    renderOrderPage(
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
    renderOrderPage(orderPage({ answers: { photo: "photo/1.jpg", name: "Biscuit" } }));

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
    renderOrderPage(orderPage({ answers: { photo: "photo/1.jpg" } }));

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
    renderOrderPage(orderPage({}, { entries: TIMELINE }));

    const scroller = await screen.findByTestId("timeline-scroll");
    await waitFor(() => expect(scroller.scrollTop).toBe(900));
    expect(screen.getByText("Scroll up for older")).toBeInTheDocument();
    height.mockRestore();
    rect.mockRestore();
  });

  it("offers no older entries when every entry fits", async () => {
    const rect = firstDayAt(16);
    renderOrderPage(orderPage({}, { entries: TIMELINE }));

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
    renderOrderPage(orderPage({}, { entries }));

    const sent = await screen.findByRole("img", { name: "The photo the buyer sent" });
    expect(sent.getAttribute("src")).toContain("photo%2Fmessage-1.jpg");
    expect(screen.getByRole("img", { name: "The photo it replaced" })).toBeInTheDocument();
    expect(screen.queryByText("mockup")).toBeNull();
  });

  it("opens a timeline picture full size in the lightbox", async () => {
    const entries = [
      timelineEntry(
        "app",
        {
          title: "The approved design is the print file; it passed its checks.",
          photos: [{ path: "print/print.png", alt: "The print file" }],
        },
        "2026-12-02T15:00:00Z",
      ),
    ];
    renderOrderPage(orderPage({}, { entries }));

    await userEvent.click(
      await screen.findByRole("button", { name: "View The print file full size" }),
    );

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("The print file")).toBeInTheDocument();
    const shown = within(dialog).getAllByRole("img")[0];
    expect(shown?.getAttribute("src")).toMatch(/print%2Fprint\.png\?editor=1$/);
    await userEvent.click(within(dialog).getByRole("button", { name: "1:1" }));
    expect(within(dialog).getAllByRole("img")[0]?.getAttribute("src")).toMatch(
      /print%2Fprint\.png$/,
    );
  });

  it("shows messages and the app's steps by day", async () => {
    renderOrderPage(orderPage({}, { entries: TIMELINE }));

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
    renderOrderPage(orderPage({}, { entries: TIMELINE }));

    const link = await screen.findByRole("link", { name: "Open agent session" });
    expect(link).toHaveAttribute("href", "https://t3.example/thread/abc");
    expect(link).toHaveAttribute("target", "_blank");
    expect(
      screen.getByText("Two versions; one regenerated for stray text. · $0.11"),
    ).toBeInTheDocument();
  });

  it("filters to messages or the app's steps", async () => {
    renderOrderPage(orderPage({}, { entries: TIMELINE }));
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
    renderOrderPage(orderPage({}, { entries: [step] }));
    expect(await screen.findByText("Checking likeness")).toBeInTheDocument();
    // Both pages are the one receipt's, so they would share one page: show one at a time.
    cleanup();

    renderOrderPage(orderPage({}, { entries: [{ ...step, hidden: true }, ...TIMELINE] }));
    await screen.findAllByText("Design agent run · 2 versions");
    expect(screen.queryByText("Checking likeness")).not.toBeInTheDocument();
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
          action: "Uses 1 of 2 free revisions: the design agent edits it",
        },
      },
      "2026-12-02T14:30:00Z",
    );
    renderOrderPage(orderPage({}, { entries: [reply] }));

    expect(await screen.findByText("Changes requested")).toBeInTheDocument();
    expect(
      screen.getByText("→ Uses 1 of 2 free revisions: the design agent edits it"),
    ).toBeInTheDocument();
  });

  it("shows a sent proof's design beside the message", async () => {
    const proof = timelineEntry(
      "seller_message",
      { who: "You", icon: "seller", message: "Here is your proof", versions: ["v1"] },
      "2026-12-02T14:40:00Z",
    );
    renderOrderPage(orderPage({}, { entries: [proof] }));

    const sent = (await screen.findByText("Here is your proof")).closest("li");
    expect(sent?.querySelector("img")).toHaveAttribute(
      "src",
      expect.stringContaining("versions%2Fv1.png"),
    );
  });

  it("calls the versions beside an entry what the design calls them", async () => {
    const run = timelineEntry(
      "agent_run",
      { title: "Design agent run · 2 versions", versions: ["v1", "v2"] },
      "2026-12-02T14:17:00Z",
    );
    renderOrderPage({ ...choosingPage(), entries: [run] });

    const entry = must((await screen.findByText("Design agent run · 2 versions")).closest("li"));
    const pictures = within(entry).getAllByRole("button");
    expect(pictures.map((picture) => picture.getAttribute("aria-label"))).toEqual([
      "View Candidate A full size",
      "View Candidate B full size",
    ]);
  });

  it("links to the Etsy order when the conversation is unknown", async () => {
    renderOrderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Open in" }));
    expect(screen.getByRole("menuitem", { name: "Etsy" })).toHaveAttribute(
      "href",
      "https://www.etsy.com/your/orders/sold?order_id=4271093384",
    );
    expect(screen.queryByRole("link", { name: "Open conversation on Etsy" })).toBeNull();
  });

  it("opens the order in Printify from the Open in menu, which then closes", async () => {
    const url = "https://printify.com/app/order/1/5d39b411749d0a000f30e0f4";
    renderOrderPage(orderPage({}, { printify_url: url }));

    fireEvent.click(await screen.findByRole("button", { name: "Open in" }));
    const printify = screen.getByRole("menuitem", { name: "Printify" });
    expect(printify).toHaveAttribute("href", url);
    fireEvent.click(printify);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("says so in the Open in menu when the order isn't in Printify", async () => {
    renderOrderPage(orderPage({}, { printify_url: null }));

    fireEvent.click(await screen.findByRole("button", { name: "Open in" }));
    expect(screen.getByRole("menuitem", { name: "Not in Printify yet" })).toBeDisabled();
  });
});

describe("live updates", () => {
  it("follows the order's stream from the last event the page holds", async () => {
    renderOrderPage(orderPage({}, { timeline: LOG, entries: TIMELINE }));

    await screen.findByText("Order placed");
    await waitFor(() => expect(stream.opened).toBe(1));
    expect(stream.lastEventId).toBe(LOG.length);
  });

  it("reopens the stream after it drops, from the events the page then holds", async () => {
    renderOrderPage(orderPage({}, { timeline: LOG, entries: TIMELINE }));
    await screen.findByText("Order placed");
    await waitFor(() => expect(stream.opened).toBe(1));

    act(() => stream.drop());
    await act(() => vi.advanceTimersByTimeAsync(3000));

    await waitFor(() => expect(stream.opened).toBe(2));
    expect(stream.lastEventId).toBe(LOG.length);
  });

  it("loads the order again when the window regains focus", async () => {
    const server = renderOrderPage();
    await screen.findByRole("heading", { name: "Pick the design for Hannah's proof" });

    act(() => void window.dispatchEvent(new Event("focus")));

    await waitFor(() => expect(orderLoads(server, RECEIPT)).toBe(2));
  });

  it("updates the page when the order's status changes", async () => {
    const server = renderOrderPage();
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
    answerOrder(server, sent);

    act(() => {
      stream.send({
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
  fakeApi().on("GET", "/api/orders/{receipt}", () => refusal(404, "No such custom order"));
  renderAt("/orders/1", { "/orders/:receipt": <OrderPage /> });

  expect(await screen.findByRole("alert")).toHaveTextContent("No such custom order");
});

describe("an order cleared by retention", () => {
  // Technical design, *Retention and backups*: 90 days after delivery the photo, the
  // versions and the proofs are deleted, so the page asks for none of them.
  // The server leaves a cleared order's entries without thumbnails.
  const cleared = (status: Page["custom"]["order"]["status"] = "closed") =>
    orderPage(
      { status, buyer_data_deleted_at: "2027-03-10T09:00:00Z" },
      { entries: TIMELINE.map((e) => ({ ...e, versions: [] })) },
    );
  const pictures = () =>
    Array.from(document.querySelectorAll("img")).map((img) => img.getAttribute("src") ?? "");

  it.each([
    ["on a desktop", null],
    ["on a phone held upright", false],
    ["on a phone held on its side", true],
  ])(
    "shows a placeholder where the design, the mockup and the photo were, %s",
    async (_, sideways) => {
      if (sideways !== null) onPhone({ sideways });
      renderOrderPage(cleared());

      const stage = await screen.findByRole("region", { name: "Design" });
      expect(stage).toHaveTextContent("Removed 90 days after delivery");
      expect(stage).toHaveTextContent("The print file is kept for reprints.");
      expect(screen.getByRole("region", { name: "From the buyer" })).toHaveTextContent(
        "Photo removed 90 days after delivery",
      );
      expect(screen.queryByRole("radiogroup", { name: "Versions" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Edit design" })).not.toBeInTheDocument();
      // On a phone the Next card leads; on the desktop the design keeps the left column.
      const next = screen.getByRole("region", { name: "Next step" });
      const leads = sideways === null ? [stage, next] : [next, stage];
      expect(must(leads[0]).compareDocumentPosition(must(leads[1]))).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    },
  );

  it("requests no deleted picture, the timeline's run thumbnails included", async () => {
    renderOrderPage(cleared());

    await screen.findByRole("link", { name: "Open agent session" });
    expect(pictures().filter((src) => src.includes(`/api/orders/${RECEIPT}/`))).toEqual([]);
    expect(pictures().filter((src) => src.includes("/api/mockup-previews"))).toEqual([]);
  });

  it("says a cancelled order's data went 90 days after cancellation", async () => {
    renderOrderPage(cleared("cancelled"));

    const stage = await screen.findByRole("region", { name: "Design" });
    expect(stage).toHaveTextContent("Removed 90 days after cancellation");
  });
});
