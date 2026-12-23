import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { OrderDraft, OrderOutgoing, OrderPage as Page } from "../api/orders";
import * as clipboard from "../clipboard";
import { fakeOrderPage, renderOrderPage } from "../test/orderPage";
import { nextCard, orderPage, regularPage, stepMessage, timelineEntry } from "../test/orders";
import { onPhone } from "../test/touch";

/** Sending from the order's timeline: the message the order sends next waits at the
 * timeline's end, below the conversation; the Next card points at it; Send hands it to the
 * extension, and the entry says how it's going until the conversation shows it. */

fakeOrderPage();

const RECEIPT = 4238047463;
const NOTE = "Hi Meagan,\n\nYour shirt is on its way!";
const APPROVED_AT = "2026-12-03T11:05:00Z";

const SHIPPED: OrderDraft = { kind: "shipped", tag: "Shipped note", text: NOTE, attachments: [] };

const due = (overrides: Partial<Page> = {}): Page => ({
  ...regularPage({
    receipt: RECEIPT,
    next_step: {
      kind: "due_message",
      ...nextCard({ title: "Send Meagan the shipped note", body: NOTE, primary: null }),
      message: stepMessage("review", { kind: "shipped", review: "Review the note" }),
    },
  }),
  draft: SHIPPED,
  ...overrides,
});

const going = (overrides: Partial<OrderOutgoing> = {}): OrderOutgoing => ({
  kind: "shipped",
  tag: "Shipped note",
  text: NOTE,
  ship_by_to: null,
  state: "approved",
  approved_at: APPROVED_AT,
  sent_at: null,
  failed_at: null,
  error: null,
  maybe_sent: false,
  retry_at: null,
  version: null,
  attachments: [],
  ...overrides,
});

const outgoing = () => screen.findByRole("listitem", { name: "Message to send" });
const next = () => screen.findByRole("region", { name: "Next step" });

