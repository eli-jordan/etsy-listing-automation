import type { CustomOrderPage, OrderPage, OrderRow } from "../../api/orders";
import { clock, dayMonth } from "../../dates";

type Order = CustomOrderPage["custom"]["order"];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** "9 Dec". */
export function monthDay(iso: string): string {
  return dayMonth(new Date(iso));
}

/** "Wed 2 Dec": a timeline day. */
export function dayHeading(iso: string): string {
  const when = new Date(iso);
  return `${when.toLocaleDateString("en-GB", { weekday: "short" })} ${dayMonth(when)}`;
}

/** "14:17". */
export function timeOfDay(iso: string): string {
  return clock(new Date(iso));
}

function startOfDay(when: Date): number {
  return new Date(when.getFullYear(), when.getMonth(), when.getDate()).getTime();
}

/** How many calendar days `iso` is after `other`; negative when it is before. */
export function daysAfter(iso: string, other: string): number {
  return Math.round((startOfDay(new Date(iso)) - startOfDay(new Date(other))) / (24 * HOUR));
}

/** A day as it is from today: "Today", "Tomorrow", "In 3 days", "Yesterday", "3 days ago". */
export function relativeDay(iso: string, now: number): string {
  const days = daysAfter(iso, new Date(now).toISOString());
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  return days > 0 ? `In ${days} days` : `${-days} days ago`;
}

/** "a moment ago", "14 minutes ago", "3 hours ago", "Yesterday", then "29 Nov". */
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

/** `since` in a few letters, for a small button: "Just now", "14m ago", "3h ago". */
export function shortAge(iso: string, now: number): string {
  return since(iso, now)
    .replace("a moment ago", "Just now")
    .replace(/ minutes?/, "m")
    .replace(/ hours?/, "h");
}

export function buyerName(first: string | null | undefined): string {
  return first ?? "The buyer";
}

/** What's next on a row of the list, less the day it shipped, which the Ship by column shows:
 * "Shipped 2 Dec with UPS" is "With UPS" there. */
export function nextLine({ next, shipped_at: at }: OrderRow): string {
  const said = at ? `Shipped ${monthDay(at)}` : null;
  if (said === null || !next.startsWith(said)) return next;
  return next.slice(said.length).trim().replace(/^w/, "W");
}

/** A photo answer is stored as its path in the order folder. */
export function isPhotoAnswer(value: string): boolean {
  return value.startsWith("photo/");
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

/** None once retention deleted the order's photo folder. */
export function buyerPhoto(order: Order): string | null {
  if (order.buyer_data_deleted_at) return null;
  return Object.values(order.answers).find(isPhotoAnswer) ?? null;
}

/** "Removed 90 days after delivery" once retention cleared the order's photo, versions and
 * proofs (technical design, *Retention and backups*); null before. */
export function removedNote(order: Order): string | null {
  if (!order.buyer_data_deleted_at) return null;
  return `Removed 90 days after ${order.status === "cancelled" ? "cancellation" : "delivery"}`;
}

/** Who bought an order and who it ships to, as the list and the page both carry them. */
export type People = OrderPage["people"];

export const UNKNOWN = "name not known";
