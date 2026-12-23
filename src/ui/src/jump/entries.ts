import type { BatchIndexEntry } from "../api/batches";
import { listingDesignThumbnailUrl } from "../api/listings";
import { orderImageUrl, type OrderRow } from "../api/orders";
import { destination } from "../pages/batches/batchIndex";
import { needingOrders } from "../pages/orders/needsYouQueue";
import { buyerName } from "../pages/orders/orderText";
import { plural } from "../plural";
import type { ListingSummary } from "../types";
import { thingAt } from "./recents";

/* What the search box can open, and which of it matches. Pure: the box reads the lists. */

export interface Lists {
  orders: OrderRow[];
  listings: ListingSummary[];
  batches: BatchIndexEntry[];
}

export interface Picture {
  url: string;
  /** What a design is shown on; a photo fills its square. */
  on: "light" | "dark" | "photo";
}

export interface Entry {
  id: string;
  group: string;
  label: string;
  hint: string;
  to: string;
  picture: Picture | null;
  /** Everything it is found by, in lowercase. A result can start at each line. */
  text: string;
}

export interface Group {
  title: string;
  entries: Entry[];
}

const MOST = 9;
const MOST_RECENT = 4;
const MOST_ORDERS = 3;

/** What a result is found by. A search that begins one of these ranks before one that doesn't. */
const findable = (...names: (string | null)[]) =>
  `\n${names.filter(Boolean).join("\n")}`.toLowerCase();

const plain = (group: string, to: string, label: string, id = to): Entry => ({
  id,
  group,
  label,
  hint: "",
  to,
  picture: null,
  text: findable(label),
});

const PAGES: Entry[] = [
  plain("Go to", "/", "Dashboard"),
  plain("Go to", "/listings", "Listings"),
  plain("Go to", "/orders", "Orders"),
  plain("Go to", "/pinterest", "Pinterest"),
  plain("Go to", "/batches", "Batches"),
  plain("Go to", "/listing-templates", "Listing Templates"),
  plain("Go to", "/templates", "Mockup Templates"),
  plain("Go to", "/graphic-components", "Graphic components"),
  plain("Go to", "/admin", "Admin"),
];

const ACTIONS: Entry[] = [
  plain("Do", "/listings/new", "New listing"),
  plain("Do", "/batches/new", "New batch from designs"),
  // The page has an entry of its own at this address.
  plain("Do", "/pinterest", "Review next week's pins", "do:/pinterest"),
];

function designPicture(listing: ListingSummary | undefined): Picture | null {
  if (!listing?.design) return null;
  return {
    url: listingDesignThumbnailUrl(listing.design, listing.design_version),
    on: listing.design_backdrop === "light" ? "light" : "dark",
  };
}

/** The buyer's photo, or for a regular order the design they bought. */
function orderPicture(row: OrderRow, bought: ListingSummary | undefined): Picture | null {
  if (row.photo) return { url: orderImageUrl(row.receipt, row.photo, "thumbnail"), on: "photo" };
  const etsys = row.listing_image_url;
  return designPicture(bought) ?? (etsys ? { url: etsys, on: "photo" } : null);
}

function orderEntry(row: OrderRow, listings: Map<string, ListingSummary>): Entry {
  const { buyer, recipient } = row.people;
  const needs = row.next_step.title || row.label;
  const to = `/orders/${row.receipt}`;
  return {
    id: to,
    group: "Orders",
    label: `${buyerName(row.buyer_first_name)}: ${needs}`,
    hint: `#${row.receipt}`,
    to,
    picture: orderPicture(row, listings.get(row.design ?? "")),
    text: findable(
      row.buyer_first_name,
      buyer,
      recipient,
      String(row.receipt),
      `#${row.receipt}`,
      needs,
      row.label,
    ),
  };
}

function listingEntry(row: ListingSummary): Entry {
  const to = `/listings/${encodeURIComponent(row.name)}`;
  return {
    id: to,
    group: "Listings",
    label: row.name,
    hint: row.section ?? "",
    to,
    picture: designPicture(row),
    text: findable(row.name),
  };
}

function batchEntry(entry: BatchIndexEntry): Entry {
  const to = destination(entry);
  return {
    id: to,
    group: "Batches",
    label: entry.label,
    hint: entry.kind === "staging" ? `${entry.designs} staged` : plural(entry.listings, "listing"),
    to,
    picture: null,
    text: findable(entry.label),
  };
}

/** Everything the box can open, ready to match: made when a list changes, not for each letter. */
export function prepare({ orders, listings, batches }: Lists): Entry[] {
  const byName = new Map(listings.map((row) => [row.name, row]));
  return [
    ...orders.map((row) => orderEntry(row, byName)),
    ...listings.map(listingEntry),
    ...batches.map(batchEntry),
    ...PAGES,
    ...ACTIONS,
  ];
}

/** The first `most`, with `aimed` in the last place when it would fall out: a list that has just
 * arrived never takes the highlighted result away. */
function atMost(most: number, entries: Entry[], aimed: string | null): Entry[] {
  const at = entries.findIndex(({ id }) => id === aimed);
  if (at < most) return entries.slice(0, most);
  return [...entries.slice(0, most - 1), ...entries.slice(at, at + 1)];
}

function grouped(entries: Entry[]): Group[] {
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) groups.set(entry.group, [...(groups.get(entry.group) ?? []), entry]);
  return [...groups].map(([title, members]) => ({ title, entries: members }));
}

export const wordsOf = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

/** What matches every word of `query`, those that start with its first word before the others. */
export function search(entries: Entry[], query: string, aimed: string | null): Group[] {
  const words = wordsOf(query);
  const matching = entries.filter(({ text }) => words.every((word) => text.includes(word)));
  const starts = ({ text }: Entry) => text.includes(`\n${words[0]}`);
  const best = [...matching.filter(starts), ...matching.filter((entry) => !starts(entry))];
  return grouped(atMost(MOST, best, aimed));
}

/** What the box offers before anything is typed. `recents` are addresses, newest first; the ones
 * no list has are left out. `here` is the page on screen. */
export function beforeTyping(
  entries: Entry[],
  {
    orders,
    recents,
    here,
    aimed,
  }: { orders: OrderRow[]; recents: string[]; here: string; aimed: string | null },
): Group[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const known = (ids: string[], but: string[]) =>
    ids.filter((id) => !but.includes(id)).flatMap((id) => byId.get(id) ?? []);
  const shown = [thingAt(here) ?? ""];
  const back = atMost(MOST_RECENT, known(recents, shown), aimed);
  const needing = needingOrders(orders).map(({ receipt }) => `/orders/${receipt}`);
  const others = known(needing, [...shown, ...back.map(({ id }) => id)]);
  return [
    { title: "Back to", entries: back },
    { title: "Orders", entries: atMost(MOST_ORDERS, others, aimed) },
    { title: "Do", entries: ACTIONS },
  ].filter((group) => group.entries.length > 0);
}