describe("the message to send", () => {
  it("waits at the timeline's end, and the Next card points at it", async () => {
    renderOrderPage(due());

    const card = await next();
    expect(within(card).getByRole("button", { name: "Review the note ↓" })).toBeInTheDocument();
    expect(within(card).queryByText("Your shirt is on its way!")).toBeNull();
    expect(within(card).getByRole("button", { name: "Mark as sent" })).toBeInTheDocument();
    const entry = await outgoing();
    expect(entry).toHaveTextContent("Shipped note");
    expect(entry).toHaveTextContent("Your shirt is on its way!");
    expect(entry).toHaveTextContent(
      "The Listings extension is online and sends it within a minute",
    );
  });

  it("leads the Next card to a message that didn't send, and says why", async () => {
    const message = stepMessage("settle", {
      kind: "shipped",
      review: "Review the note",
      error: "Not sent: No Send button.",
    });
    const page = due({
      draft: null,
      outgoing: going({ state: "failed", error: "No Send button" }),
    });
    renderOrderPage({ ...page, next_step: { ...page.next_step, message } });

    const card = await next();
    expect(within(card).getByRole("button", { name: "Review the note ↓" })).toBeInTheDocument();
    expect(within(card).getByText("Not sent: No Send button.")).toHaveClass("text-danger");
  });

  it("sends the seller's own words once edited", async () => {
    const server = renderOrderPage(due()).on("POST", "/api/orders/{receipt}/outbox", () =>
      due({ draft: null, outgoing: going({ text: "Hi Meagan, it shipped!" }) }),
    );
    const entry = await outgoing();

    await userEvent.click(within(entry).getByRole("button", { name: "Edit" }));
    const box = within(entry).getByRole("textbox", { name: "Message" });
    await userEvent.clear(box);
    await userEvent.type(box, "Hi Meagan, it shipped!");
    await userEvent.click(within(entry).getByRole("button", { name: "Send" }));

    await waitFor(() =>
      expect(server.sent("POST", `/api/orders/${RECEIPT}/outbox`)[0]?.body).toEqual({
        kind: "shipped",
        text: "Hi Meagan, it shipped!",
      }),
    );
    expect(await screen.findByText(/waiting for Chrome/)).toBeInTheDocument();
  });

  it("can be cancelled while it waits for the extension", async () => {
    const server = renderOrderPage(due({ draft: null, outgoing: going() })).on(
      "DELETE",
      "/api/orders/{receipt}/outbox",
      () => due(),
    );
    const entry = await outgoing();
    expect(entry).toHaveTextContent("Not sent yet");

    await userEvent.click(within(entry).getByRole("button", { name: "Cancel" }));

    await waitFor(() =>
      expect(server.sent("DELETE", `/api/orders/${RECEIPT}/outbox`)).toHaveLength(1),
    );
    expect(await screen.findByRole("button", { name: "Send" })).toBeInTheDocument();
  });

  it("says when the extension is offline, and sending it by hand withdraws the approval", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const server = renderOrderPage(
      due({
        draft: null,
        outgoing: going(),
        extension: { online: false, seen_at: "2026-12-03T10:12:00Z" },
      }),
    ).on("DELETE", "/api/orders/{receipt}/outbox", () => due());

    const entry = await outgoing();
    expect(entry).toHaveTextContent(
      /The Listings extension last checked in at .*it sends once Chrome is open/,
    );
    await userEvent.click(within(entry).getByRole("button", { name: /Send on Etsy/ }));

    expect(open).toHaveBeenCalledWith(
      expect.stringContaining("/your/orders/sold"),
      "_blank",
      "noopener",
    );
    await waitFor(() =>
      expect(server.sent("DELETE", `/api/orders/${RECEIPT}/outbox`)).toHaveLength(1),
    );
  });

  it("says it couldn't confirm a send that may have gone, and points at the conversation", async () => {
    const server = renderOrderPage(
      due({
        conversation_id: 1489203317,
        draft: null,
        outgoing: going({
          state: "failed",
          maybe_sent: true,
          error: "Couldn't confirm it went: check the conversation before trying again.",
        }),
      }),
    ).on("POST", "/api/orders/{receipt}/outbox", () => due({ draft: null, outgoing: going() }));
    const entry = await outgoing();

    expect(entry).toHaveTextContent("Couldn't confirm it went: check the conversation");
    expect(within(entry).queryByRole("button", { name: /Send on Etsy/ })).toBeNull();
    expect(within(entry).getByRole("link", { name: "Open conversation" })).toHaveAttribute(
      "href",
      expect.stringContaining("/messages/1489203317"),
    );
    await userEvent.click(within(entry).getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(server.sent("POST", `/api/orders/${RECEIPT}/outbox`)[0]?.body).toEqual({
        kind: "shipped",
        text: NOTE,
      }),
    );
  });

  it("points at the order on Etsy when it may have started a conversation the app hasn't read", async () => {
    renderOrderPage(
      due({
        conversation_id: null,
        draft: null,
        outgoing: going({ state: "failed", maybe_sent: true, error: "Couldn't confirm it went." }),
      }),
    );
    const entry = await outgoing();

    expect(within(entry).getByRole("link", { name: "Open the order on Etsy" })).toHaveAttribute(
      "href",
      expect.stringContaining(`/your/orders/sold?order_id=${RECEIPT}`),
    );
  });

  it("says why Etsy didn't take it, and offers to send it by hand", async () => {
    renderOrderPage(
      due({ draft: null, outgoing: going({ state: "failed", error: "Etsy said: try later" }) }),
    );

    const entry = await outgoing();
    expect(entry).toHaveTextContent("Not sent: Etsy said: try later");
    expect(within(entry).getByRole("button", { name: /Send on Etsy/ })).toBeInTheDocument();
  });

  it("says it tries again by itself, and may still be sent by hand or cancelled", async () => {
    renderOrderPage(
      due({
        draft: null,
        outgoing: going({
          state: "retrying",
          error: "No Send button.",
          retry_at: "2026-12-03T11:08:00Z",
        }),
      }),
    );

    const entry = await outgoing();
    expect(entry).toHaveTextContent(/Not sent yet: No Send button\. Trying again at .*\d\d:\d\d/);
    expect(within(entry).getByRole("button", { name: /Send on Etsy/ })).toBeInTheDocument();
    expect(within(entry).getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });

  it("says when a message the extension sent was approved and sent", async () => {
    const said = timelineEntry(
      "seller_message",
      { id: "seller-abc", who: "You", icon: "seller", message: NOTE },
      "2026-12-03T11:07:00Z",
    );
    const sent = { message_id: "seller-abc", approved_at: APPROVED_AT, sent_at: said.at };
    renderOrderPage({ ...regularPage({ receipt: RECEIPT, entries: [said] }), delivered: [sent] });

    expect(await screen.findByText(/Approved .* · Sent /)).toBeInTheDocument();
  });

  it("is a liquid glass button on a phone", async () => {
    onPhone();
    renderOrderPage(due());

    const review = within(await next()).getByRole("button", { name: "Review the note ↓" });
    expect(review).toHaveClass("btn-glass");
  });
});

