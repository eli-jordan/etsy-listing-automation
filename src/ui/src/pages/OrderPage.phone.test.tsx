import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as followUpsApi from "../api/followUps";
import * as ordersApi from "../api/orders";
import type { OrderPage as Page, OrderStreamEvent } from "../api/orders";
import type { EventStreamOptions } from "../api/sse";
import { must } from "../test/helpers";
import { nextCard, NOW, orderEvent, orderPage, timelineEntry } from "../test/orders";
import { onPhone } from "../test/touch";
import { OrderPage } from "./OrderPage";

/**
 * The order page on a phone (interactions, *Phone*). Upright it is one column with the
 * timeline in a drawer from the right, and the tools open as full-screen sheets; on its side
 * it keeps the desktop's two columns.
 */

function renderOrder(page: Page = orderPage()) {
  vi.mocked(ordersApi.getOrder).mockResolvedValue(page);
  return render(
    <MemoryRouter initialEntries={[`/orders/${page.order.receipt}`]}>
      <Routes>
        <Route path="/orders/:receipt" element={<OrderPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

/** Whether `a` comes before `b` in the page. */
function before(a: Element, b: Element): boolean {
  return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}

let stream: EventStreamOptions<OrderStreamEvent> | null = null;

const TIMELINE = [
  timelineEntry(
    "buyer_message",
    { who: "Hannah", icon: "buyer", message: "That's Biscuit!" },
    "2026-12-01T11:00:00Z",
  ),
  timelineEntry(
    "agent_run",
    { title: "Design agent run · 1 version", versions: ["v1"] },
    "2026-12-02T14:12:00Z",
  ),
];

beforeEach(() => {
  vi.spyOn(followUpsApi, "getFollowUp").mockResolvedValue(null);
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
  vi.spyOn(ordersApi, "getOrder");
  vi.spyOn(ordersApi, "openOrderEvents").mockImplementation((_receipt, options) => {
    stream = options;
    return { close: vi.fn() };
  });
  vi.spyOn(window, "open").mockReturnValue(null);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("upright", () => {
  beforeEach(() => onPhone());

  it("is one column: the Next card, the design, then the buyer", async () => {
    renderOrder(orderPage({}, { entries: TIMELINE }));

    const design = await screen.findByRole("region", { name: "Design" });
    const next = screen.getByRole("region", { name: "Next step" });
    const buyer = screen.getByRole("region", { name: "From the buyer" });
    expect(before(next, design)).toBe(true);
    expect(before(design, buyer)).toBe(true);
    expect(screen.queryByTestId("timeline-scroll")).not.toBeInTheDocument();
    expect(within(design).getByRole("button", { name: "Edit design" })).toBeInTheDocument();
    expect(within(design).getByRole("button", { name: "Edit mockup" })).toBeInTheDocument();
  });

  it("shows the stage chain without names, and names the current step under it", async () => {
    renderOrder();

    expect(await screen.findByText("Step 2 of 5 ·")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Step 2 of 5: Proof" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Order progress" })).toBeInTheDocument();
  });

  it("slides the timeline in from the right, and Escape or the backdrop puts it away", async () => {
    renderOrder(orderPage({}, { entries: TIMELINE }));

    await userEvent.click(await screen.findByRole("button", { name: /Timeline/ }));
    const drawer = screen.getByRole("dialog", { name: "Timeline" });
    expect(within(drawer).getByTestId("timeline-scroll")).toHaveTextContent("That's Biscuit!");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Timeline" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Timeline/ }));
    await userEvent.click(screen.getByRole("button", { name: "Close the timeline" }));
    expect(screen.queryByRole("dialog", { name: "Timeline" })).not.toBeInTheDocument();
  });

  it("opens the timeline at the newest entry", async () => {
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900);
    renderOrder(orderPage({}, { entries: TIMELINE }));

    await userEvent.click(await screen.findByRole("button", { name: /Timeline/ }));
    const scroller = screen.getByTestId("timeline-scroll");
    await waitFor(() => expect(scroller.scrollTop).toBe(900));
  });
});

describe("sending on a phone", () => {
  beforeEach(() => onPhone());

  it("sends from the computer, and says the extension sends it from Chrome", async () => {
    renderOrder();

    const card = await screen.findByRole("region", { name: "Next step" });
    expect(
      within(card).getByText(
        "Sending goes through the Etsy extension in Chrome, so it happens on your computer.",
      ),
    ).toBeInTheDocument();
    expect(
      within(card).queryByRole("button", { name: "Send proof for approval" }),
    ).not.toBeInTheDocument();

    await userEvent.click(within(card).getByRole("button", { name: "Send from your computer" }));

    expect(window.open).not.toHaveBeenCalled();
    expect(
      within(card).getByText(
        "Ready on your computer: open this order there and press Send proof for approval. The extension fills in the Etsy message.",
      ),
    ).toBeInTheDocument();
  });

  it("drops the hand-over note when the order moves on to another send", async () => {
    renderOrder();
    await userEvent.click(await screen.findByRole("button", { name: "Send from your computer" }));
    const sent = orderPage({ status: "proof_sent" });
    vi.mocked(ordersApi.getOrder).mockResolvedValue({
      ...sent,
      presentation: {
        ...sent.presentation,
        next: nextCard({
          title: "Waiting for Hannah to reply",
          primary: { label: "Send a reminder now", does: "etsy", message: "reminder" },
          secondary: [],
        }),
      },
    });

    act(() => {
      stream?.onEvent({
        ...orderEvent("status", { from: "proof_ready", to: "proof_sent", trigger: "proof_sent" }),
        seq: 1,
      });
    });

    await screen.findByRole("heading", { name: "Waiting for Hannah to reply" });
    expect(screen.queryByText(/Ready on your computer/)).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "Sending goes through the Etsy extension in Chrome, so it happens on your computer.",
      ),
    ).toBeInTheDocument();
  });

  it.each(["Android", "iPhone"])("links to Printify on %s", async (platform) => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(platform);
    const url = "https://printify.com/app/store/123/orders/1?searchKey=123.4";
    const page = orderPage({ status: "on_hold_in_printify" });
    renderOrder({
      ...page,
      presentation: {
        ...page.presentation,
        next: {
          title: "Approve the order in Printify",
          body: "It is on hold.",
          primary: { label: "Approve in Printify", does: "printify", url },
          secondary: [],
          make_anyway: false,
        },
      },
    });

    const link = await screen.findByRole("link", { name: "Approve in Printify" });
    const href =
      platform === "Android"
        ? `intent://printify.com/app/store/123/orders/1?searchKey=123.4#Intent;scheme=https;package=com.printify.printify;S.browser_fallback_url=${encodeURIComponent(url)};end`
        : `shortcuts://run-shortcut?name=OpenPrintifyOrder&input=text&text=${page.order.receipt}`;
    expect(link).toHaveAttribute("href", href);
    if (platform === "iPhone") {
      expect(screen.getByRole("link", { name: "Open in browser" })).toHaveAttribute("href", url);
    }
  });

  it("links to the Etsy conversation from the timeline drawer", async () => {
    renderOrder(orderPage({}, { conversation_id: 1489203317 }));

    await userEvent.click(await screen.findByRole("button", { name: /Timeline/ }));
    const drawer = screen.getByRole("dialog", { name: "Timeline" });
    expect(within(drawer).getByRole("link", { name: "Open conversation on Etsy" })).toHaveAttribute(
      "href",
      "https://www.etsy.com/messages/1489203317",
    );
  });
});

