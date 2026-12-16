// Made-up orders. Today is Wed 16 Dec 2026; `etsy` and `printify` are days from today.
export type StageState = "done" | "now" | "wait" | "todo";
export type Stage = { name: string; state: StageState };
export type Order = {
  receipt: number;
  tag: { label: string; tone: "warn" | "accent" | "neutral" };
  item: string;
  buyer: string;
  /** Set when it goes to someone else. */
  to?: { name: string; gift: boolean };
  /** Unset once the order has shipped. */
  etsy?: number;
  printify?: number;
  risk?: string;
  stages: Stage[];
};

const CUSTOM = ["Photo", "Proof", "Buyer approval", "Printing", "Shipped"];
const AFTER = ["Delivered", "Check-in", "Review"];
const stages = (names: string[], at: number, now: StageState): Stage[] =>
  names.map((name, i) => ({ name, state: i < at ? "done" : i === at ? now : "todo" }));

export const LATE_GIFT: Order = {
  receipt: 4271093384,
  tag: { label: "Ship-by date at risk", tone: "warn" },
  item: "Western Pet Portrait Tee · Ivory · L",
  buyer: "Sarah Miller",
  to: { name: "Dana Price", gift: true },
  etsy: 1,
  printify: 5,
  stages: stages(CUSTOM, 3, "now"),
};

export const EARLY: Order = {
  receipt: 4271500040,
  tag: { label: "In production", tone: "neutral" },
  item: "Rubber Duck Debugging Tee · Blue Jean · M",
  buyer: "Ben Adler",
  etsy: 5,
  printify: 2,
  stages: stages(CUSTOM, 3, "wait"),
};

export const NO_DATE: Order = {
  receipt: 4271500014,
  tag: { label: "Ship-by date at risk", tone: "warn" },
  item: "Accountant Christmas Shirt · Crimson · M",
  buyer: "Tom Reed",
  to: { name: "Ana Whitfield-Castellanos", gift: false },
  etsy: 1,
  risk: "Printify gives no ship date",
  stages: stages(CUSTOM, 3, "now"),
};

export const SHIPPED: Order = {
  receipt: 4270998812,
  tag: { label: "Send shipped note", tone: "accent" },
  item: "Metal Pet Portrait Tee · White · XL",
  buyer: "Luis Ortega",
  to: { name: "Elena Ortega", gift: true },
  stages: stages([...CUSTOM, ...AFTER], 4, "now"),
};

const WEEK = ["Wed", "Thu", "Fri", "Sat", "Sun", "Mon", "Tue"];
export const weekday = (n: number) => WEEK[n % 7];
export const date = (n: number) => `${16 + n} Dec`;
export const full = (n: number) => `${weekday(n)} ${date(n)}`;
export const day = (n: number) => (n === 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days`);
const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

export type Verdict = { tone: "late" | "early"; text: string } | null;
export function verdict({ etsy, printify, risk }: Order): Verdict {
  if (etsy === undefined) return null;
  if (printify === undefined) return risk ? { tone: "late", text: "At risk" } : null;
  if (printify > etsy) return { tone: "late", text: `${days(printify - etsy)} late` };
  return printify < etsy ? { tone: "early", text: `${days(etsy - printify)} early` } : null;
}
