import type { FollowUpKind, FollowUpRow, FollowUpStep, Reading } from "../../api/followUps";
import { monthDay, since } from "../orders/orderText";

export const KIND_TITLE: Record<FollowUpKind, string> = {
  shipped: "Shipped",
  delivered: "Delivered check-in",
  "review-request": "Review request",
};

export const READING_LABEL: Record<Reading, string> = {
  happy: "Happy",
  unhappy: "Not happy",
  question: "Question",
  unclear: "Unclear",
};

/** "Sent 2 Dec", "From 6 Dec", "Off". */
export function stepNote(step: FollowUpStep): string {
  return step.at ? `${step.note} ${monthDay(step.at)}` : step.note;
}

export function who(row: FollowUpRow): string {
  return row.buyer_first_name ?? `Order #${row.receipt}`;
}

/** Why the message is due, in a few words: "Shipped 2 hours ago". */
export function dueText(row: FollowUpRow, now: number): string {
  if (!row.due_since) return "";
  if (row.due === "shipped") return `Shipped ${since(row.due_since, now).toLowerCase()}`;
  if (row.due === "delivered" && row.delivered_at) return `Delivered ${monthDay(row.delivered_at)}`;
  return `Replied ${since(row.due_since, now).toLowerCase()}`;
}

const PLACEHOLDER = /\{([a-z_][a-z0-9_]*)\}/g;

/** A template filled as the server fills it: a line whose placeholder has no value is left
 * out, and the blank lines around it collapse to one. */
export function fillTemplate(
  template: string,
  values: Record<string, string | number | null | undefined>,
): string {
  const text = (name: string) => {
    const value = values[name];
    return value === null || value === undefined ? "" : String(value).trim();
  };
  const kept: string[] = [];
  for (const line of template.split(/\r?\n/)) {
    const names = [...line.matchAll(PLACEHOLDER)].map((m) => m[1] ?? "");
    if (names.some((name) => text(name) === "")) continue;
    const filled = line.replace(PLACEHOLDER, (_, name: string) => text(name));
    if (filled.trim() === "" && (kept.length === 0 || kept.at(-1)?.trim() === "")) continue;
    kept.push(filled);
  }
  while (kept.length && kept.at(-1)?.trim() === "") kept.pop();
  return kept.join("\n").trim();
}

/** The placeholders in `template` no follow-up fills. */
export function unknownPlaceholders(template: string, known: string[]): string[] {
  const found = [...template.matchAll(PLACEHOLDER)].map((m) => m[1] ?? "");
  return [...new Set(found.filter((name) => !known.includes(name)))];
}
