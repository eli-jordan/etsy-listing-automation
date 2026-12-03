import type { OpenTool } from "./useOrderPage";
import type {
  Classification,
  OrderEvent,
  OrderPage,
  OrderRun,
  OrderStatus,
} from "../../api/orders";

type Order = OrderPage["order"];

/** The two order-page tools, as PR 12's `onTool` opens them. */
export type Tool = Parameters<OpenTool>[0];

/** interactions, *Design and versions*: the Edit pills go once the buyer approved. Cancelled
 * orders take no design work either. Matches the order API's `DESIGN_SETTLED`. */
const SETTLED: ReadonlySet<OrderStatus> = new Set([
  "approved",
  "finishing",
  "on_hold_in_printify",
  "in_production",
  "shipped",
  "closed",
  "cancelled",
]);

/** Where the order API takes a design run (`run_requested` in the transition table). */
const EDITABLE: ReadonlySet<OrderStatus> = new Set([
  "awaiting_review",
  "proof_ready",
  "changes_requested",
  "question",
  "awaiting_seller",
  "extra_revision_requested",
]);

const WAITING_ON_BUYER: ReadonlySet<OrderStatus> = new Set([
  "proof_sent",
  "silent",
  "reminder_sent",
]);

/** The last item `matches`; the build's library predates `Array.prototype.findLast`. */
function lastOf<T>(items: readonly T[], matches: (item: T) => boolean): T | undefined {
  return [...items].reverse().find(matches);
}

export function hasEditPills(order: Order): boolean {
  return !SETTLED.has(order.status);
}

function blockedReason(order: Order, what: string): string {
  return order.blocked_reason?.cause === "t3_not_running"
    ? `T3 Code isn't running, so ${what}. Start T3 Code, then retry the order.`
    : `The order is blocked: ${order.blocked_reason?.detail ?? "a step failed"} Retry the order first.`;
}

/** Why the Design editor can't start design work now, or `null` when it can. A run in hand
 * is not a lock: the editor shows it working. */
export function designLock(order: Order): string | null {
  const { status } = order;
  if (status === "cancelled") return "Locked: the order was cancelled.";
  if (SETTLED.has(status))
    return "Locked: the buyer approved this design. A new design would need a new approval.";
  if (status === "blocked") return blockedReason(order, "the design agent can't start");
  if (WAITING_ON_BUYER.has(status))
    return "The proof is with the buyer. The editor opens again when they reply.";
  if (status === "paid" || status === "photo_check") return "The photo check hasn't finished yet.";
  return null;
}

/** Whether `job` can start now; Generate new also follows Needs a clearer photo. */
export function canStart(order: Order, job: "edit" | "generate"): boolean {
  if (job === "edit") return EDITABLE.has(order.status) && order.current_version !== null;
  return EDITABLE.has(order.status) || order.status === "needs_photo";
}

/** Why the Mockup dialog can't change this order's mockup, or `null`; the order API's
 * `MOCKUP_LOCKED`. */
export function mockupLock(order: Order): string | null {
  if (order.status === "cancelled") return "Locked: the order was cancelled.";
  if (SETTLED.has(order.status)) return "Locked: the buyer approved this design.";
  if (order.status === "blocked")
    return order.blocked_reason?.cause === "t3_not_running"
      ? "Locked while the order is blocked: start T3 Code, then retry the order."
      : "Locked while the order is blocked: retry the order first.";
  return null;
}

/** interactions, *Design editor*: the footer's revision count. */
export function revisionLine(order: Order, free: number): string {
  if (order.proofs_sent.length === 0) return "Free until the first proof is sent.";
  const revision = order.revisions_used + 1;
  if (revision <= free) return `Sending the result uses revision ${revision} of ${free} free.`;
  return revision === free + 1
    ? `Sending the result uses revision ${revision}, the first past the ${free} free, at no extra cost.`
    : `Sending the result uses revision ${revision}, past the ${free} free.`;
}

const WORKING: ReadonlySet<OrderRun["state"]> = new Set(["queued", "running"]);

/** The design run working on the order now, by its latest step; `null` when none is. */
export function workingStep(page: OrderPage): string | null {
  const active = lastOf(page.runs, (r) => r.job !== "photo-check" && WORKING.has(r.state));
  if (active === undefined) return page.order.status === "generating" ? "Waiting to start" : null;
  if (active.state === "queued") return "Waiting to start";
  return active.log.at(-1)?.text ?? "Starting";
}

/** The session *Work on this with an agent* opened last, while the dialog is open. */
export function latestSession(page: OrderPage): OrderRun | undefined {
  return lastOf(page.runs, (r) => r.state === "interactive");
}

const CLASSIFICATIONS: readonly string[] = ["changes", "approval", "question", "note"];

/** How a buyer message reads now: the seller's last re-run, else the classify run's reading
 * (an app event naming its Etsy message id), else what the message records. */
export function readingOf(message: OrderEvent, events: OrderEvent[]): OrderEvent["payload"] {
  const etsyId = message.payload.message_id;
  const readings = events.filter(
    (e) =>
      e.payload.reclassified === message.id ||
      (typeof etsyId === "string" &&
        Array.isArray(e.payload.classified) &&
        e.payload.classified.includes(etsyId)),
  );
  return readings.at(-1)?.payload ?? message.payload;
}

/** A buyer message's latest classification: the seller's last re-run, or the agent's. */
export function classificationOf(
  message: OrderEvent,
  events: OrderEvent[],
): Classification | undefined {
  const value = readingOf(message, events).classification;
  return typeof value === "string" && CLASSIFICATIONS.includes(value)
    ? (value as Classification)
    : undefined;
}

/** The buyer's latest change request: the Design editor's notes start from it. */
export function changeRequest(page: OrderPage): string {
  const asked = lastOf(
    page.timeline,
    (e) => e.kind === "buyer_message" && classificationOf(e, page.timeline) === "changes",
  );
  const text = asked?.payload.text;
  return typeof text === "string" ? text : "";
}
