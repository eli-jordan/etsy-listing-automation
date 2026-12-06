import type { FollowUpKind, FollowUpRow, FollowUpStep, Reading } from "../../api/followUps";
import { monthDay } from "../orders/orderText";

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

/** The order page's Next card heading for the message due. */
export function dueTitle(kind: FollowUpKind, name: string): string {
  if (kind === "shipped") return `Send ${name} the shipped note`;
  if (kind === "delivered") return `Check in with ${name}`;
  return `Ask ${name} for a review`;
}

export function who(row: FollowUpRow): string {
  return row.buyer_first_name ?? `Order #${row.receipt}`;
}
