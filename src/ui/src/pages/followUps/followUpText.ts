import type { FollowUpKind, Reading } from "../../api/followUps";
import type { OrderPage } from "../../api/orders";

export const READING_LABEL: Record<Reading, string> = {
  happy: "Happy",
  unhappy: "Not happy",
  question: "Question",
  unclear: "Unclear",
};

/** The order page's Next card heading for the message due. */
export function dueTitle(kind: FollowUpKind, name: string): string {
  if (kind === "shipped") return `Send ${name} the shipped note`;
  if (kind === "delivered") return `Check in with ${name}`;
  return `Ask ${name} for a review`;
}

export function who(page: OrderPage): string {
  return page.follow_up.buyer_first_name ?? `Order #${page.receipt}`;
}