describe("the tools", () => {
  beforeEach(() => onPhone());

  it.each([
    ["Edit design", "Design editor"],
    ["Edit mockup", "Mockup"],
  ])("%s opens the %s as a full-screen sheet that Done closes", async (pill, title) => {
    renderOrder();

    await userEvent.click(await screen.findByRole("button", { name: pill }));

    const sheet = screen.getByRole("dialog", { name: title });
    expect(sheet).toHaveClass("phone-screen");
    expect(within(sheet).getByText("#4271093384 · Hannah · Ivory · L")).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("on its side", () => {
  beforeEach(() => onPhone({ sideways: true }));

  it("keeps two columns: the design and the buyer, beside the Next card and the timeline", async () => {
    renderOrder();

    const design = await screen.findByRole("region", { name: "Design" });
    const side = screen.getByRole("complementary", { name: "Next step and timeline" });
    const buyer = screen.getByRole("region", { name: "From the buyer" });
    expect(before(design, buyer)).toBe(true);
    expect(before(buyer, side)).toBe(true);
    expect(within(side).getByRole("region", { name: "Next step" })).toBeInTheDocument();
    expect(screen.getByText("Step 2 of 5 ·")).toBeInTheDocument();
  });

  it("still sends from the computer", async () => {
    renderOrder();

    expect(
      await screen.findByRole("button", { name: "Send from your computer" }),
    ).toBeInTheDocument();
  });

  it("opens a tool as a full-screen sheet", async () => {
    renderOrder();

    await userEvent.click(await screen.findByRole("button", { name: "Edit design" }));

    expect(must(screen.getByRole("dialog", { name: "Design editor" }))).toHaveClass("phone-screen");
  });
});

describe.each([
  ["upright", false],
  ["on its side", true],
])("an order cleared by retention, on a phone held %s", (_held, sideways) => {
  beforeEach(() => onPhone({ sideways }));

  it("shows the placeholders in place of the design and the photo, with no Edit pills", async () => {
    renderOrder(
      orderPage(
        { status: "closed", buyer_data_deleted_at: "2027-03-10T09:00:00Z" },
        { entries: TIMELINE },
      ),
    );

    const stage = await screen.findByRole("region", { name: "Design" });
    expect(stage).toHaveTextContent("Removed 90 days after delivery");
    expect(screen.getByRole("region", { name: "From the buyer" })).toHaveTextContent(
      "Photo removed 90 days after delivery",
    );
    expect(screen.queryByRole("button", { name: "Edit design" })).not.toBeInTheDocument();
    // Upright the Next card leads; on its side the design keeps the desktop's left column.
    const next = screen.getByRole("region", { name: "Next step" });
    expect(sideways ? before(stage, next) : before(next, stage)).toBe(true);
  });
});
