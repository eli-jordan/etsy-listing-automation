import type { Reading } from "../../api/followUps";
import type { OrderPage } from "../../api/orders";

export const READING_LABEL: Record<Reading, string> = {
  happy: "Happy",
  unhappy: "Not happy",
  question: "Question",
  unclear: "Unclear",
};

export function who(page: OrderPage): string {
  return page.follow_up.buyer_first_name ?? `Order #${page.receipt}`;
}
