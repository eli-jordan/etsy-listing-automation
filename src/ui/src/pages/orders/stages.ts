import type { FollowUpRow, FollowUpStep } from "../../api/followUps";
import type { OrderPage } from "../../api/orders";

export type StepState = "done" | "now" | "warn" | "todo" | "skipped";

/** One stage of an order: its name and where the order is with it. */
export interface Stage {
  name: string;
  state: StepState;
}

/** A custom order's stages, from its presentation: photo to shipped. */
export function customStages(page: OrderPage): Stage[] {
  const { stage, stage_warning } = page.presentation;
  const delivered = page.order.status === "shipped" || page.order.status === "closed";
  return page.stages.map((name, index) => {
    if (index < stage || (delivered && index === stage)) return { name, state: "done" };
    if (index > stage) return { name, state: "todo" };
    return { name, state: stage_warning ? "warn" : "now" };
  });
}

function message(step: FollowUpStep | undefined): StepState {
  return step?.state ?? "todo";
}

/** An order's stages once it is followed up: ordered, shipped and delivered, then the check-in
 * and the review. The review stage waits on the buyer once its request went out. A custom order
 * shows those from Delivered on after its own. */
export function followUpStages(row: FollowUpRow): Stage[] {
  const [, checkIn, ask] = row.steps;
  const stages: Stage[] = [
    { name: "Ordered", state: "done" },
    { name: "Shipped", state: row.shipped_at ? "done" : "now" },
    { name: "Delivered", state: deliveredState(row) },
    { name: "Check-in", state: message(checkIn) },
    { name: "Review", state: reviewState(row, ask) },
  ];
  // A cancelled order stops where it was: nothing is under way.
  if (row.standing === "cancelled")
    return stages.map((s) => (s.state === "now" ? { ...s, state: "todo" } : s));
  return stages;
}

function reviewState(row: FollowUpRow, ask: FollowUpStep | undefined): StepState {
  if (row.review) return "done";
  return ask?.state === "done" ? "now" : message(ask);
}

function deliveredState(row: FollowUpRow): StepState {
  if (row.delivered_at) return "done";
  return row.shipped_at ? "now" : "todo";
}
