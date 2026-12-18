import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { OrderPage } from "../api/orders";
import * as clipboard from "../clipboard";
import { queryClient } from "../shell/query";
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

describe("the ship-by date", () => {
  it("says why when the dates don't", async () => {
    renderOrderPage(atRisk({ risk: ON_HOLD, why: ON_HOLD }));
    expect(await card()).toHaveTextContent(`${ON_HOLD}.`);
  });

  it("warns without repeating Printify's date, and hands Etsy the suggested one, or another the seller picks", async () => {
    const server = renderOrderPage(atRisk());
    const warning = await card();
    expect(warning).not.toHaveTextContent(RISK);
    const link = within(warning).getByRole("link", { name: "Extend on Etsy" });
    expect(link).toHaveAttribute(
      "href",
      expect.stringContaining(`#studio-assist-ship-by=${Date.parse(DEC_28) / 1000}`),
    );

    await userEvent.selectOptions(within(warning).getByLabelText("New date"), DEC_30);

    expect(link).toHaveAttribute(
      "href",
      expect.stringContaining(
        `order_id=${RECEIPT}#studio-assist-ship-by=${Date.parse(DEC_30) / 1000}`,
      ),
    );
    expect(server.sent("POST", "/api/orders")).toHaveLength(0);
  });

  it("takes the seller's word for the change once Etsy was opened", async () => {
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
    const warning = await card();
    expect(screen.queryByRole("button", { name: "I changed it on Etsy" })).toBeNull();
    const link = within(warning).getByRole("link", { name: "Extend on Etsy" });
    link.addEventListener("click", (event) => event.preventDefault());
    await userEvent.click(link);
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
    expect(screen.queryByRole("link", { name: "Extend on Etsy" })).toBeNull();
  });

  it("moves a date that isn't at risk from the top of the page", async () => {
    renderOrderPage(
      regularPage({ receipt: RECEIPT, ship_by: shipBy({ risk: null, printify_ships_at: null }) }),
    );
    await userEvent.click(await screen.findByRole("button", { name: "Extend" }));
    expect(screen.getByRole("link", { name: "Extend on Etsy" })).toBeInTheDocument();
    expect(screen.getByText("No ship date yet")).toBeInTheDocument();
  });

  it("keeps the order's own next step under the warning", async () => {
    renderOrderPage(orderPage({ receipt: RECEIPT }, { ship_by: shipBy() }));
    await card();
    expect(screen.getByRole("region", { name: "Next step" })).toBeInTheDocument();
  });

  it("tells a phone, which has no extension, what to press on Etsy", async () => {
    onPhone();
    renderOrderPage(atRisk());
    const link = within(await card()).getByRole("link", { name: "Extend on Etsy" });
    link.addEventListener("click", (event) => event.preventDefault());
    await userEvent.click(link);
    expect(screen.getByText(/choose Update ship by date and pick Mon 28 Dec/)).toBeInTheDocument();
  });

  it("copies the note to the buyer on a phone before opening Etsy's app", async () => {
    onPhone();
    const copy = vi.spyOn(clipboard, "copyText").mockResolvedValue(true);
    renderOrderPage(atRisk()).on("GET", "/api/orders/{receipt}/ship-by/note", ({ query }) => ({
      note: `Hi Judy, the new date is ${query.get("to")}`,
    }));
    const warning = await card();
    await userEvent.selectOptions(within(warning).getByLabelText("New date"), DEC_30);
    // Loaded before the tap, which iOS needs to copy.
    await waitFor(() =>
      expect(queryClient.getQueryData(["ship-by-note", RECEIPT, DEC_30])).toBeDefined(),
    );
    const link = within(warning).getByRole("link", { name: "Extend on Etsy" });
    link.addEventListener("click", (event) => event.preventDefault());
    await userEvent.click(link);

    expect(copy).toHaveBeenCalledWith(`Hi Judy, the new date is ${DEC_30}`);
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Copied your message. In Etsy, open the order's menu, choose Update ship by date and pick Wed 30 Dec, then paste it over Etsy's note.",
    );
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
