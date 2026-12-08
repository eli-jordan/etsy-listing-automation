// Order list progress: the Orders page rows from orders-follow-ups, each with the stages its
// order page's stepper shows. Custom orders run Photo → Review (their own five stages, then the
// follow-up's from Delivered on); regular orders run Ordered → Review.
import { ROWS, type ListRow } from "../orders-follow-ups/_fixtures";

export type StageState = "done" | "now" | "warn" | "todo" | "skipped";

export interface Stage {
  name: string;
  state: StageState;
  /** A few words on how the stage went or stands, with its date: "Sent Dec 3", "UPS · Dec 5". */
  note?: string;
}

export interface ProgressRow extends ListRow {
  stages: Stage[];
}

export const CUSTOM_STAGES = [
  "Photo",
  "Proof",
  "Buyer approval",
  "Printing",
  "Shipped",
  "Delivered",
  "Check-in",
  "Review",
] as const;

export const REGULAR_STAGES = ["Ordered", "Shipped", "Delivered", "Check-in", "Review"] as const;

/** Stages before `at` are done, `at` takes `state`, the rest wait. `at` past the end = all done. */
function stages(names: readonly string[], at: number, state: StageState = "now", overrides: Record<string, StageState> = {}): Stage[] {
  return names.map((name, index) => ({
    name,
    state: overrides[name] ?? (index < at ? "done" : index === at ? state : "todo"),
  }));
}

const custom = (at: number, state?: StageState, o?: Record<string, StageState>) => stages(CUSTOM_STAGES, at, state, o);
const regular = (at: number, state?: StageState, o?: Record<string, StageState>) => stages(REGULAR_STAGES, at, state, o);

const STAGES_OF: Record<number, Stage[]> = {
  4238047463: regular(1), // Send shipped note
  4271093384: custom(1), // Pick a proof
  4271000004: regular(3, "warn"), // Not happy
  4270998812: custom(4), // Custom: send shipped note
  4271000002: regular(3), // Send check-in
  4271000003: regular(4), // Ask for a review
  4271090551: custom(2), // Proof sent, waiting on Chloe
  4271000005: regular(1), // Waiting to ship
  4271000006: regular(2), // On the way
  4270990012: custom(3), // In production
  4270981144: regular(3), // Waiting for a reply
  4270960071: regular(5), // Reviewed
  4270951180: custom(8), // Reviewed
  4270940032: regular(4, "skipped"), // No reply: review never asked
};

/** What the server knows about each finished stage, for the hover card. */
const NOTES: Record<number, Record<string, string>> = {
  4238047463: { Ordered: "Paid Nov 18", Shipped: "UPS · today" },
  4271093384: { Photo: "Checked yesterday · clear, front-facing" },
  4271000004: { Ordered: "Paid Nov 21", Shipped: "USPS · Nov 25", Delivered: "Nov 28", "Check-in": "Sent Dec 1 · Ana replied Dec 2" },
  4270998812: {
    Photo: "Checked Nov 26",
    Proof: "Candidate A · GPT Image 2 · Nov 27",
    "Buyer approval": "Luis approved Nov 28",
    Printing: "Printify · Nov 29",
    Shipped: "USPS · today",
  },
  4271000002: { Ordered: "Paid Nov 26", Shipped: "UPS · Nov 30", Delivered: "Yesterday" },
  4271000003: { Ordered: "Paid Nov 23", Shipped: "Nov 25", Delivered: "Nov 29", "Check-in": "Sent Nov 30 · “Love it!”" },
  4271090551: { Photo: "Checked Dec 2", Proof: "Sent Dec 4" },
  4270990012: { Photo: "Checked Nov 30", Proof: "Sent Dec 1", "Buyer approval": "Ben approved Dec 2" },
  4270940032: { "Check-in": "Sent Nov 20 · no reply in 14 days", Review: "Not asked: no reply to the check-in" },
};

export const PROGRESS_ROWS: ProgressRow[] = ROWS.map((row) => ({
  ...row,
  stages: (STAGES_OF[row.receipt] ?? regular(0)).map((s) => ({ ...s, note: NOTES[row.receipt]?.[s.name] })),
}));

/** The stage the order is at: the first one not behind it. */
export function currentIndex(list: Stage[]): number {
  const at = list.findIndex((s) => s.state === "now" || s.state === "warn");
  if (at >= 0) return at;
  const next = list.findIndex((s) => s.state === "todo");
  return next >= 0 ? next : list.length - 1;
}

/** Whose move it is at the current stage: the seller's (needs you) or someone else's. */
export function isWaiting(row: ProgressRow): boolean {
  return row.group === "waiting";
}

export function isFinished(row: ProgressRow): boolean {
  return row.stages.every((s) => s.state === "done" || s.state === "skipped");
}
