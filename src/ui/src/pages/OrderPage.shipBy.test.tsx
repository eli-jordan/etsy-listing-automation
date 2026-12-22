import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { OrderPage } from "../api/orders";
import * as clipboard from "../clipboard";
import { refusal } from "../test/api";
import { renderOrderPage } from "../test/orderPage";
import { nextCard, orderPage, regularPage } from "../test/orders";
import { onPhone } from "../test/touch";

/** Both people on an order that ships to someone else, and the ship-by date: the warning when
 * Printify won't make it, and moving it on Etsy. The server decides when it's at risk. */

const RECEIPT = 4238047463;
const RISK = "Printify expects to ship it Sat 26 Dec";
const DEC_28 = "2026-12-28T12:00:00Z";
const DEC_30 = "2026-12-30T12:00:00Z";

type ShipBy = NonNullable<OrderPage["ship_by"]>;

const shipBy = (overrides: Partial<ShipBy> = {}): ShipBy => ({
  due: "2026-12-21T12:00:00Z",
  moved_from: null,
  printify_ships_at: "2026-12-26T12:00:00Z",
  risk: RISK,
  why: null,
  can_extend: true,
  dates: [DEC_28, DEC_30],
  suggested: DEC_28,
  ...overrides,
});

const atRisk = (overrides: Partial<ShipBy> = {}) =>
  regularPage({
    receipt: RECEIPT,
    ship_by: shipBy(overrides),
    next_step: { kind: "ship_by", ...nextCard({ title: "Ship-by date at risk", primary: null }) },
  });

const ON_HOLD = "It's still on hold in Printify";

const card = () => screen.findByRole("region", { name: "Ship-by date at risk" });
const outgoing = () => screen.findByRole("listitem", { name: "Message to send" });

