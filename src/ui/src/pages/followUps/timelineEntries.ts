import type { FollowUpRow } from "../../api/followUps";
import type { OrderPage, TimelineEntry } from "../../api/orders";
import { customStages, followUpStages, type Stage } from "../orders/stages";

/** What follow-ups add to a shipped custom order's timeline: the delivery and each message the
 * seller sent. The order's own log already has the purchase, the shipment and the buyer's
 * messages. */
export function withFollowUps(page: OrderPage, row: FollowUpRow): OrderPage {
  const added: TimelineEntry[] = row.events
    .filter((e) => e.who === "you" || e.title === "Delivered")
    .map((e) => ({
      id: `follow-up-${e.at}-${e.title}`,
      at: e.at,
      kind: e.who === "you" ? "seller_message" : "status",
      who: e.who === "you" ? "You" : "App",
      icon: e.who === "you" ? "seller" : "app",
      title: e.title,
      detail: e.detail,
      at_checkout: false,
      hidden: false,
      versions: [],
      photos: [],
      reading: null,
    }));
  const entries = [...page.entries, ...added].sort((a, b) => a.at.localeCompare(b.at));
  return { ...page, entries };
}

/** A custom order's stages and timeline: once it ships, its follow-ups carry them on (from
 * Delivered); before, they are the order's own. */
export function carriedOn(
  page: OrderPage,
  followed: FollowUpRow | null,
): { stages: Stage[]; shown: OrderPage } {
  if (!followed) return { stages: customStages(page), shown: page };
  return {
    stages: [...customStages(page), ...followUpStages(followed).slice(2)],
    shown: withFollowUps(page, followed),
  };
}
