import type { OrderPage, OrderStatus } from "../../api/orders";

type Order = OrderPage["order"];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** "Dec 9", as Etsy writes an order's dates. */
export function monthDay(iso: string): string {
  const when = new Date(iso);
  return `${MONTHS[when.getMonth()]} ${when.getDate()}`;
}

/** "Wed, Dec 2": a timeline day. */
export function dayHeading(iso: string): string {
  return `${WEEKDAYS[new Date(iso).getDay()]}, ${monthDay(iso)}`;
}

/** "2:17 PM". */
export function timeOfDay(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function startOfDay(when: Date): number {
  return new Date(when.getFullYear(), when.getMonth(), when.getDate()).getTime();
}

/** "a moment ago", "14 minutes ago", "3 hours ago", "Yesterday", then "Nov 29". */
export function since(iso: string, now: number): string {
  const elapsed = Math.max(0, now - new Date(iso).getTime());
  if (elapsed < MINUTE) return "a moment ago";
  if (elapsed < HOUR) {
    const minutes = Math.floor(elapsed / MINUTE);
    return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  }
  const days = Math.round((startOfDay(new Date(now)) - startOfDay(new Date(iso))) / (24 * HOUR));
  if (days === 0) {
    const hours = Math.floor(elapsed / HOUR);
    return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  }
  return days === 1 ? "Yesterday" : monthDay(iso);
}

export function buyerName(first: string | null | undefined): string {
  return first ?? "The buyer";
}

/** A photo answer is stored as its path in the order folder. */
export function isPhotoAnswer(value: string): boolean {
  return value.startsWith("photo/");
}

type Tone = "accent" | "ok" | "warn" | "error" | "neutral" | "busy";

const TONE: Record<OrderStatus, Tone> = {
  paid: "busy",
  photo_check: "busy",
  needs_photo: "warn",
  generating: "busy",
  awaiting_review: "accent",
  proof_ready: "accent",
  proof_sent: "neutral",
  changes_requested: "busy",
  question: "accent",
  awaiting_seller: "accent",
  silent: "neutral",
  reminder_sent: "neutral",
  approved: "busy",
  finishing: "busy",
  on_hold_in_printify: "accent",
  in_production: "neutral",
  shipped: "ok",
  closed: "ok",
  cancelled: "neutral",
  blocked: "error",
};

export function statusTone(status: OrderStatus): Tone {
  return TONE[status];
}

const MODEL_NAMES: Record<string, string> = {
  "nano-banana-2.1": "Nano Banana 2.1",
  "gpt-image-2": "GPT Image 2",
};

export function modelName(model: string): string {
  return MODEL_NAMES[model] ?? model;
}

/** What each model is better at, as the Design editor offers them. */
const MODEL_HINTS: Record<string, string> = {
  "nano-banana-2.1": "Closer to the style reference",
  "gpt-image-2": "Closer likeness",
};

export function modelHint(model: string): string | undefined {
  return MODEL_HINTS[model];
}

/** Candidates A, B… until the first proof; then the version the buyer saw is revision 0
 * and each made after it counts up. */
export function versionLabels(order: Order): Map<string, string> {
  const firstProof = order.proofs_sent[0];
  const labels = new Map<string, string>();
  let candidates = 0;
  let revisions = 0;
  for (const version of order.versions) {
    if (firstProof && version.made_at > firstProof.at) {
      labels.set(version.id, `Revision ${++revisions}`);
      continue;
    }
    const candidate = `Candidate ${String.fromCharCode(65 + candidates++)}`;
    labels.set(version.id, version.id === firstProof?.version ? "Revision 0" : candidate);
  }
  return labels;
}

export function buyerPhoto(order: Order): string | null {
  return Object.values(order.answers).find(isPhotoAnswer) ?? null;
}
