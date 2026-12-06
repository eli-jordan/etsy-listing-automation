import type { FollowUpEvent, FollowUpKind, FollowUpRow, Reading } from "../../api/followUps";
import type { OrderPage, TimelineEntry } from "../../api/orders";
import { customStages, followUpStages, type Stage } from "../orders/stages";
import { who } from "./followUpText";

/** A timeline entry as the order page shows it: a follow-up message is tagged with its name,
 * and a reply to the check-in carries how it reads. */
export type ShownEntry = TimelineEntry & { tag?: string; replyReading?: Reading | null };

const TAG: Record<FollowUpKind, string> = {
  shipped: "Shipped note",
  delivered: "Check-in",
  "review-request": "Review request",
};

function kindOf(e: FollowUpEvent): TimelineEntry["kind"] {
  if (e.who === "you") return "seller_message";
  if (e.who === "app") return "status";
  return e.title === "Ordered" ? "order" : "buyer_message";
}

function iconOf(e: FollowUpEvent): TimelineEntry["icon"] {
  if (e.who === "you") return "seller";
  if (e.who === "app") return "app";
  return e.title === "Ordered" ? "etsy" : "buyer";
}

function whoOf(row: FollowUpRow, e: FollowUpEvent): string {
  if (e.who === "you") return "You";
  return e.who === "app" ? "App" : who(row);
}

function entryOf(row: FollowUpRow, e: FollowUpEvent, index: number): ShownEntry {
  return {
    id: `follow-up-${index}`,
    at: e.at,
    kind: kindOf(e),
    who: whoOf(row, e),
    icon: iconOf(e),
    message: e.message,
    title: e.title,
    detail: e.detail,
    ...(e.kind ? { tag: TAG[e.kind] } : {}),
    // A reply links the T3 Code thread it is read in.
    ...(e.who === "buyer" && e.message && row.thread_link ? { link: row.thread_link } : {}),
    replyReading: e.reading,
    at_checkout: false,
    hidden: false,
    versions: [],
    photos: [],
    reading: null,
  };
}

/** A follow-up's timeline as the custom order's timeline shows its own: the messages in
 * bubbles, oldest first. */
export function followUpEntries(row: FollowUpRow): ShownEntry[] {
  return row.events.map((e, index) => entryOf(row, e, index));
}

/** The same words, whatever the spacing or case: how a message the follow-ups know is matched
 * to the one the custom order captured from Etsy. */
function said(text: string | null | undefined): string {
  return (text ?? "").split(/\s+/).join(" ").trim().toLowerCase();
}

/** What follow-ups add to a custom order's own log: the order, its shipment and cancellation
 * are already there. */
function added(e: ShownEntry): boolean {
  return e.kind === "seller_message" || e.kind === "buyer_message" || e.title === "Delivered";
}

/** What follow-ups add to a shipped custom order's timeline: each message the seller sent,
 * the delivery, the buyer's replies with how they read, and the review. A message the order
 * captured from Etsy too shows once, as the follow-up's (tagged) or with its reading. */
export function withFollowUps(page: OrderPage, row: FollowUpRow): OrderPage {
  const followed = followUpEntries(row).filter(added);
  const sent = new Set(
    followed.filter((e) => e.kind === "seller_message").map((e) => said(e.message)),
  );
  const readings = new Map(
    followed.filter((e) => e.replyReading).map((e) => [said(e.message), e.replyReading]),
  );
  const own: ShownEntry[] = page.entries
    .filter((e) => !(e.kind === "seller_message" && sent.has(said(e.message))))
    .map((e) =>
      e.kind === "buyer_message" && readings.has(said(e.message))
        ? { ...e, replyReading: readings.get(said(e.message)) ?? null }
        : e,
    );
  const captured = new Set(
    own.filter((e) => e.kind === "buyer_message").map((e) => said(e.message)),
  );
  const extra = followed.filter(
    (e) => !(e.kind === "buyer_message" && e.message && captured.has(said(e.message))),
  );
  const entries = [...own, ...extra].sort((a, b) => a.at.localeCompare(b.at));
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