describe("the ship-by date", () => {
  it("says why when the dates don't", async () => {
    renderOrderPage(atRisk({ risk: ON_HOLD, why: ON_HOLD }));
    expect(await card()).toHaveTextContent(`${ON_HOLD}.`);
  });

  it("warns without repeating Printify's date, and puts the note for the date picked at the timeline's end", async () => {
    const server = renderOrderPage(atRisk()).on(
      "GET",
      "/api/orders/{receipt}/ship-by/note",
      ({ query }) => ({ note: `Hi Judy, the new date is ${query.get("to")}` }),
    );
    const warning = await card();
    expect(warning).not.toHaveTextContent(RISK);
    expect(within(warning).queryByRole("link", { name: "Extend on Etsy" })).toBeNull();

    await userEvent.selectOptions(within(warning).getByLabelText("New date"), DEC_30);
    await userEvent.click(within(warning).getByRole("button", { name: "Review the note ↓" }));

    const note = await outgoing();
    expect(note).toHaveTextContent(
      "Moves Etsy's ship-by date from Mon 21 Dec to Wed 30 Dec when it sends",
    );
    expect(note).toHaveTextContent(`Hi Judy, the new date is ${DEC_30}`);
    expect(server.sent("POST", "/api/orders")).toHaveLength(0);
  });

  it("moves the date and sends the note through the extension", async () => {
    const server = renderOrderPage(atRisk())
      .on("GET", "/api/orders/{receipt}/ship-by/note", () => ({ note: "Hi Judy, new date" }))
      .on("POST", "/api/orders/{receipt}/outbox", () => atRisk());
    await userEvent.click(within(await card()).getByRole("button", { name: "Review the note ↓" }));

    await userEvent.click(
      within(await outgoing()).getByRole("button", { name: "Move date and send" }),
    );

    await waitFor(() =>
      expect(server.sent("POST", `/api/orders/${RECEIPT}/outbox`)[0]?.body).toEqual({
        kind: "ship-by-extended",
        text: "Hi Judy, new date",
        ship_by_to: DEC_28,
      }),
    );
  });

  it.each([
    ["ship-by-extended", "failed", /didn't send: settle it in the timeline first/],
    ["ship-by-extended", "approved", /The new date and its note are on their way/],
    ["shipped", "approved", /Another message is on its way/],
  ] as const)("waits for the %s message that is %s", async (kind, state, why) => {
    const outgoing: OrderPage["outgoing"] = {
      kind,
      tag: "Note",
      text: "Hi",
      ship_by_to: null,
      state,
      approved_at: "2026-12-03T11:05:00Z",
      sent_at: null,
      failed_at: null,
      error: null,
      maybe_sent: false,
      retry_at: null,
      attachments: [],
    };
    renderOrderPage({ ...atRisk(), outgoing });

    expect(await card()).toHaveTextContent(why);
    expect(within(await card()).getByRole("button", { name: "Review the note ↓" })).toBeDisabled();
  });

  it("takes the seller's word for a change made on Etsy", async () => {
    const moved = regularPage({
      receipt: RECEIPT,
      ship_by: shipBy({
        due: DEC_28,
        moved_from: "2026-12-21T12:00:00Z",
        risk: null,
        can_extend: false,
        dates: [],
        suggested: null,
      }),
    });
    const server = renderOrderPage(atRisk()).on(
      "POST",
      "/api/orders/{receipt}/ship-by",
      () => moved,
    );
    await card();
    await userEvent.click(screen.getByRole("button", { name: "I changed it on Etsy" }));

    expect(await screen.findByText(/moved from 21 Dec/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Ship-by date at risk" })).toBeNull();
    expect(server.sent("POST", `/api/orders/${RECEIPT}/ship-by`)[0]?.body).toEqual({ to: DEC_28 });
  });

  it("dismisses the warning, or says why it couldn't", async () => {
    const server = renderOrderPage(atRisk()).on(
      "POST",
      "/api/orders/{receipt}/ship-by/dismiss",
      () => refusal(409, "That order has shipped."),
    );
    await userEvent.click(within(await card()).getByRole("button", { name: "Dismiss" }));
    expect(await screen.findByText("That order has shipped.")).toBeInTheDocument();

    server.on("POST", "/api/orders/{receipt}/ship-by/dismiss", () =>
      regularPage({ receipt: RECEIPT, ship_by: shipBy({ risk: null }) }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    await screen.findByRole("button", { name: "Extend" });
    expect(screen.queryByRole("region", { name: "Ship-by date at risk" })).toBeNull();
  });

  it.each([
    [{ dates: [], suggested: null }, /Etsy moves a date by at most 21 days/],
    [{ can_extend: false, moved_from: "2026-12-14T12:00:00Z" }, /You already moved this date/],
    [{ can_extend: false }, /The date has passed/],
  ])("says why the date can't move: %j", async (overrides, why) => {
    renderOrderPage(atRisk(overrides));
    expect(await card()).toHaveTextContent(why);
    expect(screen.queryByRole("button", { name: "Review the note ↓" })).toBeNull();
  });

  it("moves a date that isn't at risk from the top of the page", async () => {
    renderOrderPage(
      regularPage({ receipt: RECEIPT, ship_by: shipBy({ risk: null, printify_ships_at: null }) }),
    );
    await userEvent.click(await screen.findByRole("button", { name: "Extend" }));
    expect(screen.getByRole("button", { name: "Review the note ↓" })).toBeInTheDocument();
    expect(screen.getByText("No ship date yet")).toBeInTheDocument();
  });

  it("keeps the order's own next step under the warning", async () => {
    renderOrderPage(orderPage({ receipt: RECEIPT }, { ship_by: shipBy() }));
    await card();
    expect(screen.getByRole("region", { name: "Next step" })).toBeInTheDocument();
  });

  it("copies the note on a phone before opening Etsy's app while the extension is offline", async () => {
    onPhone();
    const copy = vi.spyOn(clipboard, "copyText").mockResolvedValue(true);
    const offline = { ...atRisk(), extension: { online: false, seen_at: null } };
    renderOrderPage(offline).on("GET", "/api/orders/{receipt}/ship-by/note", () => ({
      note: "Hi Judy, new date",
    }));
    await userEvent.click(within(await card()).getByRole("button", { name: "Review the note ↓" }));

    const note = await outgoing();
    expect(note).toHaveTextContent("Studio assist hasn't checked in yet");
    const etsy = within(note).getByRole("link", { name: /Copy & open in Etsy/ });
    expect(etsy).toHaveAttribute(
      "href",
      expect.stringContaining(`#studio-assist-ship-by=${Date.parse(DEC_28) / 1000}`),
    );
    await userEvent.click(etsy);

    expect(copy).toHaveBeenCalledWith("Hi Judy, new date");
  });
});

const sides = () => screen.findByRole("region", { name: "Buyer and ship dates" });

describe("the buyer and ship dates at the top", () => {
  const PEOPLE = { buyer: "Sarah Miller", recipient: "Dana Price" };

  it.each([
    ["regular", regularPage({ receipt: RECEIPT, people: PEOPLE })],
    ["custom", orderPage({ receipt: RECEIPT }, { people: PEOPLE })],
  ])("names the Etsy buyer and the recipient on a %s order, once", async (_kind, page) => {
    renderOrderPage(page);
    expect(await sides()).toHaveTextContent("Sarah Miller Etsy buyerDana Price recipient");
    expect(screen.getAllByText("Dana Price")).toHaveLength(1);
  });

  it("says when a name isn't known", async () => {
    renderOrderPage(regularPage({ receipt: RECEIPT, people: { buyer: null, recipient: null } }));
    expect(await sides()).toHaveTextContent("name not known Etsy buyername not known recipient");
  });

  it("opens the date picker from how late it is", async () => {
    renderOrderPage(regularPage({ receipt: RECEIPT, ship_by: shipBy({ risk: null }) }));
    const late = await screen.findByRole("button", { name: /5 days late/ });
    expect(screen.queryByLabelText("New date")).toBeNull();
    await userEvent.click(late);
    expect(screen.getByLabelText("New date")).toHaveValue(DEC_28);
  });

  it("has the date picker open when the list asks for it", async () => {
    renderOrderPage(regularPage({ receipt: RECEIPT, ship_by: shipBy({ risk: null }) }), "?extend");
    expect(await screen.findByLabelText("New date")).toHaveValue(DEC_28);
  });

  it.each([
    ["late", {}, "5 days late after Etsy's ship-by date"],
    [
      "early",
      { risk: null, printify_ships_at: "2026-12-18T12:00:00Z" },
      "3 days early before Etsy's ship-by date",
    ],
    [
      "at risk",
      { risk: "Printify gives no ship date", printify_ships_at: null },
      "No ship date yet At risk Printify gives no ship date",
    ],
  ])("says when an order is %s", async (_how, overrides, says) => {
    renderOrderPage(regularPage({ receipt: RECEIPT, ship_by: shipBy(overrides) }));
    const text = (await sides()).textContent;
    expect(text?.replace(/\s+/g, "")).toContain(says.replace(/\s+/g, ""));
  });

  it("gives no verdict when both dates are the same day", async () => {
    renderOrderPage(
      regularPage({
        receipt: RECEIPT,
        ship_by: shipBy({ risk: null, printify_ships_at: "2026-12-21T09:00:00Z" }),
      }),
    );
    expect(await sides()).not.toHaveTextContent(/late|early|risk/);
  });
});
