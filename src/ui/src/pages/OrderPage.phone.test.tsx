import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerOrder, fakeOrderPage, renderOrderPage } from "../test/orderPage";
import { nextCard, orderEvent, orderPage, timelineEntry } from "../test/orders";
import { onPhone } from "../test/touch";

/**
 * The order page on a phone (interactions, *Phone*), upright or on its side: one column under
 * the order's picture, the timeline inline, the links out of the app in the pinned ⋯, and the
 * tools open as full-screen sheets.
 */

/** Whether `a` comes before `b` in the page. */
function before(a: Element, b: Element): boolean {
  return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}

const stream = fakeOrderPage();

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

describe.each([
  ["upright", false],
  ["on its side", true],
])("held %s", (_held, sideways) => {
  beforeEach(() => onPhone({ sideways }));

  it("is one column: the Next card, the design, the buyer, then the timeline", async () => {
    renderOrderPage(orderPage({}, { entries: TIMELINE }));

    const design = await screen.findByRole("region", { name: "Design" });
    const next = screen.getByRole("region", { name: "Next step" });
    const buyer = screen.getByRole("region", { name: "From the buyer" });
    const timeline = screen.getByTestId("timeline-scroll");
    expect(before(next, design)).toBe(true);
    expect(before(design, buyer)).toBe(true);
    expect(before(buyer, timeline)).toBe(true);
    expect(timeline).toHaveTextContent("That's Biscuit!");
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(within(design).getByRole("button", { name: "Edit design" })).toBeInTheDocument();
    expect(within(design).getByRole("button", { name: "Edit mockup" })).toBeInTheDocument();
  });

  it("shows the stage chain without names, and which step the order is at under it", async () => {
    renderOrderPage();

    expect(await screen.findByText("Step 2 of 5")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Order progress" })).toBeInTheDocument();
  });

  it("pins Back to Orders, and keeps the links out of the app in ⋯", async () => {
    renderOrderPage(orderPage({}, { conversation_id: 1489203317 }));

    expect(await screen.findByRole("link", { name: /Orders/ })).toHaveAttribute("href", "/orders");
    await userEvent.click(screen.getByRole("button", { name: "More actions" }));
    const links = screen.getByRole("group", { name: "Actions" });
    expect(within(links).getByRole("link", { name: "Open order on Etsy" })).toHaveAttribute(
      "href",
      expect.stringContaining("order_id=4271093384"),
    );
    expect(within(links).getByRole("link", { name: "Open conversation on Etsy" })).toHaveAttribute(
      "href",
      "https://www.etsy.com/messages/1489203317",
    );
    expect(within(links).getByRole("link", { name: "Open order on Printify" })).toHaveAttribute(
      "href",
      "https://printify.com/app/store/123/orders/1?searchKey=123.4",
    );
  });

  it("opens the order in Printify's app from ⋯ on an iPhone", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("iPhone");
    renderOrderPage();

    await userEvent.click(await screen.findByRole("button", { name: "More actions" }));
    expect(screen.getByRole("link", { name: "Open order on Printify" })).toHaveAttribute(
      "href",
      "shortcuts://run-shortcut?name=OpenPrintifyOrder&input=text&text=4271093384",
    );
  });

  it("says in ⋯ when Printify has no order yet", async () => {
    renderOrderPage(orderPage({}, { printify_url: null }));

    await userEvent.click(await screen.findByRole("button", { name: "More actions" }));
    expect(screen.getByRole("button", { name: "Not in Printify yet" })).toBeDisabled();
  });
});

describe("sending on a phone", () => {
  beforeEach(() => onPhone());

  it("drops the hand-over note when the order moves on to another send", async () => {
    const server = renderOrderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Send from your computer" }));
    const sent = orderPage({ status: "proof_sent" });
    answerOrder(
      server,
      orderPage(sent.custom.order, {
        presentation: {
          ...sent.custom.presentation,
          next: nextCard({
            title: "Waiting for Hannah to reply",
            primary: { label: "Send a reminder now", does: "etsy", message: "reminder" },
            secondary: [],
          }),
        },
      }),
    );

    act(() => {
      stream.send({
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
    renderOrderPage(
      orderPage(page.custom.order, {
        presentation: {
          ...page.custom.presentation,
          next: {
            title: "Approve the order in Printify",
            body: "It is on hold.",
            primary: { label: "Approve in Printify", does: "printify", url },
            secondary: [],
            make_anyway: false,
          },
        },
      }),
    );

    const link = await screen.findByRole("link", { name: "Approve in Printify" });
    const href =
      platform === "Android"
        ? `intent://printify.com/app/store/123/orders/1?searchKey=123.4#Intent;scheme=https;package=com.printify.printify;S.browser_fallback_url=${encodeURIComponent(url)};end`
        : `shortcuts://run-shortcut?name=OpenPrintifyOrder&input=text&text=${page.custom.order.receipt}`;
    expect(link).toHaveAttribute("href", href);
    if (platform === "iPhone") {
      expect(screen.getByRole("link", { name: "Open in browser" })).toHaveAttribute("href", url);
    }
  });
});

describe.each([
  ["upright", false],
  ["on its side", true],
])("on a phone held %s", (_held, sideways) => {
  beforeEach(() => onPhone({ sideways }));

  it("sends from the computer, and says the extension sends it from Chrome", async () => {
    renderOrderPage();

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

  it.each([
    ["Edit design", "Design editor"],
    ["Edit mockup", "Mockup"],
  ])("%s opens the %s as a full-screen sheet that Done closes", async (pill, title) => {
    renderOrderPage();

    await userEvent.click(await screen.findByRole("button", { name: pill }));

    const sheet = screen.getByRole("dialog", { name: title });
    expect(sheet).toHaveClass("phone-screen");
    expect(within(sheet).getByText("#4271093384 · Hannah · Ivory · L")).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
