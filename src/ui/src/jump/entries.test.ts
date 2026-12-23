import { describe, expect, it } from "vitest";
import type { BatchIndexEntry } from "../api/batches";
import { listingSummary } from "../test/listings";
import { orderRow } from "../test/orders";
import { beforeTyping, type Lists, prepare, search } from "./entries";

const batch = (over: Partial<BatchIndexEntry> = {}): BatchIndexEntry => ({
  id: "20261107-christmas",
  kind: "batch",
  label: "Christmas pets",
  listing_template: "classic-tee",
  status: "in_review",
  created_at: "2026-11-07T10:00:00Z",
  designs: 12,
  listings: 12,
  drafted: 12,
  reviewed: 0,
  failures: 0,
  undrafted: 0,
  ...over,
});

const lists = (over: Partial<Lists> = {}): Lists => ({
  orders: [],
  listings: [],
  batches: [],
  ...over,
});
const named = (...names: string[]) =>
  lists({ listings: names.map((name) => listingSummary({ name })) });

/** The results for `query` as the box shows them: each group's title, then its labels. */
function found(over: Partial<Lists>, query: string, aimed: string | null = null) {
  return shown(search(prepare(lists(over)), query, aimed));
}
const shown = (groups: ReturnType<typeof search>) =>
  Object.fromEntries(groups.map(({ title, entries }) => [title, entries.map((e) => e.label)]));

describe("search", () => {
  it("wants every word, in any order, and reads a listing's dashes as part of its name", () => {
    const data = named("christmas-2026-elfie", "christmas-2026-gnome", "elfie-at-the-beach");
    expect(found(data, "elfie christmas")).toEqual({ Listings: ["christmas-2026-elfie"] });
    expect(found(data, "Christmas ELFIE ")).toEqual({ Listings: ["christmas-2026-elfie"] });
    expect(found(data, "christmas-2026-elfie")).toEqual({ Listings: ["christmas-2026-elfie"] });
  });

  it("puts what starts with the first word before what only contains it", () => {
    const data = named("black-cat-moon", "moon-phases", "over-the-moon", "moonlit-owl");
    expect(found(data, "moon")).toEqual({
      Listings: ["moon-phases", "moonlit-owl", "black-cat-moon", "over-the-moon"],
    });
  });

  it("finds an order by its buyer, its recipient, its number and what it needs", () => {
    const orders = [
      orderRow(),
      orderRow({
        receipt: 4270811257,
        buyer_first_name: "Marco",
        people: { buyer: "Marco Rossi", recipient: "Lena Holm" },
        label: "Review revision",
        next: "Check revision 1, then send it to Marco",
      }),
    ];
    const marco = { Orders: ["Marco: Check revision 1, then send it to Marco"] };
    for (const query of ["marco", "rossi", "lena", "4270811257", "#42708", "check revision"])
      expect(found({ orders }, query), query).toEqual(marco);
  });

  it("names an order's buyer even when Etsy gave no name", () => {
    const orders = [orderRow({ buyer_first_name: null, next: "Ask for a photo" })];
    expect(found({ orders }, "photo")).toEqual({ Orders: ["The buyer: Ask for a photo"] });
  });

  it("finds batches, the sidebar's pages and the actions", () => {
    expect(found({ batches: [batch()] }, "pets")).toEqual({ Batches: ["Christmas pets"] });
    expect(found({}, "new batch")).toEqual({ Do: ["New batch from designs"] });
    expect(found({}, "listing temp")).toEqual({ "Go to": ["Listing Templates"] });
  });

  it("opens a staging session where its review is", () => {
    const entries = prepare(lists({ batches: [batch({ id: "s1", kind: "staging" })] }));
    expect(search(entries, "christmas", null)[0]?.entries[0]?.to).toBe("/batches/staging/s1");
  });

  it("shows nine at most, the ones that start with the word first, whatever their group", () => {
    const middles = Array.from({ length: 12 }, (_, n) => `a-new-tee-${n}`);
    const groups = search(prepare(named(...middles)), "new", null);
    expect(groups.map(({ title, entries }) => [title, entries.length])).toEqual([
      ["Do", 2],
      ["Listings", 7],
    ]);
  });

  it("finds nothing when a word is nowhere", () => {
    expect(found(named("moon-phases"), "moon zebra")).toEqual({});
  });

  it("keeps the highlighted result when a list that arrives would push it out", () => {
    const early = search(prepare(lists()), "graphic", null);
    const aimed = early[0]?.entries[0]?.id ?? null;
    const many = named(...Array.from({ length: 12 }, (_, n) => `graphic-tee-${n}`));
    const later = shown(search(prepare(many), "graphic", aimed));
    expect(later["Go to"]).toEqual(["Graphic components"]);
    expect(later.Listings).toHaveLength(8);
  });
});

describe("before typing", () => {
  const needing = [1, 2, 3, 4, 5].map((n) =>
    orderRow({ receipt: n, buyer_first_name: `Buyer ${n}`, next: "Pick", ship_by: null }),
  );
  const start = (
    over: Partial<Lists>,
    recents: string[],
    here = "/",
    aimed: string | null = null,
  ) =>
    shown(beforeTyping(prepare(lists(over)), { recents, here, aimed, orders: over.orders ?? [] }));

  it("shows what was opened last, then three orders that need the seller, then the actions", () => {
    const data = { ...named("moon-phases"), orders: needing };
    expect(start(data, ["/orders/2", "/listings/moon-phases"])).toEqual({
      "Back to": ["Buyer 2: Pick", "moon-phases"],
      Orders: ["Buyer 1: Pick", "Buyer 3: Pick", "Buyer 4: Pick"],
      Do: ["New listing", "New batch from designs", "Review next week's pins"],
    });
  });

  it("goes back to four things, never the page on screen nor one that is gone", () => {
    const names = ["a", "b", "c", "d", "e"];
    const recents = ["/listings/gone", ...names.map((name) => `/listings/${name}`)];
    expect(start(named(...names), recents, "/listings/a")["Back to"]).toEqual(["b", "c", "d", "e"]);
    expect(start({}, recents)["Back to"]).toBeUndefined();
  });

  it("leaves out the order on screen", () => {
    expect(start({ orders: needing }, [], "/orders/1").Orders).toEqual([
      "Buyer 2: Pick",
      "Buyer 3: Pick",
      "Buyer 4: Pick",
    ]);
  });

  it("keeps the highlighted one among the four when older things turn up above it", () => {
    const orders = [orderRow({ receipt: 9, group: "waiting", next: "Wait" })];
    const recents = [..."abcd"].map((name) => `/listings/${name}`).concat("/orders/9");
    expect(start({ orders }, recents)["Back to"]).toEqual(["Hannah: Wait"]);
    const data = { ...named("a", "b", "c", "d"), orders };
    expect(start(data, recents, "/", "/orders/9")["Back to"]).toEqual([
      "a",
      "b",
      "c",
      "Hannah: Wait",
    ]);
  });
});
