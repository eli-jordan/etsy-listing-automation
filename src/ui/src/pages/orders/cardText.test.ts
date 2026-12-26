import { describe, expect, it } from "vitest";
import type { OrderRow } from "../../api/orders";
import { nextCard, orderRow, stepMessage } from "../../test/orders";
import { cardNote, cardTitle, carrier, lookOf, standing } from "./cardText";

const DUE = "2026-12-21T12:00:00Z";
const EXTEND: Partial<OrderRow> = {
  label: "Ship-by date at risk",
  next: "",
  ship_by: DUE,
  ship_by_risk: "Printify expects to ship it on 23 Dec",
  printify_ships_at: "2026-12-23T12:00:00Z",
  next_step: { kind: "ship_by", ...nextCard({ title: "Ship-by date at risk", primary: null }) },
};

describe("a card's title", () => {
  it("is the status, or the step for a date at risk", () => {
    expect(cardTitle(orderRow())).toBe("Pick a proof");
    expect(cardTitle(orderRow(EXTEND))).toBe("Extend ship-by date");
  });

  it("goes back to the status once a message on its way takes the step's place", () => {
    const step = { ...orderRow(EXTEND).next_step, message: stepMessage("wait") };
    const row = orderRow({ ...EXTEND, next_step: step });
    expect(cardTitle(row)).toBe("Ship-by date at risk");
    expect(cardNote(row)).toBeNull();
  });
});

describe("a card's note", () => {
  it.each([
    ["Pick a proof", "Pick the design for Hannah's proof"],
    ["Buyer happy", "Sam is happy"],
    ["In production", "In production"],
    ["Reading reply", "Reading Sam's reply"],
  ])("leaves out what only says %s again", (label, next) => {
    expect(cardNote(orderRow({ label, next }))).toBeNull();
  });

  it.each([
    ["Proof sent", "Waiting for Lena to reply"],
    ["Review revision", "Check the revision, then send it to Lena"],
    ["No delivery reported", "No delivery reported in 45 days"],
    ["Read Sam's reply", "“Love it!”"],
    ["Blocked", "The print file needs fixing"],
  ])("keeps what adds to %s", (label, next) => {
    expect(cardNote(orderRow({ label, next }))).toBe(next);
  });

  it("says what a late date needs, or why it is at risk when the dates don't", () => {
    expect(cardNote(orderRow(EXTEND))).toBe("Will ship late: move the date on Etsy");
    const why = "It's still on hold in Printify";
    expect(cardNote(orderRow({ ...EXTEND, next: why }))).toBe(why);
  });

  it("leaves Printify's approval to the title, and the carrier to the dates", () => {
    const step = { ...orderRow().next_step, kind: "printify_approval" as const };
    const next = "Approve this order to start production.";
    expect(cardNote(orderRow({ label: "Approve in Printify", next, next_step: step }))).toBeNull();

    const shipped = orderRow({
      label: "On the way",
      next: "Shipped 20 Dec with UPS",
      shipped_at: "2026-12-20T12:00:00Z",
    });
    expect(cardNote(shipped)).toBeNull();
    expect(carrier(shipped)).toBe("UPS");
  });
});

describe("how an order stands against its ship-by date", () => {
  it.each([
    [{ printify_ships_at: "2026-12-23T12:00:00Z" }, { words: "2 days late", late: true }],
    [{ printify_ships_at: "2026-12-20T12:00:00Z" }, { words: "1 day early", late: false }],
    [{ printify_ships_at: DUE }, { words: "On time", late: false }],
    [{ shipped_at: "2026-12-22T12:00:00Z" }, { words: "1 day late", late: false }],
    [
      { printify_ships_at: "2026-12-20T12:00:00Z", ship_by_risk: "On hold" },
      { words: "At risk", late: true },
    ],
    [{}, null],
  ])("reads %o as %o", (dates, said) => {
    expect(standing(orderRow({ ship_by: DUE, ...dates }))).toEqual(said);
  });
});

describe("a card's look", () => {
  it("is late first, then a look needed, then its group", () => {
    expect(lookOf(orderRow({ ...EXTEND, tone: "warn" }))).toBe("late");
    expect(lookOf(orderRow({ tone: "error" }))).toBe("warn");
    expect(lookOf(orderRow({ group: "waiting", tone: "neutral" }))).toBe("waiting");
  });
});