describe("an edited message", () => {
  const offline = { extension: { online: false, seen_at: null } };

  it("doesn't lend its words to the ship-by note put in its place", async () => {
    const ship_by = {
      due: "2026-12-21T12:00:00Z",
      moved_from: null,
      printify_ships_at: null,
      risk: "It's still on hold in Printify",
      why: null,
      can_extend: true,
      dates: ["2026-12-28T12:00:00Z"],
      suggested: "2026-12-28T12:00:00Z",
    };
    renderOrderPage(due({ ship_by })).on("GET", "/api/orders/{receipt}/ship-by/note", () => ({
      note: "Hi Meagan, new date",
    }));
    await userEvent.click(within(await outgoing()).getByRole("button", { name: "Edit" }));

    const card = screen.getByRole("region", { name: "Ship-by date at risk" });
    await userEvent.click(within(card).getByRole("button", { name: "Review the note ↓" }));

    expect(await screen.findByRole("button", { name: "Move date and send" })).toBeInTheDocument();
    const entry = await outgoing();
    expect(entry).toHaveTextContent("Hi Meagan, new date");
    expect(within(entry).queryByRole("textbox")).toBeNull();
  });

  it("is copied as edited when it's sent by hand from a phone", async () => {
    onPhone();
    const copy = vi.spyOn(clipboard, "copyText").mockResolvedValue(true);
    renderOrderPage(due(offline));
    const entry = await outgoing();
    await userEvent.click(within(entry).getByRole("button", { name: "Edit" }));
    const box = within(entry).getByRole("textbox", { name: "Message" });
    await userEvent.clear(box);
    await userEvent.type(box, "It shipped!");

    await userEvent.click(within(entry).getByRole("link", { name: /Copy & open in Etsy/ }));

    expect(copy).toHaveBeenCalledWith("It shipped!");
  });
});

describe("a custom order's proof", () => {
  const proof: OrderDraft = {
    kind: "proof",
    tag: "Proof",
    text: "Hi Hannah,\n\nHere is the proof.",
    attachments: [
      { role: "design", url: "/api/orders/4271093384/proof-design/v1" },
      { role: "mockup", url: "/api/mockup-preview?design=x" },
    ],
  };

  it("waits with its pictures, and the card keeps its tools quiet", async () => {
    const page = orderPage(
      {},
      {
        next_step: {
          kind: "custom",
          ...nextCard({
            primary: { does: "etsy", label: "Send proof for approval", message: "proof" },
            secondary: [{ label: "Refine design", tool: "design" }],
          }),
          message: stepMessage("review", { kind: "proof", review: "Review the proof" }),
        },
      },
    );
    renderOrderPage({ ...page, draft: proof });

    const card = await next();
    expect(within(card).getByRole("button", { name: "Review the proof ↓" })).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Send proof for approval" })).toBeNull();
    expect(within(card).getByRole("button", { name: "Refine design" })).toHaveClass("btn-sm");
    const entry = await outgoing();
    expect(within(entry).getAllByRole("img")).toHaveLength(2);
    expect(entry).toHaveTextContent("pictures attached");
  });
});
