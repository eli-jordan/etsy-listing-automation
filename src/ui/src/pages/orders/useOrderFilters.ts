import type { OrderRow } from "../../api/orders";
import type { FilterGroup } from "../../components/filterTokens";
import { useAddressFilters } from "../../hooks/useAddressFilters";
import type { ListFilters } from "../../phone/FindInList";
import { useIsPhone } from "../../phone/usePhone";
import { isPhotoAnswer } from "./orderText";

export const GROUPS = [
  { key: "needs_you", title: "Needs you", hint: "" },
  { key: "waiting", title: "Waiting", hint: "On the buyer, Printify or the parcel" },
  { key: "done", title: "Done", hint: "" },
] as const;

const GROUP_LABELS = Object.fromEntries(GROUPS.map(({ key, title }) => [key, title]));

const TYPE_LABELS: Record<string, string> = { custom: "Custom", regular: "Regular" };

const names = (row: OrderRow) =>
  [row.buyer_first_name, row.people.buyer, row.people.recipient].filter((name): name is string =>
    Boolean(name),
  );

function matches(row: OrderRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === "") return true;
  const answers = Object.values(row.answers ?? {}).filter((answer) => !isPhotoAnswer(answer));
  return [String(row.receipt), ...names(row), row.listing, ...answers].some((text) =>
    text.toLowerCase().includes(needle),
  );
}

const typeOf = (row: OrderRow) => (row.custom ? "custom" : "regular");

const needsYou = (row: OrderRow) => row.group === "needs_you";

export interface OrderFilters extends ListFilters {
  /** Status first, then the filters that narrow it. */
  groups: [status: FilterGroup, ...others: FilterGroup[]];
  shown: (row: OrderRow) => boolean;
  /** Back to what a bare address shows. */
  clear: () => void;
}

/** The list's filters, in the address: `?status=`, `?type=` and `?listing=` (the Listings
 * page's orders link). A bare address shows what needs the seller on a phone, when anything
 * does, and every order on the desktop, which groups them. A phone's search looks through every
 * status too, unless the seller picked one: its search and its status are in a sheet, so a match
 * the status hid would look like no match at all. */
export function useOrderFilters(orders: OrderRow[]): OrderFilters {
  const { filter, query, setQuery } = useAddressFilters();
  const phone = useIsPhone();
  const searching = query.trim() !== "";
  const bare = phone && orders.some(needsYou) ? "needs_you" : "all";
  const custom = orders.filter((row) => row.custom);
  const listings = [...new Set(custom.map((row) => row.listing))].sort();
  const status = filter(
    "status",
    "Status",
    orders,
    (row) => row.group,
    GROUP_LABELS,
    searching ? "all" : bare,
  );
  const type = filter("type", "Type", orders, typeOf, TYPE_LABELS);
  const listing = filter(
    "listing",
    "Custom listing",
    custom,
    (row) => row.listing,
    Object.fromEntries(listings.map((name) => [name, name])),
  );
  const groups: OrderFilters["groups"] = [status, type, listing];
  return {
    groups,
    query,
    setQuery,
    shown: (row) =>
      matches(row, query) &&
      (status.value === "all" || row.group === status.value) &&
      (type.value === "all" || typeOf(row) === type.value) &&
      (listing.value === "all" || (row.custom && row.listing === listing.value)),
    filtering: searching || groups.some((group) => group.value !== "all"),
    clear: () => {
      status.onChange(searching ? "all" : bare);
      type.onChange("all");
      listing.onChange("all");
      setQuery("");
    },
  };
}
