// Etsy's "Update ship by date" dialog, which has no API: opened and filled for the seller,
// who reads it and presses Etsy's own button. Only etsy/send.ts presses it, for a date the
// seller approved in the app (ADR-0079).
import { fill, press, waitFor, type Timing } from "./page";
import { SEL } from "./selectors";

const HALF_DAY = 12 * 60 * 60;

/** The part of the page that is order `receipt`'s own: the list and the order's drawer each
 * hold its "Order actions" button, and another buyer's row can be on the page. So it is the
 * nearest element round one such button that names this order's number and holds no other
 * order's button. The drawer comes last and is the one in front. */
export function orderScope(doc: Document, receipt: number): HTMLElement | null {
  const named = new RegExp(`(^|\\D)${receipt}(\\D|$)`);
  const scopeOf = (button: HTMLElement) => {
    for (let scope = button.parentElement; scope; scope = scope.parentElement) {
      if (scope.querySelectorAll(SEL.orderActions).length > 1) return null;
      if (named.test(scope.textContent ?? "") || scope.querySelector(`a[href*="${receipt}"]`)) return scope;
    }
    return null;
  };
  const scopes = [...doc.querySelectorAll<HTMLElement>(SEL.orderActions)].map(scopeOf);
  return scopes.filter((scope) => scope !== null).at(-1) ?? null;
}

/** The order's own "Order actions" button. */
export const orderMenu = (doc: Document, receipt: number): HTMLElement | null =>
  orderScope(doc, receipt)?.querySelector<HTMLElement>(SEL.orderActions) ?? null;

/** The menu's "Update ship by date", in the menu that is open. Each menu marks itself hidden or
 * not, so only the nearest mark counts: the order's drawer sits in a container Etsy marks hidden
 * while the drawer is on the screen. */
function menuItem(doc: Document): HTMLElement | null {
  const items = [...doc.querySelectorAll<HTMLElement>(SEL.menuItem)];
  return (
    items.find((el) => SEL.updateShipBy.test((el.textContent ?? "").trim()) && el.closest("[aria-hidden]")?.getAttribute("aria-hidden") !== "true") ??
    null
  );
}

export interface ShipByDialog {
  dialog: HTMLElement;
  date: HTMLSelectElement;
  note: HTMLTextAreaElement;
  confirm: HTMLElement;
}

export function shipByDialog(doc: Document): ShipByDialog | null {
  const date = doc.querySelector<HTMLSelectElement>(SEL.shipByDate);
  const dialog = date?.closest<HTMLElement>('[role="dialog"]');
  const note = dialog?.querySelector<HTMLTextAreaElement>(SEL.shipByNote);
  const confirm = dialog?.querySelector<HTMLElement>(SEL.shipByConfirm);
  return date && dialog && note && confirm ? { dialog, date, note, confirm } : null;
}

/** The option for the day `to` falls in. Etsy writes each date as epoch seconds at the end of
 * the shop's day, as its API does, so the two match but for a clock change. */
function optionFor(date: HTMLSelectElement, to: number): string | null {
  const off = (option: HTMLOptionElement) => Math.abs(Number(option.value) - to);
  const [nearest] = [...date.options].filter((o) => o.value && !o.disabled).sort((a, b) => off(a) - off(b));
  return nearest && off(nearest) < HALF_DAY ? nearest.value : null;
}

/** Etsy's page is Preact: the native setter and the events reach its state. */
function choose(date: HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(date, value);
  for (const type of ["input", "change"]) date.dispatchEvent(new Event(type, { bubbles: true }));
}

export type ShipByFilled = { ok: true; dialog: ShipByDialog } | { ok: false; error: string };

const NO_MENU = "The order's menu wasn't found on Etsy's page.";
const NO_ITEM = "The order's menu didn't offer Update ship by date.";
const NO_DIALOG = "Etsy's Update ship by date dialog didn't open.";
const LEFT = "The page moved on to another order before the date was filled in.";

/** Opens the order's dialog, or takes the one already open, and fills it in. A null `note`
 * leaves Etsy's own. */
export async function fillShipBy(
  doc: Document,
  { receipt, to, note }: { receipt: number; to: number; note: string | null },
  { stillHere = () => true, ...timing }: Timing & { stillHere?: () => boolean } = {},
): Promise<ShipByFilled> {
  if (!shipByDialog(doc)) {
    const menu = await waitFor(() => orderMenu(doc, receipt), { timeoutMs: 20_000, ...timing });
    if (!stillHere()) return { ok: false, error: LEFT };
    if (!menu) return { ok: false, error: NO_MENU };
    press(menu);
    const item = await waitFor(() => menuItem(doc), { timeoutMs: 5000, ...timing });
    if (!item) return { ok: false, error: NO_ITEM };
    press(item);
  }
  const dialog = await waitFor(() => shipByDialog(doc), { timeoutMs: 10_000, ...timing });
  if (!stillHere()) return { ok: false, error: LEFT };
  if (!dialog) return { ok: false, error: NO_DIALOG };
  const value = optionFor(dialog.date, to);
  if (!value) return { ok: false, error: "Etsy doesn't offer that date for this order." };
  choose(dialog.date, value);
  if (note !== null) fill(dialog.note, note);
  return { ok: true, dialog };
}

/** Calls back with the date once the seller has pressed Etsy's button and the dialog has
 * closed. Anything else they press in between (Cancel, Close, Escape) means it may not have
 * gone through, so nothing is reported. Returns the way to stop watching. */
export function watchShipBy(
  doc: Document,
  { dialog, date, confirm }: ShipByDialog,
  onMoved: (to: number) => void,
  { stepMs = 300 }: Timing = {},
): () => void {
  let pressed: number | null = null;
  const clicked = (event: Event) => {
    pressed = confirm.contains(event.target as Node) ? Number(date.value) : null;
  };
  const typed = (event: KeyboardEvent) => {
    if (event.key === "Escape") pressed = null;
  };
  doc.addEventListener("click", clicked, true);
  doc.addEventListener("keydown", typed, true);
  const stop = () => {
    clearInterval(timer);
    doc.removeEventListener("click", clicked, true);
    doc.removeEventListener("keydown", typed, true);
  };
  const timer = setInterval(() => {
    if (dialog.isConnected && date.isConnected) return;
    stop();
    if (pressed) onMoved(pressed);
  }, stepMs);
  return stop;
}
