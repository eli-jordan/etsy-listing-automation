import { store, stored } from "../stored";

const KEY = "jump-recents";
/** More than the box shows, since some may be gone by the time it opens. */
const KEPT = 12;

/** What the page at `pathname` is about, as the address that opens it: one listing, order, batch
 * or staging session. Null for any other page. */
export function thingAt(pathname: string): string | null {
  const [, kind = "", id, below] = pathname.split("/");
  if (!id || id === "new") return null;
  if (kind === "batches" && id === "staging") return below ? `/batches/staging/${below}` : null;
  if (kind === "listings" && id === "deploy" && below) return null;
  return ["listings", "orders", "batches"].includes(kind) ? `/${kind}/${id}` : null;
}

/** The things this device opened, newest first. */
export const recents = (): string[] => stored(KEY).split("\n").filter(Boolean);

export function remember(thing: string): void {
  const others = recents().filter((each) => each !== thing);
  store(KEY, [thing, ...others].slice(0, KEPT).join("\n"));
}
