// Dates and times as Etsy's Messages pages print them, which the extension parses back.
const DAY_MS = 86_400_000;

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** "Today", "Yesterday" or "Tue, Dec 1". */
export function dayLabel(iso: string, now = new Date()): string {
  const day = new Date(iso);
  const diff = Math.round((startOfDay(now) - startOfDay(day)) / DAY_MS);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return day.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/** "9:48 AM". */
export function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** "Dec 4". */
export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** An order status as words: "changes_requested" reads "Changes requested". */
export function statusLabel(status: string): string {
  const words = status.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export type Tone = "needs" | "waiting" | "done" | "off";

const NEEDS = new Set(["awaiting_review", "proof_ready", "question", "awaiting_seller", "silent"]);
const DONE = new Set([
  "approved",
  "finishing",
  "on_hold_in_printify",
  "in_production",
  "shipped",
  "closed",
]);
const OFF = new Set(["needs_photo", "blocked", "cancelled"]);

export function statusTone(status: string | undefined): Tone {
  if (!status) return "waiting";
  if (NEEDS.has(status)) return "needs";
  if (DONE.has(status)) return "done";
  if (OFF.has(status)) return "off";
  return "waiting";
}
